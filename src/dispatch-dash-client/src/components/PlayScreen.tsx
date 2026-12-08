import { useState, useEffect, useRef } from 'react';
import type { RoundConfig } from '../types';
import { useGameState } from '../hooks/useGameState';
import GameMap from './GameMap';
import BottomBar from './BottomBar';

interface Props {
  round: RoundConfig;
  timerSeconds: number | null;
  onSubmit: (routes: { vehicleId: string; customerIds: string[] }[]) => void;
}

export default function PlayScreen({ round, timerSeconds, onSubmit }: Props) {
  const {
    routes,
    activeVehicleId,
    setActiveVehicleId,
    toggleCustomer,
    removeCustomer,
    moveStop,
    undo,
    canUndo,
    getVehicleLoad,
    getVehicleDistance,
    totalVisited,
    toSubmission,
    reset,
  } = useGameState(round);

  const [submitted, setSubmitted] = useState(false);

  // Short buzz on every tap; a longer one when the truck goes over capacity (Android only).
  const handleCustomerTap = (customerId: string) => {
    const vehicle = round.vehicles.find(v => v.id === activeVehicleId);
    const adding = !(routes.get(activeVehicleId) ?? []).includes(customerId);
    const demand = round.customers.find(c => c.id === customerId)?.demand ?? 0;
    const overload = adding && vehicle !== undefined
      && getVehicleLoad(activeVehicleId) <= vehicle.capacity
      && getVehicleLoad(activeVehicleId) + demand > vehicle.capacity;
    navigator.vibrate?.(overload ? [30, 30, 30] : 10);
    toggleCustomer(customerId);
  };

  // Hold-drag on the map: drop onto a stop → insert before it on that stop's truck; drop on empty map → remove.
  const handleStopDrop = (dragged: string, target: string | null) => {
    if (target === null) {
      if ([...routes.values()].some(r => r.includes(dragged))) {
        removeCustomer(dragged);
        navigator.vibrate?.(10);
      }
      return;
    }
    const owner = [...routes.entries()].find(([, r]) => r.includes(target));
    if (!owner) return;
    const [vehicleId, route] = owner;
    moveStop(dragged, vehicleId, route.filter(id => id !== dragged).indexOf(target));
    navigator.vibrate?.(10);
  };

  // Local countdown timer — ticks every second, syncs with server ticks
  const [localTimer, setLocalTimer] = useState<number | null>(timerSeconds);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Sync with server timer when it changes
  useEffect(() => {
    if (timerSeconds !== null) {
      setLocalTimer(timerSeconds);
    }
  }, [timerSeconds]);

  // Local countdown every second
  useEffect(() => {
    if (localTimer === null) return;

    intervalRef.current = setInterval(() => {
      setLocalTimer(prev => {
        if (prev === null || prev <= 0) {
          if (intervalRef.current) clearInterval(intervalRef.current);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [localTimer === null]); // only restart interval when timer starts/stops

  const handleSubmit = () => {
    if (submitted) return;
    setSubmitted(true);
    onSubmit(toSubmission());
  };

  // Auto-submit when timer hits 0
  useEffect(() => {
    if (localTimer === 0 && !submitted) {
      handleSubmit();
    }
  }, [localTimer, submitted]);

  return (
    <div className="flex flex-col" style={{ height: '100dvh' }}>
      <div className="bg-slate-800 border-b border-slate-700 px-4 py-2 flex items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <span className="text-orange-500 font-bold text-sm">Kolo {round.roundNumber}</span>
          <span className="text-slate-500 mx-2">|</span>
          <span className="text-slate-300 text-sm truncate">{round.title}</span>
        </div>
        {localTimer !== null && (
          <span
            className={`font-bold font-mono tabular-nums text-2xl md:text-3xl ${
              localTimer <= 15 ? 'text-red-400 animate-pulse' : 'text-slate-100'
            }`}
          >
            {Math.floor(localTimer / 60)}:{String(localTimer % 60).padStart(2, '0')}
          </span>
        )}
      </div>
      <div className="flex-1 relative min-h-0">
        <GameMap
          customers={round.customers}
          depot={round.depot}
          routes={routes}
          activeVehicleId={activeVehicleId}
          trafficSegments={round.trafficSegments}
          vehicleOrder={round.vehicles.map(v => v.id)}
          onCustomerClick={submitted ? () => {} : handleCustomerTap}
          onStopDrop={submitted ? undefined : handleStopDrop}
        />
        {submitted && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-900/50">
            <div className="bg-slate-800 rounded-xl p-6 text-center">
              <p className="text-2xl font-bold text-green-400">✓ Odesláno!</p>
              <p className="text-slate-400 mt-2">Čekáme na ostatní hráče...</p>
            </div>
          </div>
        )}
      </div>
      {!submitted && (
        <BottomBar
          round={round}
          activeVehicleId={activeVehicleId}
          activeRoute={routes.get(activeVehicleId) ?? []}
          totalVisited={totalVisited}
          canUndo={canUndo}
          getVehicleLoad={getVehicleLoad}
          getVehicleDistance={getVehicleDistance}
          onSelectVehicle={setActiveVehicleId}
          onRemoveStop={removeCustomer}
          onMoveStop={(id, index) => moveStop(id, activeVehicleId, index)}
          onUndo={undo}
          onSubmit={handleSubmit}
          onClear={reset}
        />
      )}
    </div>
  );
}
