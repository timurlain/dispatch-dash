namespace DispatchDash.Api.Services;

using System.Collections.Concurrent;
using DispatchDash.Api.Data;
using DispatchDash.Api.Models;

/// <summary>Best known solution of a round, scored by <see cref="ScoringService"/>.</summary>
/// <param name="Source">Who found it: "TashaSolver" (precomputed, <see cref="TashaSolverSolutions"/>) or "Dispatch Dash" (this optimizer).</param>
/// <param name="Tasha">TashaSolver's best routes for the round, game-scored, shown next to the best even when they lose
/// (TashaSolver keeps capacity and time windows hard, so in round 3 it drops customers instead of overloading).</param>
public record BestSolution(
    int RoundNumber,
    List<RouteSubmission> Routes,
    ScoreResult Score,
    bool IsProvenOptimal,
    string Source,
    SolverRoutes? Tasha = null);

public record SolverRoutes(List<RouteSubmission> Routes, ScoreResult Score);

/// <summary>
/// Finds the best solution of each round against the exact objective players are scored on.
/// A single uncapacitated vehicle without time windows is solved exactly (Held-Karp);
/// everything else by simulated annealing with fixed seeds, so the result is reproducible.
/// Results are cached per round number.
/// </summary>
public class RouteOptimizer
{
    private const double DistanceScaleFactor = 10.0;
    private const int CapacityPenaltyPerUnit = 1000;
    private const int UnvisitedPenaltyPerCustomer = 1000;

    private readonly ScoringService _scoring;
    private readonly ConcurrentDictionary<int, Lazy<BestSolution>> _cache = new();

    public RouteOptimizer(ScoringService scoring) => _scoring = scoring;

    public BestSolution GetBest(int roundNumber) =>
        _cache.GetOrAdd(roundNumber,
            n => new Lazy<BestSolution>(() => Solve(RoundDefinitions.GetRound(n)))).Value;

    /// <summary>Computes all rounds in the background so the first round end does not wait.</summary>
    public void WarmUp() => _ = Task.Run(() =>
    {
        for (int r = 1; r <= 3; r++)
        {
            try { GetBest(r); }
            catch (Exception ex) { Console.Error.WriteLine($"[RouteOptimizer] Round {r}: {ex.Message}"); }
        }
    });

    public const string OwnSource = "Dispatch Dash";
    public const string TashaSource = "TashaSolver";

    /// <summary>
    /// The better of this optimizer's own solution and TashaSolver's precomputed one, both scored by the
    /// game's own rules. On a tie TashaSolver's is shown; a proven optimum stays marked as such when tied.
    /// </summary>
    public BestSolution Solve(RoundConfig round)
    {
        var own = SolveOwn(round);
        if (!TashaSolverSolutions.ByRound.TryGetValue(round.RoundNumber, out var candidates))
            return own;

        // TashaSolver ran several variants of the round (time-window boundaries); keep the one the game scores best.
        var valid = round.Vehicles.Select(v => v.Id).ToHashSet();
        var known = round.Customers.Select(c => c.Id).ToHashSet();
        var scored = candidates
            .Where(c => c.All(r => valid.Contains(r.VehicleId) && r.CustomerIds.All(known.Contains)))
            .Select(c => (Routes: c, Score: _scoring.Score(c, round)))
            .OrderBy(c => c.Score.TotalScore)
            .ToList();
        if (scored.Count == 0)
            return own;

        var (tashaRoutes, tashaScore) = scored[0];
        var tasha = new SolverRoutes(tashaRoutes, tashaScore);
        const double Tolerance = 0.05;
        if (tashaScore.TotalScore > own.Score.TotalScore + Tolerance)
            return own with { Tasha = tasha };

        var proven = own.IsProvenOptimal && tashaScore.TotalScore <= own.Score.TotalScore + Tolerance;
        return new BestSolution(round.RoundNumber, tashaRoutes, tashaScore, proven, TashaSource, tasha);
    }

    private BestSolution SolveOwn(RoundConfig round)
    {
        var model = new Model(round);
        int[][] routes;
        bool proven;

        var isPureTsp = round.Vehicles.Count == 1
                        && round.Vehicles[0].Capacity >= round.Customers.Sum(c => c.Demand)
                        && round.Customers.All(c => c.TimeWindow == TimeWindow.None)
                        && round.TrafficSegments.Count == 0
                        && round.Customers.Count <= 16;

        if (isPureTsp)
        {
            routes = [HeldKarp(model)];
            proven = true;
        }
        else
        {
            routes = Anneal(model);
            proven = false;
        }

        var submission = routes
            .Select((r, v) => new RouteSubmission(
                round.Vehicles[v].Id,
                r.Select(i => round.Customers[i].Id).ToList()))
            .Where(r => r.CustomerIds.Count > 0)
            .ToList();

        return new BestSolution(round.RoundNumber, submission, _scoring.Score(submission, round), proven, OwnSource);
    }

