import { useMemo, useState } from 'react';
import type { BestSolution, RoundConfig, RouteSubmission, ScoreResult } from '../types';
import GameMap from './GameMap';
import { VEHICLE_COLORS } from '../lib/mapHelpers';
import { formatClock, routeTimeline } from '../lib/scoring';

interface Props {
  round: RoundConfig;
  best?: BestSolution;
  /** The player's own routes; omitted on the host screen. */
  mine?: RouteSubmission[];
  myScore?: number;
  /** Map height, e.g. '40vh' on a phone or '100%' inside a sized container. */
  mapHeight?: string;
}

type View = 'best' | 'tasha' | 'mine';

function toRouteMap(round: RoundConfig, routes: RouteSubmission[]) {
  const m = new Map<string, string[]>(round.vehicles.map(v => [v.id, []]));
  routes.forEach(r => m.set(r.vehicleId, r.customerIds));
  return m;
}

export default function SolutionReveal({ round, best, mine, myScore, mapHeight = '40vh' }: Props) {
  const [view, setView] = useState<View>('best');
  const vehicleOrder = useMemo(() => round.vehicles.map(v => v.id), [round.vehicles]);
  // Show TashaSolver as its own view only when it is not already what "best" shows.
  const tasha = best?.tasha && best.source !== 'TashaSolver' ? best.tasha : undefined;

  const shown = view === 'mine' && mine ? mine
    : view === 'tasha' && tasha ? tasha.routes
    : best?.routes;
  const routes = useMemo(() => toRouteMap(round, shown ?? []), [round, shown]);
  const hasWindows = round.customers.some(c => c.timeWindow !== 'none');
  const timelines = useMemo(
    () => hasWindows
      ? round.vehicles
          .map((v, i) => ({ id: v.id, color: VEHICLE_COLORS[i % VEHICLE_COLORS.length], stops: routeTimeline(round, routes.get(v.id) ?? []) }))
          .filter(t => t.stops.length > 0)
      : [],
    [round, routes, hasWindows],
  );

  if (!best) {
    return (
      <div className="bg-slate-800 rounded-xl p-4 w-full text-center text-slate-500 text-sm animate-pulse">
        Počítám nejlepší řešení…
      </div>
    );
  }

  const s: ScoreResult = view === 'tasha' && tasha ? tasha.score : best.score;
  const title = view === 'tasha' ? 'ŘEŠENÍ TASHASOLVERU'
    : view === 'mine' ? 'TVOJE ŘEŠENÍ'
    : best.isProvenOptimal ? 'OPTIMÁLNÍ ŘEŠENÍ' : 'NEJLEPŠÍ NALEZENÉ ŘEŠENÍ';
  const gap = myScore !== undefined && best.score.totalScore > 0
    ? Math.round(((myScore - best.score.totalScore) / best.score.totalScore) * 100)
    : null;

  const tabs: [View, string][] = [['best', 'Nejlepší']];
  if (tasha) tabs.push(['tasha', 'TashaSolver']);
  if (mine) tabs.push(['mine', 'Moje']);

  return (
    <div className="bg-slate-800 rounded-xl p-3 w-full space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h3 className="text-orange-500 font-bold text-sm">{title}</h3>
        {tabs.length > 1 && (
          <div className="flex rounded-lg overflow-hidden border border-slate-600 text-xs font-bold">
            {tabs.map(([v, label]) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={`px-2.5 py-1 ${view === v ? 'bg-orange-500 text-white' : 'text-slate-400'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-lg overflow-hidden" style={{ height: mapHeight }}>
        <GameMap
          customers={round.customers}
          depot={round.depot}
          routes={routes}
          activeVehicleId=""
          trafficSegments={round.trafficSegments}
          vehicleOrder={vehicleOrder}
        />
      </div>

      {timelines.length > 0 && (
        <div className="space-y-0.5 text-[11px] leading-snug font-mono">
          {timelines.map(t => (
            <div key={t.id} className="flex flex-wrap gap-x-2">
              <span className="font-bold" style={{ color: t.color }}>{t.id}</span>
              {t.stops.map(st => (
                <span key={st.id} className={st.late > 0 ? 'text-red-400 font-bold' : 'text-slate-400'}>
                  {st.id}{st.window === 'morning' ? '🌅' : st.window === 'afternoon' ? '🌙' : ''} {formatClock(st.arrival)}{st.late > 0 ? ` +${st.late}′` : ''}
                </span>
              ))}
            </div>
          ))}
        </div>
      )}

      {view === 'tasha' && (
        <p className="text-xs text-slate-400 leading-snug">
          TashaSolver drží kapacitu a časová okna jako tvrdá omezení: kamion nepřetíží, raději zákazníka vynechá.
        </p>
      )}

      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
        {view !== 'tasha' && (<>
          <span className="text-slate-500">Řešil</span>
          <span className="text-slate-300 text-right font-bold">{best.source}</span>
        </>)}
        <span className="text-slate-500">{view === 'tasha' ? 'Skóre TashaSolveru' : 'Nejlepší skóre'}</span>
        <span className="text-orange-400 font-bold text-right">{Math.round(s.totalScore)}</span>
        {view !== 'tasha' && tasha && (<>
          <span className="text-slate-500">TashaSolver</span>
          <span className="text-slate-300 text-right">{Math.round(tasha.score.totalScore)}</span>
        </>)}
        {myScore !== undefined && (<>
          <span className="text-slate-500">Tvoje skóre</span>
          <span className="text-slate-200 text-right">
            {Math.round(myScore)}{gap !== null && gap > 0 && <span className="text-red-400"> (+{gap} %)</span>}
          </span>
        </>)}
        {view !== 'mine' && (<>
          <span className="text-slate-500">z toho vzdálenost</span>
          <span className="text-slate-400 text-right">{Math.round(s.distanceScore)}</span>
          {s.capacityPenalty > 0 && (<>
            <span className="text-slate-500">penále za kapacitu</span>
            <span className="text-red-400 text-right">+{Math.round(s.capacityPenalty)}</span>
          </>)}
          {s.timeWindowPenalty > 0 && (<>
            <span className="text-slate-500">penále za zpoždění{s.lateMinutes ? ` (${s.lateMinutes} min)` : ''}</span>
            <span className="text-red-400 text-right">+{Math.round(s.timeWindowPenalty)}</span>
          </>)}
          {s.unvisitedPenalty > 0 && (<>
            <span className="text-slate-500">penále za nenavštívené</span>
            <span className="text-red-400 text-right">+{Math.round(s.unvisitedPenalty)}</span>
          </>)}
        </>)}
      </div>
    </div>
  );
}
