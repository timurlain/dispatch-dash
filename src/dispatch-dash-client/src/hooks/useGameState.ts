import { useState, useCallback, useMemo } from 'react';
import type { RoundConfig, RouteSubmission } from '../types';
import { routeDistanceScore } from '../lib/scoring';

type Routes = Map<string, string[]>;

interface Snapshot {
  routes: Routes;
  activeVehicleId: string;
}

const MAX_HISTORY = 50;

function emptyRoutes(round: RoundConfig): Routes {
  return new Map(round.vehicles.map(v => [v.id, []]));
}

export function useGameState(round: RoundConfig) {
  const [routes, setRoutes] = useState<Routes>(() => emptyRoutes(round));
  const [activeVehicleId, setActiveVehicleId] = useState(round.vehicles[0].id);
  const [history, setHistory] = useState<Snapshot[]>([]);

  const customerMap = useMemo(
    () => new Map(round.customers.map(c => [c.id, c])),
    [round.customers],
  );

  /** Applies a change and remembers the state before it, so it can be undone. */
  const commit = useCallback((next: Routes) => {
    setHistory(h => [...h.slice(-(MAX_HISTORY - 1)), { routes, activeVehicleId }]);
    setRoutes(next);
  }, [routes, activeVehicleId]);

  /**
   * Tap on a customer: on the active truck → remove it; elsewhere or unassigned →
   * move it to the end of the active truck's route.
   */
  const toggleCustomer = useCallback((customerId: string) => {
    const next = new Map(routes);
    const activeRoute = next.get(activeVehicleId) ?? [];
    if (activeRoute.includes(customerId)) {
      next.set(activeVehicleId, activeRoute.filter(id => id !== customerId));
    } else {
      for (const [vid, route] of next) {
        if (route.includes(customerId)) next.set(vid, route.filter(id => id !== customerId));
      }
      next.set(activeVehicleId, [...(next.get(activeVehicleId) ?? []), customerId]);
    }
    commit(next);
  }, [routes, activeVehicleId, commit]);

  /**
   * Puts a customer at `index` of a truck's route (index counted without the customer itself),
   * taking it off whichever route had it. One undo step; nothing happens if the order is unchanged.
   */
  const moveStop = useCallback((customerId: string, vehicleId: string, index: number) => {
    const next = new Map<string, string[]>();
    for (const [vid, route] of routes) next.set(vid, route.filter(id => id !== customerId));
    const target = [...(next.get(vehicleId) ?? [])];
    target.splice(Math.max(0, Math.min(index, target.length)), 0, customerId);
    next.set(vehicleId, target);
    const same = [...routes].every(([vid, r]) => {
      const n = next.get(vid) ?? [];
      return r.length === n.length && r.every((id, i) => id === n[i]);
    });
    if (!same) commit(next);
  }, [routes, commit]);

  /** Removes a stop from whichever truck has it. */
  const removeCustomer = useCallback((customerId: string) => {
    const next = new Map(routes);
    let changed = false;
    for (const [vid, route] of next) {
      if (route.includes(customerId)) {
        next.set(vid, route.filter(id => id !== customerId));
        changed = true;
      }
    }
    if (changed) commit(next);
  }, [routes, commit]);

  const undo = useCallback(() => {
    const last = history[history.length - 1];
    if (!last) return;
    setHistory(history.slice(0, -1));
    setRoutes(last.routes);
    setActiveVehicleId(last.activeVehicleId);
  }, [history]);

  const getVehicleLoad = useCallback((vehicleId: string) => {
    const ids = routes.get(vehicleId) ?? [];
    return ids.reduce((sum, id) => sum + (customerMap.get(id)?.demand ?? 0), 0);
  }, [routes, customerMap]);

  const getVehicleDistance = useCallback((vehicleId: string) => {
    return routeDistanceScore(round, routes.get(vehicleId) ?? []);
  }, [routes, round]);

  const totalVisited = useMemo(
    () => new Set([...routes.values()].flat()).size,
    [routes],
  );

  const toSubmission = useCallback((): RouteSubmission[] => {
    return [...routes.entries()]
      .filter(([, ids]) => ids.length > 0)
      .map(([vehicleId, customerIds]) => ({ vehicleId, customerIds }));
  }, [routes]);

  /** Clears all routes; undoable. */
  const reset = useCallback(() => {
    if (totalVisited === 0) return;
    commit(emptyRoutes(round));
  }, [round, totalVisited, commit]);

  return {
    routes, activeVehicleId, setActiveVehicleId,
    toggleCustomer, removeCustomer, moveStop, undo, canUndo: history.length > 0,
    getVehicleLoad, getVehicleDistance,
    totalVisited, toSubmission, reset,
  };
}