    // ---------------------------------------------------------------- model

    private sealed class Model
    {
        public readonly int N;            // customers; index N is the depot
        public readonly double[,] Dist;   // road km, depot included, traffic applied
        public readonly double[,] Time;   // driving minutes, depot included, traffic applied
        public readonly int[] Demand;
        public readonly double[] Open;    // window opening minute (day start when none)
        public readonly double[] Close;   // window closing minute (+inf when none)
        public readonly int[] Capacity;
        public readonly double DayStart, Service, LatePerMinute;

        public Model(RoundConfig round)
        {
            var travel = new TravelTable(round);
            N = round.Customers.Count;
            var ids = round.Customers.Select(c => c.Id).Append(RoadNetwork.DepotId).ToArray();
            Dist = new double[N + 1, N + 1];
            Time = new double[N + 1, N + 1];
            for (int i = 0; i <= N; i++)
                for (int j = 0; j <= N; j++)
                {
                    Dist[i, j] = travel.Km(ids[i], ids[j]);
                    Time[i, j] = travel.Minutes(ids[i], ids[j]);
                }

            Demand = round.Customers.Select(c => c.Demand).ToArray();
            var s = travel.Schedule;
            DayStart = s.DayStartMinutes;
            Service = s.ServiceMinutes;
            LatePerMinute = s.LatePenaltyPerMinute;
            Open = new double[N];
            Close = new double[N];
            for (int i = 0; i < N; i++)
            {
                var w = travel.Window(round.Customers[i].TimeWindow);
                Open[i] = w?.Open ?? DayStart;
                Close[i] = w?.Close ?? double.PositiveInfinity;
            }
            Capacity = round.Vehicles.Select(v => v.Capacity).ToArray();
        }

        /// <summary>Same objective as <see cref="ScoringService.Score"/>, without rounding the distance.</summary>
        public double Cost(int[][] routes)
        {
            double km = 0, penalty = 0;
            int visited = 0;
            for (int v = 0; v < routes.Length; v++)
            {
                var r = routes[v];
                int count = r.Length;
                if (count == 0) continue;
                visited += count;
                int prev = N, load = 0;
                double t = DayStart;
                for (int i = 0; i < count; i++)
                {
                    int c = r[i];
                    km += Dist[prev, c];
                    t += Time[prev, c];
                    if (t < Open[c]) t = Open[c];
                    if (t > Close[c]) penalty += Math.Round(t - Close[c]) * LatePerMinute;
                    t += Service;
                    load += Demand[c];
                    prev = c;
                }
                km += Dist[prev, N];
                long overload = (long)load - Capacity[v];
                if (overload > 0) penalty += overload * CapacityPenaltyPerUnit;
            }
            penalty += (N - visited) * UnvisitedPenaltyPerCustomer;
            return km * DistanceScaleFactor + penalty;
        }
    }

    // ---------------------------------------------------------------- exact TSP

    private static int[] HeldKarp(Model m)
    {
        int n = m.N, full = (1 << n) - 1;
        var dp = new double[1 << n, n];
        var parent = new sbyte[1 << n, n];
        for (int s = 0; s <= full; s++)
            for (int j = 0; j < n; j++)
                dp[s, j] = double.PositiveInfinity;
        for (int j = 0; j < n; j++)
        {
            dp[1 << j, j] = m.Dist[n, j];
            parent[1 << j, j] = -1;
        }

        for (int s = 1; s <= full; s++)
            for (int j = 0; j < n; j++)
            {
                if ((s & (1 << j)) == 0 || double.IsPositiveInfinity(dp[s, j])) continue;
                for (int k = 0; k < n; k++)
                {
                    if ((s & (1 << k)) != 0) continue;
                    int t = s | (1 << k);
                    var cand = dp[s, j] + m.Dist[j, k];
                    if (cand < dp[t, k])
                    {
                        dp[t, k] = cand;
                        parent[t, k] = (sbyte)j;
                    }
                }
            }

        int last = 0;
        var best = double.PositiveInfinity;
        for (int j = 0; j < n; j++)
        {
            var c = dp[full, j] + m.Dist[j, n];
            if (c < best) { best = c; last = j; }
        }

        var tour = new int[n];
        int mask = full, cur = last;
        for (int pos = n - 1; pos >= 0; pos--)
        {
            tour[pos] = cur;
            int p = parent[mask, cur];
            mask &= ~(1 << cur);
            cur = p;
        }
        return tour;
    }

