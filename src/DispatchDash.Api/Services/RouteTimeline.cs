namespace DispatchDash.Api.Services;

using DispatchDash.Api.Data;
using DispatchDash.Api.Models;

/// <summary>Arrival at one stop: minutes after midnight, and minutes past the end of its window (0 = on time).</summary>
public record StopTiming(string CustomerId, double ArrivalMinutes, double LateMinutes);

/// <summary>
/// The single source of distances and travel times for a round, and the clock simulation of a route.
/// Uses the round's <see cref="TravelMatrix"/>; a round without one falls back to haversine * 1.3 at 60 km/h.
/// A traffic segment multiplies both distance and time of a leg between its two customers, in either direction.
/// </summary>
public sealed class TravelTable
{
    private const double RoadFactor = 1.3;
    private const double FallbackKmh = 60.0;

    private readonly Dictionary<string, int> _index;
    private readonly double[][] _km;
    private readonly double[][] _min;
    private readonly Dictionary<(string, string), double> _traffic = new();

    public Schedule Schedule { get; }

    public TravelTable(RoundConfig round)
    {
        Schedule = round.Schedule ?? new Schedule();
        if (round.Travel is { } t)
        {
            _index = t.Ids.Select((id, i) => (id, i)).ToDictionary(x => x.id, x => x.i);
            _km = t.Km;
            _min = t.Minutes;
        }
        else
        {
            var pts = new List<(string Id, double Lat, double Lon)> { (RoadNetwork.DepotId, round.Depot.Lat, round.Depot.Lon) };
            pts.AddRange(round.Customers.Select(c => (c.Id, c.Lat, c.Lon)));
            _index = pts.Select((p, i) => (p.Id, i)).ToDictionary(x => x.Id, x => x.i);
            _km = pts.Select(a => pts.Select(b => ScoringService.HaversineKm(a.Lat, a.Lon, b.Lat, b.Lon) * RoadFactor).ToArray()).ToArray();
            _min = _km.Select(row => row.Select(k => k / FallbackKmh * 60).ToArray()).ToArray();
        }
        foreach (var s in round.TrafficSegments)
        {
            _traffic[(s.FromId, s.ToId)] = s.Multiplier;
            _traffic[(s.ToId, s.FromId)] = s.Multiplier;
        }
    }

    public double Traffic(string from, string to) => _traffic.GetValueOrDefault((from, to), 1.0);

    public double Km(string from, string to) => _km[_index[from]][_index[to]] * Traffic(from, to);

    public double Minutes(string from, string to) => _min[_index[from]][_index[to]] * Traffic(from, to);

    public bool Knows(string id) => _index.ContainsKey(id);

    /// <summary>Opening and closing minute of a window, or null for a customer without one.</summary>
    public (int Open, int Close)? Window(TimeWindow w) => w switch
    {
        TimeWindow.Morning => (Schedule.DayStartMinutes, Schedule.MorningEndMinutes),
        TimeWindow.Afternoon => (Schedule.AfternoonStartMinutes, Schedule.AfternoonEndMinutes),
        _ => null,
    };

    /// <summary>Drives a route from the depot at day start: waits for a window to open, is late past its close.</summary>
    public List<StopTiming> Timeline(IReadOnlyList<Customer> stops)
    {
        var result = new List<StopTiming>(stops.Count);
        var t = (double)Schedule.DayStartMinutes;
        var prev = RoadNetwork.DepotId;
        foreach (var c in stops)
        {
            t += Minutes(prev, c.Id);
            double late = 0;
            if (Window(c.TimeWindow) is var (open, close))
            {
                if (t < open) t = open;
                if (t > close) late = t - close;
            }
            result.Add(new StopTiming(c.Id, t, late));
            t += Schedule.ServiceMinutes;
            prev = c.Id;
        }
        return result;
    }
}
