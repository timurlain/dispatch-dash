namespace DispatchDash.Api.Data;

using DispatchDash.Api.Models;

/// <summary>
/// Routes found offline by TashaSolver (ALNS, prebuilt from the her-179-dev worktree, run through an adapted
/// TashaRunner, 30 s per round, 2026-12-08) on the same road matrix (<see cref="RoadNetwork"/>) and clock
/// windows (<see cref="Models.Schedule"/>) as the game. Time windows and capacity were hard there, an unserved
/// customer cost 1000, a km cost 10; <see cref="Services.RouteOptimizer"/> scores them with the game's rules.
/// Generated; do not edit by hand.
/// </summary>
public static class TashaSolverSolutions
{
    public static readonly IReadOnlyDictionary<int, List<List<RouteSubmission>>> ByRound =
        new Dictionary<int, List<List<RouteSubmission>>>
        {
            [1] =
            [
                // r1: solver cost 2546.1, unserved 0; matrix: SolverTech Meera (Valhalla, TomTom data, car, fastest), computed 2026-12-08
                [
                    new("V1", ["B", "A", "J", "N", "K", "G", "H", "L", "I", "F", "M", "E", "D", "O", "C"]),
                ],
            ],
            [2] =
            [
                // r2: solver cost 5507.0, unserved 0; matrix: SolverTech Meera (Valhalla, TomTom data, car, fastest), computed 2026-12-08
                [
                    new("V1", ["P", "I", "T", "G", "A"]),
                    new("V2", ["B", "C"]),
                    new("V3", ["O", "F", "M", "H", "L", "E", "D"]),
                    new("V4", ["J", "K", "Q", "N", "R", "S"]),
                ],
            ],
            [3] =
            [
                // r3: solver cost 39803.1, unserved 11; matrix: SolverTech Meera (Valhalla, TomTom data, car, fastest), computed 2026-12-08
                [
                    new("V1", ["B", "AD", "V", "C"]),
                    new("V2", ["E", "F", "M", "Y", "Z", "AA"]),
                    new("V3", ["P", "T", "L", "X", "AC"]),
                    new("V4", ["D", "S", "R", "A"]),
                ],
            ],
        };
}
