using DispatchDash.Api.Data;
using DispatchDash.Api.Models;
using DispatchDash.Api.Services;
using Xunit.Abstractions;

namespace DispatchDash.Api.Tests;

public class RouteOptimizerTests(ITestOutputHelper output)
{
    private readonly ScoringService _scoring = new();

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    public void Best_IsScoredByScoringService_AndUsesValidIds(int roundNumber)
    {
        var round = RoundDefinitions.GetRound(roundNumber);
        var best = new RouteOptimizer(_scoring).GetBest(roundNumber);

        output.WriteLine($"Round {roundNumber}: total {best.Score.TotalScore}, distance {best.Score.DistanceScore}, " +
                         $"capacity {best.Score.CapacityPenalty}, windows {best.Score.TimeWindowPenalty}, " +
                         $"unvisited {best.Score.UnvisitedPenalty}, proven {best.IsProvenOptimal}");
        var travel = new TravelTable(round);
        var byId = round.Customers.ToDictionary(c => c.Id);
        foreach (var r in best.Routes)
        {
            var times = travel.Timeline(r.CustomerIds.Select(id => byId[id]).ToList());
            output.WriteLine($"  {r.VehicleId}: " + string.Join(" ", times.Select(t =>
                $"{t.CustomerId}{(byId[t.CustomerId].TimeWindow == TimeWindow.None ? "" : byId[t.CustomerId].TimeWindow == TimeWindow.Morning ? "(am)" : "(pm)")}@{(int)t.ArrivalMinutes / 60}:{(int)t.ArrivalMinutes % 60:00}{(t.LateMinutes > 0 ? $"+{t.LateMinutes:0}" : "")}")));
        }

        Assert.Equal(roundNumber, best.RoundNumber);
        Assert.Equal(_scoring.Score(best.Routes, round).TotalScore, best.Score.TotalScore);

        var vehicleIds = round.Vehicles.Select(v => v.Id).ToHashSet();
        var customerIds = round.Customers.Select(c => c.Id).ToHashSet();
        Assert.All(best.Routes, r => Assert.Contains(r.VehicleId, vehicleIds));
        var visited = best.Routes.SelectMany(r => r.CustomerIds).ToList();
        Assert.All(visited, id => Assert.Contains(id, customerIds));
        Assert.Equal(visited.Count, visited.Distinct().Count());
    }

    [Fact]
    public void Round1_IsProvenOptimal_AndBeatsAlphabeticalTour()
    {
        var round = RoundDefinitions.Round1();
        var best = new RouteOptimizer(_scoring).GetBest(1);
        var naive = _scoring.Score(
            [new RouteSubmission("V1", round.Customers.Select(c => c.Id).ToList())], round);

        Assert.True(best.IsProvenOptimal);
        Assert.Equal(round.Customers.Count, best.Routes.Single().CustomerIds.Count);
        Assert.True(best.Score.TotalScore < naive.TotalScore);
    }

    [Fact]
    public void Round2_ServesEveryoneWithinCapacity()
    {
        var best = new RouteOptimizer(_scoring).GetBest(2);

        Assert.Equal(0, best.Score.UnvisitedPenalty);
        Assert.Equal(0, best.Score.CapacityPenalty);
    }

    [Fact]
    public void Round3_SkipsCustomersInsteadOfOverloading()
    {
        var round = RoundDefinitions.Round3();
        var best = new RouteOptimizer(_scoring).GetBest(3);
        var floor = new FeasibilityChecker().Analyze(round).TheoreticalMinPenalty;

        Assert.Equal(0, best.Score.CapacityPenalty);
        Assert.True(best.Score.UnvisitedPenalty > 0);
        Assert.True(best.Score.PenaltyScore >= floor);
    }

    [Theory]
    [InlineData(1)]
    [InlineData(2)]
    [InlineData(3)]
    public void Best_IsNoWorseThanAnyTashaSolverCandidate(int roundNumber)
    {
        var round = RoundDefinitions.GetRound(roundNumber);
        var best = new RouteOptimizer(_scoring).GetBest(roundNumber);

        foreach (var candidate in TashaSolverSolutions.ByRound[roundNumber])
        {
            var score = _scoring.Score(candidate, round);
            output.WriteLine($"Round {roundNumber} TashaSolver candidate: total {score.TotalScore} " +
                             $"(unvisited {score.UnvisitedPenalty}, capacity {score.CapacityPenalty}, windows {score.TimeWindowPenalty})");
            Assert.True(best.Score.TotalScore <= score.TotalScore + 0.05);
        }
        output.WriteLine($"Round {roundNumber} shown: {best.Source}, {best.Score.TotalScore}");
        Assert.NotNull(best.Tasha);
        Assert.Equal(TashaSolverSolutions.ByRound[roundNumber].Min(c => _scoring.Score(c, round).TotalScore), best.Tasha!.Score.TotalScore);
    }

    [Fact]
    public void Best_IsDeterministic()
    {
        var a = new RouteOptimizer(_scoring).GetBest(3);
        var b = new RouteOptimizer(_scoring).GetBest(3);

        Assert.Equal(a.Score.TotalScore, b.Score.TotalScore);
    }
}
