import { useEffect, useRef, useState, useCallback } from 'react';
import { HttpTransportType, HubConnectionBuilder, LogLevel } from '@microsoft/signalr';
import type { HubConnection } from '@microsoft/signalr';
import { apiUrl } from '../lib/api';
import type { RoundConfig, RouteSubmission, LeaderboardEntry, FeasibilityResult, BestSolution } from '../types';

export interface RoundResult {
  playerId: string;
  score?: number;
  distanceScore?: number;
  penaltyScore?: number;
  capacityPenalty?: number;
  timeWindowPenalty?: number;
  unvisitedPenalty?: number;
  rank?: number;
}

export function useSignalR() {
  const connectionRef = useRef<HubConnection | null>(null);
  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [playerName, setPlayerName] = useState<string | null>(null);
  const [playerCount, setPlayerCount] = useState(0);
  const [playerNames, setPlayerNames] = useState<string[]>([]);
  const [round, setRound] = useState<RoundConfig | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [timer, setTimer] = useState<number | null>(null);
  const [results, setResults] = useState<RoundResult[] | null>(null);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [gameOver, setGameOver] = useState(false);
  const [feasibility, setFeasibility] = useState<FeasibilityResult | null>(null);
  const [submissionCount, setSubmissionCount] = useState(0);
  const [bestSolutions, setBestSolutions] = useState<Record<number, BestSolution>>({});
  // Where this client belongs, so it can get back into its room after the connection drops:
  // SignalR reconnects with a new connection id, and the server's groups know only the old one.
  const membershipRef = useRef<{ roomCode: string; host: boolean; playerId: string | null } | null>(null);
  const roundNumberRef = useRef(0);
  // A submission that failed because the connection was down; sent again after the rejoin.
  const pendingSubmitRef = useRef<[string, string, RouteSubmission[]] | null>(null);

  useEffect(() => {
    const conn = new HubConnectionBuilder()
      // No WebSockets: the Free App Service tier allows only 5 at a time, a class needs ~40 players.
      .withUrl(apiUrl('/hub/game'), { transport: HttpTransportType.ServerSentEvents | HttpTransportType.LongPolling })
      // Keep trying for as long as the page is open (the default gives up after ~45 s).
      .withAutomaticReconnect({ nextRetryDelayInMilliseconds: ctx => Math.min(1000 * 2 ** ctx.previousRetryCount, 5000) })
      .configureLogging(LogLevel.Warning)
      .build();

    conn.on('Joined', (id: string, name: string) => {
      if (membershipRef.current) membershipRef.current.playerId = id;
      setPlayerId(id);
      setPlayerName(name);
    });
    conn.on('PlayerJoined', (names: string[], count: number) => {
      setPlayerNames(names);
      setPlayerCount(count);
    });
    conn.on('RoundStarting', (config: RoundConfig, countdownSec: number) => {
      roundNumberRef.current = config.roundNumber;
      setRound(config);
      setCountdown(countdownSec);
      setResults(null);
      setTimer(config.timerSeconds);
      setSubmissionCount(0);
    });
    conn.on('TimerTick', (remaining: number) => setTimer(remaining));
    conn.on('RoundEnded', (subs: RoundResult[]) => {
      setResults(subs);
      setTimer(null);
    });
    conn.on('BestSolution', (best: BestSolution) =>
      setBestSolutions(prev => ({ ...prev, [best.roundNumber]: best })),
    );
    conn.on('LeaderboardUpdate', (lb: LeaderboardEntry[]) => setLeaderboard(lb));
    conn.on('SubmissionReceived', (_playerName: string) =>
      setSubmissionCount(prev => prev + 1),
    );
    conn.on('GameOver', (lb: LeaderboardEntry[], feas: FeasibilityResult) => {
      setLeaderboard(lb);
      setFeasibility(feas);
      setGameOver(true);
    });
    conn.on('Error', (message: string) => {
      console.error('[SignalR] Server error:', message);
    });

    conn.onreconnecting(() => setConnected(false));
    conn.onreconnected(() => {
      setConnected(true);
      const m = membershipRef.current;
      // A player whose join never got an answer has nothing to rejoin with.
      if (m && (m.host || m.playerId))
        conn.invoke('Rejoin', m.roomCode, m.host ? null : m.playerId, roundNumberRef.current)
          .then(() => {
            const pending = pendingSubmitRef.current;
            if (!pending) return;
            pendingSubmitRef.current = null;
            return conn.invoke('SubmitSolution', ...pending);
          })
          .catch(console.error);
    });

    const startConnection = (): Promise<void> =>
      conn.start().then(
        () => setConnected(true),
        () => new Promise<void>(r => setTimeout(r, 3000)).then(startConnection),
      );
    startConnection();
    connectionRef.current = conn;

    return () => {
      conn.stop();
    };
  }, []);

  const joinGame = useCallback((roomCode: string, name: string) => {
    membershipRef.current = { roomCode, host: false, playerId: null };
    connectionRef.current?.invoke('JoinGame', roomCode, name).catch(console.error);
  }, []);

  const joinAsHost = useCallback((roomCode: string) => {
    membershipRef.current = { roomCode, host: true, playerId: null };
    connectionRef.current?.invoke('JoinAsHost', roomCode).catch(console.error);
  }, []);

  /** Resolves false when the call could not reach the server (for example while reconnecting). */
  const startRound = useCallback(async (roomCode: string, seconds: number): Promise<boolean> => {
    try {
      await connectionRef.current?.invoke('StartRound', roomCode, seconds);
      return true;
    } catch (e) {
      console.error(e);
      return false;
    }
  }, []);

  const submitSolution = useCallback(
    (roomCode: string, pid: string, routes: RouteSubmission[]) => {
      connectionRef.current?.invoke('SubmitSolution', roomCode, pid, routes).catch(e => {
        console.error(e);
        pendingSubmitRef.current = [roomCode, pid, routes];
      });
    },
    [],
  );

  return {
    connected,
    playerId,
    playerName,
    playerCount,
    playerNames,
    round,
    countdown,
    timer,
    results,
    leaderboard,
    gameOver,
    feasibility,
    submissionCount,
    bestSolutions,
    joinGame,
    joinAsHost,
    startRound,
    submitSolution,
  };
}
