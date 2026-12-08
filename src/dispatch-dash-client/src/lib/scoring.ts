import type { RoundConfig, Schedule, TimeWindow } from '../types';

const ROAD_FACTOR = 1.3;
const DISTANCE_SCALE = 10;
const FALLBACK_KMH = 60;
export const DEPOT_ID = 'DEPOT';

/** Same defaults as the server's Schedule record. */
export const DEFAULT_SCHEDULE: Schedule = {
  dayStartMinutes: 8 * 60,
  serviceMinutes: 10,
  morningEndMinutes: 9 * 60 + 30,
  afternoonStartMinutes: 11 * 60,
  afternoonEndMinutes: 16 * 60,
  latePenaltyPerMinute: 10,
};

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Straight-line route length in score points (km × 1.3 × 10); used only when a round has no road matrix. */
export function calculateRouteDistance(
  depot: { lat: number; lon: number },
  stops: { lat: number; lon: number }[],
): number {
  if (stops.length === 0) return 0;
  const points = [depot, ...stops, depot];
  let total = 0;
  for (let i = 0; i < points.length - 1; i++) {
    total += haversineKm(points[i].lat, points[i].lon, points[i + 1].lat, points[i + 1].lon);
  }
  return Math.round(total * ROAD_FACTOR * DISTANCE_SCALE * 10) / 10;
}

interface Leg { km: number; minutes: number }

/** Road km and minutes between two ids (customer ids or DEPOT), traffic included — mirrors the server's TravelTable. */
function makeLeg(round: RoundConfig): (from: string, to: string) => Leg {
  const traffic = new Map<string, number>();
  round.trafficSegments.forEach(s => {
    traffic.set(`${s.fromId}|${s.toId}`, s.multiplier);
    traffic.set(`${s.toId}|${s.fromId}`, s.multiplier);
  });
  const mult = (a: string, b: string) => traffic.get(`${a}|${b}`) ?? 1;

  const travel = round.travel;
  if (travel) {
    const idx = new Map(travel.ids.map((id, i) => [id, i]));
    return (a, b) => {
      const i = idx.get(a)!, j = idx.get(b)!;
      const m = mult(a, b);
      return { km: travel.km[i][j] * m, minutes: travel.minutes[i][j] * m };
    };
  }
  const pts = new Map<string, { lat: number; lon: number }>(round.customers.map(c => [c.id, c]));
  pts.set(DEPOT_ID, round.depot);
  return (a, b) => {
    const p = pts.get(a)!, q = pts.get(b)!;
    const km = haversineKm(p.lat, p.lon, q.lat, q.lon) * ROAD_FACTOR * mult(a, b);
    return { km, minutes: km / FALLBACK_KMH * 60 };
  };
}

/** Distance score of one truck's route (depot → stops → depot), in points: road km × 10, one decimal. */
export function routeDistanceScore(round: RoundConfig, ids: string[]): number {
  if (ids.length === 0) return 0;
  const leg = makeLeg(round);
  let km = 0;
  let prev = DEPOT_ID;
  for (const id of ids) { km += leg(prev, id).km; prev = id; }
  km += leg(prev, DEPOT_ID).km;
  return Math.round(km * DISTANCE_SCALE * 10) / 10;
}

export interface StopTiming {
  id: string;
  /** Arrival, minutes after midnight (after waiting for the window to open). */
  arrival: number;
  /** Whole minutes past the window's close; 0 when on time. */
  late: number;
  window: TimeWindow;
}

export function windowBounds(w: TimeWindow, s: Schedule): [number, number] | null {
  if (w === 'morning') return [s.dayStartMinutes, s.morningEndMinutes];
  if (w === 'afternoon') return [s.afternoonStartMinutes, s.afternoonEndMinutes];
  return null;
}

/** Drives a route on the clock exactly as the server scores it. */
export function routeTimeline(round: RoundConfig, ids: string[]): StopTiming[] {
  const s = round.schedule ?? DEFAULT_SCHEDULE;
  const leg = makeLeg(round);
  const byId = new Map(round.customers.map(c => [c.id, c]));
  const out: StopTiming[] = [];
  let t = s.dayStartMinutes;
  let prev = DEPOT_ID;
  for (const id of ids) {
    const c = byId.get(id);
    if (!c) continue;
    t += leg(prev, id).minutes;
    let late = 0;
    const w = windowBounds(c.timeWindow, s);
    if (w) {
      if (t < w[0]) t = w[0];
      if (t > w[1]) late = Math.round(t - w[1]);
    }
    out.push({ id, arrival: t, late, window: c.timeWindow });
    t += s.serviceMinutes;
    prev = id;
  }
  return out;
}

export function formatClock(minutes: number): string {
  const m = Math.floor(minutes);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}
