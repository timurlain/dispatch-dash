export type TimeWindow = 'none' | 'morning' | 'afternoon';

export interface Customer {
  id: string;
  name: string;
  lat: number;
  lon: number;
  demand: number;
  timeWindow: TimeWindow;
  isRushOrder: boolean;
}

export interface Depot {
  name: string;
  lat: number;
  lon: number;
}

export interface Vehicle {
  id: string;
  capacity: number;
  preloadedUnits: number;
}

export interface TrafficSegment {
  fromId: string;
  toId: string;
  multiplier: number;
}

/** The day's clock; times are minutes after midnight. Mirrors the server's Schedule record. */
export interface Schedule {
  dayStartMinutes: number;
  serviceMinutes: number;
  morningEndMinutes: number;
  afternoonStartMinutes: number;
  afternoonEndMinutes: number;
  latePenaltyPerMinute: number;
}

/** Road km and driving minutes between the depot ("DEPOT") and the round's customers. */
export interface TravelMatrix {
  ids: string[];
  km: number[][];
  minutes: number[][];
}

export interface RoundConfig {
  roundNumber: number;
  title: string;
  description: string;
  customers: Customer[];
  vehicles: Vehicle[];
  depot: Depot;
  timerSeconds: number;
  introSeconds: number;
  trafficSegments: TrafficSegment[];
  schedule?: Schedule | null;
  travel?: TravelMatrix | null;
}

export interface RouteSubmission {
  vehicleId: string;
  customerIds: string[];
}

export interface ScoreResult {
  distanceScore: number;
  penaltyScore: number;
  totalScore: number;
  rawDistanceKm: number;
  capacityPenalty: number;
  timeWindowPenalty: number;
  unvisitedPenalty: number;
  /** Minutes late summed over all stops (server ≥ the real-time-window change). */
  lateMinutes?: number;
}

export interface LeaderboardEntry {
  playerId: string;
  playerName: string;
  totalScore: number;
  rank: number;
}

export interface FeasibilityResult {
  isFeasible: boolean;
  totalDemand: number;
  totalCapacity: number;
  capacityShortfall: number;
  theoreticalMinPenalty: number;
  explanation: string;
}

export interface BestSolution {
  roundNumber: number;
  routes: RouteSubmission[];
  score: ScoreResult;
  isProvenOptimal: boolean;
  /** Who found it: 'TashaSolver' or 'Dispatch Dash'. */
  source: string;
  /** TashaSolver's routes for the round, scored by the game, shown even when they lose. */
  tasha?: { routes: RouteSubmission[]; score: ScoreResult } | null;
}

export type GamePhase = 'waitingForPlayers' | 'playing' | 'showingResults' | 'gameOver';
