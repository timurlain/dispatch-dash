namespace DispatchDash.Api.Hubs;

using Microsoft.AspNetCore.SignalR;
using DispatchDash.Api.Data;
using DispatchDash.Api.Models;
using DispatchDash.Api.Services;

public class GameHub : Hub
{
    private readonly GameManager _gameManager;
    private readonly GameTimerService _timerService;

    public GameHub(GameManager gameManager, GameTimerService timerService)
    {
        _gameManager = gameManager;
        _timerService = timerService;
    }

    public async Task JoinGame(string roomCode, string playerName)
    {
        var player = _gameManager.JoinGame(roomCode, playerName, Context.ConnectionId);
        if (player is null)
        {
            await Clients.Caller.SendAsync("Error", "Invalid room code");
            return;
        }
        await Groups.AddToGroupAsync(Context.ConnectionId, roomCode);
        await Clients.Caller.SendAsync("Joined", player.Id, player.Name);

        // Send all player names to the whole room
        var game = _gameManager.GetGame(roomCode)!;
        var playerNames = game.Players.Values.Select(p => p.Name).ToList();
        await Clients.Group(roomCode).SendAsync("PlayerJoined", playerNames, game.Players.Count);
    }

    public async Task JoinAsHost(string roomCode)
    {
        await Groups.AddToGroupAsync(Context.ConnectionId, $"{roomCode}-host");
        await Groups.AddToGroupAsync(Context.ConnectionId, roomCode);
    }

    /// <summary>
    /// Called by a client whose connection dropped and came back: SignalR gives it a new connection id,
    /// which is in no group. Puts it back into its room and, if a round started while it was away,
    /// sends that round so the client does not stay on the old screen.
    /// </summary>
    public async Task Rejoin(string roomCode, string? playerId, int knownRound)
    {
        var game = _gameManager.GetGame(roomCode);
        if (game is null)
        {
            await Clients.Caller.SendAsync("Error", "Room no longer exists");
            return;
        }
        if (playerId is null)
            await Groups.AddToGroupAsync(Context.ConnectionId, $"{roomCode}-host");
        else
            _gameManager.UpdatePlayerConnection(roomCode, playerId, Context.ConnectionId);
        await Groups.AddToGroupAsync(Context.ConnectionId, roomCode);

        if (game.Phase == GamePhase.Playing && game.CurrentRound > knownRound)
        {
            var round = RoundDefinitions.GetRound(game.CurrentRound) with { TimerSeconds = game.RoundTimerSeconds ?? 0 };
            await Clients.Caller.SendAsync("RoundStarting", round, 0);
        }
    }

    public async Task StartRound(string roomCode, int? timerSeconds)
    {
        var round = _gameManager.StartRound(roomCode, timerSeconds);
        if (round is null) return;
        var game = _gameManager.GetGame(roomCode)!;
        await Clients.Group(roomCode).SendAsync("RoundStarting", round, round.IntroSeconds);
        _timerService.StartTimer(roomCode, game.RoundTimerSeconds!.Value, round.IntroSeconds);
    }

    public async Task SubmitSolution(string roomCode, string playerId, List<RouteSubmission> routes)
    {
        var ok = _gameManager.SubmitSolution(roomCode, playerId, routes);
        if (!ok) return;
        var game = _gameManager.GetGame(roomCode)!;
        var name = game.Players.GetValueOrDefault(playerId)?.Name ?? "Unknown";
        await Clients.Group($"{roomCode}-host").SendAsync("SubmissionReceived", name);
        if (_gameManager.AllSubmitted(roomCode))
            await _timerService.EndRound(roomCode);
    }
}
