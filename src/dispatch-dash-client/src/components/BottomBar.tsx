import { useEffect, useMemo, useRef, useState } from 'react';
import type { RoundConfig } from '../types';
import VehicleSelector from './VehicleSelector';
import { VEHICLE_COLORS } from '../lib/mapHelpers';
import { formatClock, routeTimeline } from '../lib/scoring';

interface Props {
  round: RoundConfig;
  activeVehicleId: string;
  activeRoute: string[];
  totalVisited: number;
  canUndo: boolean;
  getVehicleLoad: (id: string) => number;
  getVehicleDistance: (id: string) => number;
  onSelectVehicle: (id: string) => void;
  onRemoveStop: (customerId: string) => void;
  onUndo: () => void;
  onSubmit: () => void;
  onClear: () => void;
}

const CONFIRM_MS = 3000;

export default function BottomBar({
  round, activeVehicleId, activeRoute, totalVisited, canUndo,
  getVehicleLoad, getVehicleDistance, onSelectVehicle, onRemoveStop, onUndo, onSubmit, onClear,
}: Props) {
  const distance = getVehicleDistance(activeVehicleId);
  const timeline = useMemo(() => routeTimeline(round, activeRoute), [round, activeRoute]);
  const lateMinutes = timeline.reduce((sum, t) => sum + t.late, 0);
  const hasWindows = round.customers.some(c => c.timeWindow !== 'none');
  const activeIdx = round.vehicles.findIndex(v => v.id === activeVehicleId);
  const color = VEHICLE_COLORS[Math.max(0, activeIdx) % VEHICLE_COLORS.length];

  // ODESLAT needs a second tap within 3 s, so a stray tap does not end the round.
  const [confirming, setConfirming] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (confirmTimer.current) clearTimeout(confirmTimer.current); }, []);

  const handleSubmit = () => {
    if (confirming) {
      if (confirmTimer.current) clearTimeout(confirmTimer.current);
      onSubmit();
      return;
    }
    setConfirming(true);
    confirmTimer.current = setTimeout(() => setConfirming(false), CONFIRM_MS);
  };

  return (
    <div className="bg-slate-800 border-t border-slate-700 p-2 space-y-2">
      <VehicleSelector
        vehicles={round.vehicles}
        activeVehicleId={activeVehicleId}
        getLoad={getVehicleLoad}
        onSelect={onSelectVehicle}
      />

      {/* Stops of the active truck: tap ✕ to remove one without hunting for it on the map. */}
      <div className="flex gap-1.5 overflow-x-auto min-h-[30px] items-center" style={{ scrollbarWidth: 'none' }}>
        {activeRoute.length === 0 ? (
          <span className="text-xs text-slate-500 px-1">Ťukni na zákazníky na mapě v pořadí, jak je kamion objede.</span>
        ) : timeline.map((t, i) => (
          <button
            key={t.id}
            onClick={() => onRemoveStop(t.id)}
            className={`shrink-0 flex items-center gap-1 rounded-full pl-2 pr-1.5 py-0.5 text-xs font-bold text-slate-900 ${t.late > 0 ? 'ring-2 ring-red-500' : ''}`}
            style={{ background: color }}
            aria-label={`Odebrat zákazníka ${t.id}`}
          >
            <span>{i + 1}·{t.id}{t.window === 'morning' ? '🌅' : t.window === 'afternoon' ? '🌙' : ''}</span>
            {hasWindows && (
              <span className={`font-mono font-normal ${t.late > 0 ? 'text-red-800 font-bold' : 'opacity-70'}`}>
                {formatClock(t.arrival)}{t.late > 0 ? ` +${t.late}′` : ''}
              </span>
            )}
            <span className="opacity-60">✕</span>
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col text-xs text-slate-400 leading-tight whitespace-nowrap">
          <span>{'📍'} {totalVisited}/{round.customers.length}</span>
          <span>{'📏'} {distance} b.</span>
          {lateMinutes > 0 && <span className="text-red-400 font-bold">{'⏰'} +{lateMinutes} min</span>}
        </div>
        <div className="flex gap-1.5 whitespace-nowrap">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-slate-200 font-bold py-2.5 px-2.5 rounded-lg transition-colors border border-slate-600"
          >
            ↶ ZPĚT
          </button>
          <button
            onClick={onClear}
            disabled={totalVisited === 0}
            className="bg-slate-700 hover:bg-slate-600 disabled:opacity-40 text-slate-300 font-bold py-2.5 px-3 rounded-lg transition-colors border border-slate-600"
          >
            VYMAZAT
          </button>
          <button
            onClick={handleSubmit}
            className={`${confirming ? 'bg-green-600 hover:bg-green-700 animate-pulse' : 'bg-orange-500 hover:bg-orange-600'} text-white font-bold py-2.5 px-4 rounded-lg transition-colors`}
          >
            {confirming ? 'POTVRDIT?' : 'ODESLAT'}
          </button>
        </div>
      </div>
    </div>
  );
}
