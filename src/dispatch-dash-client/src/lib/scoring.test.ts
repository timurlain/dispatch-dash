import { describe, it, expect } from 'vitest';
import { haversineKm, calculateRouteDistance, routeTimeline, routeDistanceScore } from './scoring';

describe('haversineKm', () => {
  it('calculates Zašová to Zlín ≈ 36km', () => {
    const dist = haversineKm(49.4547, 18.0231, 49.2268, 17.6669);
    expect(dist).toBeGreaterThan(33);
    expect(dist).toBeLessThan(40);
  });

  it('same point returns 0', () => {
    expect(haversineKm(49.4547, 18.0231, 49.4547, 18.0231)).toBeCloseTo(0);
  });
});

describe('calculateRouteDistance', () => {
  const depot = { lat: 49.4547, lon: 18.0231 };
  const customers = [
    { lat: 49.3388, lon: 17.9962 }, // A - Vsetín
    { lat: 49.4583, lon: 18.1431 }, // B - Rožnov
  ];

  it('includes return to depot', () => {
    const dist = calculateRouteDistance(depot, customers);
    expect(dist).toBeGreaterThan(0);
  });

  it('empty route returns 0', () => {
    expect(calculateRouteDistance(depot, [])).toBe(0);
  });
});

describe('routeTimeline', () => {
  // Depot and two customers, 30 min apart in a straight line: D -30- M -30- A.
  const round = {
    roundNumber: 2, title: '', description: '', timerSeconds: 0, introSeconds: 0,
    depot: { name: 'D', lat: 0, lon: 0 },
    vehicles: [{ id: 'V1', capacity: 10, preloadedUnits: 0 }],
    customers: [
      { id: 'M', name: 'M', lat: 0, lon: 0, demand: 1, timeWindow: 'morning' as const, isRushOrder: false },
      { id: 'A', name: 'A', lat: 0, lon: 0, demand: 1, timeWindow: 'afternoon' as const, isRushOrder: false },
    ],
    trafficSegments: [],
    schedule: { dayStartMinutes: 480, serviceMinutes: 10, morningEndMinutes: 540, afternoonStartMinutes: 660, afternoonEndMinutes: 960, latePenaltyPerMinute: 10 },
    travel: {
      ids: ['DEPOT', 'M', 'A'],
      km: [[0, 25, 50], [25, 0, 25], [50, 25, 0]],
      minutes: [[0, 30, 60], [30, 0, 30], [60, 30, 0]],
    },
  };

  it('waits for an afternoon window and is late for a morning one', () => {
    const t = routeTimeline(round, ['A', 'M']);
    expect(t[0]).toMatchObject({ id: 'A', arrival: 660, late: 0 }); // 9:00, waits until 11:00
    expect(t[1]).toMatchObject({ id: 'M', arrival: 700, late: 160 }); // 11:10 + 30 min, window closed 9:00
  });

  it('scores distance from the road matrix', () => {
    expect(routeDistanceScore(round, ['M', 'A'])).toBe(1000); // 25 + 25 + 50 km × 10
  });
});