    // ---------------------------------------------------------------- simulated annealing

    private static int[][] Anneal(Model m)
    {
        const int Restarts = 6;
        const int Iterations = 250_000;
        int[][]? best = null;
        var bestCost = double.PositiveInfinity;

        for (int restart = 0; restart < Restarts; restart++)
        {
            var rng = new Random(1000 + restart);
            var cur = InitialSolution(m, rng);
            var curCost = m.Cost(cur);
            var localBest = cur;
            var localBestCost = curCost;

            const double t0 = 300, t1 = 0.05;
            for (int it = 0; it < Iterations; it++)
            {
                var temp = t0 * Math.Pow(t1 / t0, (double)it / Iterations);
                var next = Neighbour(m, cur, rng);
                if (next is null) continue;
                var nextCost = m.Cost(next);
                var delta = nextCost - curCost;
                if (delta <= 0 || rng.NextDouble() < Math.Exp(-delta / temp))
                {
                    cur = next;
                    curCost = nextCost;
                    if (curCost < localBestCost - 1e-9)
                    {
                        localBest = cur;
                        localBestCost = curCost;
                    }
                }
            }

            if (localBestCost < bestCost)
            {
                best = localBest;
                bestCost = localBestCost;
            }
        }

        return best!;
    }

    /// <summary>All customers served, shuffled and split evenly; the annealer reshapes it quickly.</summary>
    private static int[][] InitialSolution(Model m, Random rng)
    {
        int vehicles = m.Capacity.Length;
        var order = Enumerable.Range(0, m.N).OrderBy(_ => rng.Next()).ToArray();
        var routes = new List<int>[vehicles];
        for (int v = 0; v < vehicles; v++) routes[v] = [];
        for (int i = 0; i < order.Length; i++) routes[i % vehicles].Add(order[i]);
        return routes.Select(r => r.ToArray()).ToArray();
    }

    private static int[][]? Neighbour(Model m, int[][] cur, Random rng)
    {
        int vehicles = cur.Length;
        var move = rng.Next(100);

        if (move < 55)
        {
            // Relocate one customer (from a route or from "unvisited") to a route position or to "unvisited".
            int c = rng.Next(m.N);
            var next = (int[][])cur.Clone();
            int from = -1;
            for (int v = 0; v < vehicles; v++)
            {
                int idx = Array.IndexOf(cur[v], c);
                if (idx >= 0)
                {
                    from = v;
                    next[v] = RemoveAt(cur[v], idx);
                    break;
                }
            }
            bool drop = rng.Next(100) < 4;
            if (drop)
                return from < 0 ? null : next;
            int to = rng.Next(vehicles);
            int pos = rng.Next(next[to].Length + 1);
            next[to] = InsertAt(next[to], pos, c);
            return next;
        }

        if (move < 80)
        {
            // Swap two served customers (possibly across vehicles).
            int v1 = rng.Next(vehicles), v2 = rng.Next(vehicles);
            if (cur[v1].Length == 0 || cur[v2].Length == 0) return null;
            int i1 = rng.Next(cur[v1].Length), i2 = rng.Next(cur[v2].Length);
            if (v1 == v2 && i1 == i2) return null;
            var next = (int[][])cur.Clone();
            next[v1] = (int[])cur[v1].Clone();
            if (v2 != v1) next[v2] = (int[])cur[v2].Clone();
            (next[v1][i1], next[v2][i2]) = (next[v2][i2], next[v1][i1]);
            return next;
        }

        {
            // 2-opt: reverse a segment inside one route.
            int v = rng.Next(vehicles);
            int len = cur[v].Length;
            if (len < 2) return null;
            int a = rng.Next(len), b = rng.Next(len);
            if (a == b) return null;
            if (a > b) (a, b) = (b, a);
            var next = (int[][])cur.Clone();
            var r = (int[])cur[v].Clone();
            Array.Reverse(r, a, b - a + 1);
            next[v] = r;
            return next;
        }
    }

    private static int[] RemoveAt(int[] a, int idx)
    {
        var r = new int[a.Length - 1];
        Array.Copy(a, 0, r, 0, idx);
        Array.Copy(a, idx + 1, r, idx, a.Length - idx - 1);
        return r;
    }

    private static int[] InsertAt(int[] a, int pos, int value)
    {
        var r = new int[a.Length + 1];
        Array.Copy(a, 0, r, 0, pos);
        r[pos] = value;
        Array.Copy(a, pos, r, pos + 1, a.Length - pos);
        return r;
    }
}
