namespace DispatchDash.Api.Services;

using DispatchDash.Api.Data;
using DispatchDash.Api.Models;

public record ScoreResult(
    double DistanceScore,
    double PenaltyScore,
    double TotalScore,
    double RawDistanceKm,
    double CapacityPenalty,
    double TimeWindowPenalty,
    double UnvisitedPenalty,
    int LateMinutes = 0);

public class ScoringService
{
    private const double DistanceScaleFactor = 10.0; // km → score points
    private const int CapacityPenaltyPerUnit = 1000;
    private const int UnvisitedPenaltyPerCustomer = 1000;

    public static double HaversineKm(double lat1, double lon1, double lat2, double lon2)
    {
        const double R = 6371.0;
        var dLat = ToRad(lat2 - lat1);
        var dLon = ToRad(lon2 - lon1);
        var a = Math.Sin(dLat / 2) * Math.Sin(dLat / 2) +
                Math.Cos(ToRad(lat1)) * Math.Cos(ToRad(lat2)) *
                Math.Sin(dLon / 2) * Math.Sin(dLon / 2);
        var c = 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
        return R * c;
    }

    public ScoreResult Score(List<RouteSubmission> routes, RoundConfig round)
    {
        var customerMap = round.Customers.ToDictionary(c => c.Id);
        var visitedIds = routes.SelectMany(r => r.CustomerIds).ToHashSet();
        var travel = new TravelTable(round);

        var rawDistanceKm = 0.0;
        var capacityPenalty = 0.0;
        var lateMinutes = 0;

        foreach (var route in routes)
        {
            var vehicle = round.Vehicles.FirstOrDefault(v => v.Id == route.VehicleId);
            if (vehicle is null) continue;

            var stops = route.CustomerIds
                .Where(customerMap.ContainsKey)
                .Select(id => customerMap[id])
                .ToList();
            if (stops.Count == 0) continue;

            // Distance: depot → c1 → c2 → ... → depot, on the road matrix
            var prev = RoadNetwork.DepotId;
            foreach (var c in stops)
            {
                rawDistanceKm += travel.Km(prev, c.Id);
                prev = c.Id;
            }
            rawDistanceKm += travel.Km(prev, RoadNetwork.DepotId);

            // Capacity check
            var overload = stops.Sum(c => c.Demand) - vehicle.Capacity;
            if (overload > 0)
                capacityPenalty += overload * CapacityPenaltyPerUnit;

            // Time windows on the clock: each stop's whole minutes late
            lateMinutes += travel.Timeline(stops).Sum(t => (int)Math.Round(t.LateMinutes));
        }

        var timeWindowPenalty = (double)lateMinutes * travel.Schedule.LatePenaltyPerMinute;

        // Unvisited penalty
        var unvisitedCount = round.Customers.Count(c => !visitedIds.Contains(c.Id));
        var unvisitedPenalty = unvisitedCount * UnvisitedPenaltyPerCustomer;

        var distanceScore = Math.Round(rawDistanceKm * DistanceScaleFactor, 1);
        var penaltyScore = capacityPenalty + timeWindowPenalty + unvisitedPenalty;

        return new ScoreResult(
            DistanceScore: distanceScore,
            PenaltyScore: penaltyScore,
            TotalScore: distanceScore + penaltyScore,
            RawDistanceKm: Math.Round(rawDistanceKm, 2),
            CapacityPenalty: capacityPenalty,
            TimeWindowPenalty: timeWindowPenalty,
            UnvisitedPenalty: unvisitedPenalty,
            LateMinutes: lateMinutes);
    }

    private static double ToRad(double deg) => deg * Math.PI / 180.0;
}
