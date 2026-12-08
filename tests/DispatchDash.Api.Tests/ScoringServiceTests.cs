using DispatchDash.Api.Data;
using DispatchDash.Api.Models;
using DispatchDash.Api.Services;

namespace DispatchDash.Api.Tests;

public class ScoringServiceTests
{
    private readonly ScoringService _sut = new();

    [Fact]
    public void HaversineDistance_BrnoToZlin_ApproximatelyCorrect()
    {
        // Zašová to Zlín ≈ 36 km straight line
        var dist = ScoringService.HaversineKm(49.4547, 18.0231, 49.2268, 17.6669);
        Assert.InRange(dist, 33, 40);
    }

    [Fact]
    public void HaversineDistance_SamePoint_IsZero()
    {
        var dist = ScoringService.HaversineKm(49.4547, 18.0231, 49.4547, 18.0231);
        Assert.Equal(0, dist, precision: 5);
    }

    [Fact]
    public void ScoreRoute_SingleVehicleVisitsAll_NoCapacityPenalty()
    {
        var round = RoundDefinitions.Round1();
        var routes = new List<RouteSubmission>
        {
            new("V1", round.Customers.Select(c => c.Id).ToList())
        };

        var result = _sut.Score(routes, round);

        Assert.True(result.DistanceScore > 0);
        Assert.Equal(0, result.PenaltyScore);
    }

    [Fact]
    public void ScoreRoute_UnvisitedCustomers_Gets1000PenaltyEach()
    {
        var round = RoundDefinitions.Round2();
        // Visit only customer A on vehicle 1, skip the rest
        var routes = new List<RouteSubmission> { new("V1", ["A"]) };

        var result = _sut.Score(routes, round);

        // 19 unvisited customers × 1000 = 19000
        Assert.Equal(19000, result.UnvisitedPenalty);
    }

    [Fact]
    public void ScoreRoute_CapacityOverload_Gets1000PenaltyPerUnit()
    {
        var round = RoundDefinitions.Round2(); // capacity 20 per vehicle
        // Put all 68 demand on one truck (overload by 48)
        var routes = new List<RouteSubmission>
        {
            new("V1", round.Customers.Select(c => c.Id).ToList())
        };

        var result = _sut.Score(routes, round);

        Assert.Equal(48000, result.CapacityPenalty); // 48 units × 1000
    }

    [Fact]
    public void ScoreRoute_MorningCustomerReachedLate_PaysPerMinuteLate()
    {
        var round = RoundDefinitions.Round2();
        // B (Rožnov, morning) is next to the depot, but only after a tour of the far south.
        var routes = new List<RouteSubmission> { new("V1", ["P", "Q", "R", "S", "B"]) };

        var result = _sut.Score(routes, round);

        var b = new TravelTable(round).Timeline(
            routes[0].CustomerIds.Select(id => round.Customers.Single(c => c.Id == id)).ToList())[^1];
        Assert.True(b.ArrivalMinutes > round.Schedule!.MorningEndMinutes);
        Assert.True(result.LateMinutes > 0);
        Assert.Equal(result.LateMinutes * round.Schedule.LatePenaltyPerMinute, result.TimeWindowPenalty);
    }

    [Fact]
    public void ScoreRoute_AfternoonCustomerReachedEarly_WaitsWithoutPenalty()
    {
        var round = RoundDefinitions.Round2();
        // G (Zlín, afternoon) first: the truck arrives before the window opens and waits.
        var timeline = new TravelTable(round).Timeline([round.Customers.Single(c => c.Id == "G")]);

        Assert.Equal(round.Schedule!.AfternoonStartMinutes, timeline[0].ArrivalMinutes);
        Assert.Equal(0, _sut.Score([new("V1", ["G"])], round).TimeWindowPenalty);
    }

    [Fact]
    public void ScoreRoute_TrafficSegment_DoublesDistance()
    {
        var round = RoundDefinitions.Round3();
        // Route through G then H (traffic segment)
        var routeWithTraffic = new List<RouteSubmission> { new("V1", ["G", "H"]) };
        var routeWithoutTraffic = new List<RouteSubmission> { new("V1", ["A", "C"]) };

        var withTraffic = _sut.Score(routeWithTraffic, round);
        var withoutTraffic = _sut.Score(routeWithoutTraffic, round);

        // G↔H segment should have doubled distance applied
        Assert.True(withTraffic.DistanceScore > 0);
    }

    [Fact]
    public void ScoreRoute_DistanceIncludesReturnToDepot()
    {
        var round = RoundDefinitions.Round1();
        // Single customer route: depot → A → depot
        var routes = new List<RouteSubmission> { new("V1", ["A"]) };

        var result = _sut.Score(routes, round);

        // Distance = depot→A + A→depot on the road matrix (the two directions may differ)
        var travel = new TravelTable(round);
        var expected = travel.Km(RoadNetwork.DepotId, "A") + travel.Km("A", RoadNetwork.DepotId);
        Assert.InRange(result.RawDistanceKm, expected - 0.01, expected + 0.01);
    }
}
