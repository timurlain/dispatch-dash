import { useMemo, useCallback, useRef, useState } from 'react';
import { Map, Source, Layer, Marker } from 'react-map-gl/maplibre';
import type { MapRef } from 'react-map-gl/maplibre';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { Feature, FeatureCollection, LineString } from 'geojson';
import type { Customer, Depot, TrafficSegment } from '../types';
import { SOLVERTECH_CREDIT, VEHICLE_COLORS, useMapStyle } from '../lib/mapHelpers';
import { beginLongPressDrag, noTouchCallout } from '../lib/longPressDrag';

interface Props {
  customers: Customer[];
  depot: Depot;
  routes: globalThis.Map<string, string[]>;
  /** Truck being edited; '' when nothing is edited (e.g. showing a solution). */
  activeVehicleId: string;
  trafficSegments: TrafficSegment[];
  onCustomerClick?: (customerId: string) => void;
  /** Vehicle ids in display order, so colours match the truck buttons. Defaults to the routes' key order. */
  vehicleOrder?: string[];
  /** Hold-drag of a customer ended: on another customer (its id) or on empty map (null). Absent = no dragging. */
  onStopDrop?: (draggedId: string, targetId: string | null) => void;
}

export default function GameMap({
  customers, depot, routes, activeVehicleId, trafficSegments, onCustomerClick, vehicleOrder, onStopDrop,
}: Props) {
  const readOnly = !onCustomerClick;
  const customerMap = useMemo(
    () => new globalThis.Map(customers.map(c => [c.id, c])),
    [customers],
  );
  const vehicleIds = useMemo(() => vehicleOrder ?? [...routes.keys()], [vehicleOrder, routes]);

  /** customerId → { vehicle index, position in that vehicle's route } */
  const owner = useMemo(() => {
    const m = new globalThis.Map<string, { vehicleIdx: number; order: number }>();
    vehicleIds.forEach((vid, idx) => {
      (routes.get(vid) ?? []).forEach((cid, order) => m.set(cid, { vehicleIdx: idx, order }));
    });
    return m;
  }, [routes, vehicleIds]);

  // Fit all customers and the depot on screen (phones are narrow; a fixed zoom cut points off).
  const bounds = useMemo((): [[number, number], [number, number]] => {
    const lons = [depot.lon, ...customers.map(c => c.lon)];
    const lats = [depot.lat, ...customers.map(c => c.lat)];
    return [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]];
  }, [customers, depot]);

  const routeGeoJson = useMemo((): FeatureCollection<LineString> => {
    const features: Feature<LineString>[] = [];
    vehicleIds.forEach((vid, idx) => {
      const ids = routes.get(vid) ?? [];
      if (ids.length === 0) return;
      const coordinates: [number, number][] = [
        [depot.lon, depot.lat],
        ...ids.map(id => {
          const c = customerMap.get(id);
          return c ? [c.lon, c.lat] as [number, number] : [depot.lon, depot.lat] as [number, number];
        }),
        [depot.lon, depot.lat],
      ];
      features.push({
        type: 'Feature',
        properties: {
          color: VEHICLE_COLORS[idx % VEHICLE_COLORS.length],
          isActive: readOnly || vid === activeVehicleId ? 'true' : 'false',
        },
        geometry: { type: 'LineString', coordinates },
      });
    });
    return { type: 'FeatureCollection', features };
  }, [vehicleIds, routes, depot, activeVehicleId, customerMap, readOnly]);

  const trafficGeoJson = useMemo((): FeatureCollection<LineString> => {
    const features: Feature<LineString>[] = [];
    trafficSegments.forEach(seg => {
      const from = customerMap.get(seg.fromId);
      const to = customerMap.get(seg.toId);
      if (!from || !to) return;
      features.push({
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: [[from.lon, from.lat], [to.lon, to.lat]] },
      });
    });
    return { type: 'FeatureCollection', features };
  }, [trafficSegments, customerMap]);

  const mapRef = useRef<MapRef>(null);
  const suppressClickUntil = useRef(0);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; over: string | null } | null>(null);

  const handleMarkerClick = useCallback((e: React.MouseEvent, customerId: string) => {
    e.stopPropagation();
    if (Date.now() < suppressClickUntil.current) return;
    onCustomerClick?.(customerId);
  }, [onCustomerClick]);

  /** The customer under a screen point, other than the one being dragged (the ghost lets pointer events through). */
  const stopAt = (x: number, y: number, dragged: string): string | null => {
    const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-stop-id]');
    const id = el?.dataset.stopId ?? null;
    return id === dragged ? null : id;
  };

  const startMarkerDrag = (e: React.PointerEvent, id: string) => {
    if (!onStopDrop) return;
    const pan = () => mapRef.current?.getMap().dragPan;
    const finish = () => { pan()?.enable(); setDrag(null); };
    beginLongPressDrag(e, {
      onStart: (x, y) => { pan()?.disable(); setDrag({ id, x, y, over: null }); },
      onMove: (x, y) => setDrag({ id, x, y, over: stopAt(x, y, id) }),
      onEnd: (x, y) => {
        suppressClickUntil.current = Date.now() + 500;
        const over = stopAt(x, y, id);
        finish();
        onStopDrop(id, over);
      },
      onCancel: finish,
    });
  };

  const activeIdx = vehicleIds.indexOf(activeVehicleId);
  const mapStyle = useMapStyle();

  if (!mapStyle) {
    return <div style={{ width: '100%', height: '100%', background: '#0f172a' }} />;
  }

  return (
    <>
    <Map
      ref={mapRef}
      initialViewState={{ bounds, fitBoundsOptions: { padding: 36 } }}
      style={{ width: '100%', height: '100%' }}
      mapStyle={mapStyle.url}
      doubleClickZoom={false}
      dragRotate={false}
      touchPitch={false}
      pitchWithRotate={false}
      touchZoomRotate={{ around: 'center' }}
      attributionControl={{ compact: true, customAttribution: mapStyle.isSolverTech ? SOLVERTECH_CREDIT : undefined }}
    >
      <Source id="routes" type="geojson" data={routeGeoJson}>
        <Layer
          id="routes-active"
          type="line"
          filter={['==', ['get', 'isActive'], 'true']}
          paint={{ 'line-color': ['get', 'color'], 'line-width': 4, 'line-opacity': 1 }}
        />
        <Layer
          id="routes-inactive"
          type="line"
          filter={['==', ['get', 'isActive'], 'false']}
          paint={{
            'line-color': ['get', 'color'],
            'line-width': 2,
            'line-opacity': 0.5,
            'line-dasharray': [2, 1],
          }}
        />
      </Source>

      {trafficGeoJson.features.length > 0 && (
        <Source id="traffic" type="geojson" data={trafficGeoJson}>
          <Layer
            id="traffic-segments"
            type="line"
            paint={{
              'line-color': '#ef4444',
              'line-width': 6,
              'line-opacity': 0.6,
              'line-dasharray': [3, 2],
            }}
          />
        </Source>
      )}

      <Marker longitude={depot.lon} latitude={depot.lat} anchor="center" style={{ zIndex: 0 }}>
        <div style={{
          background: '#22c55e', border: '2px solid #16a34a', borderRadius: 4,
          width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontSize: 16,
        }}>
          🏭
        </div>
      </Marker>

      {customers.map(c => {
        const own = owner.get(c.id);
        const color = own ? VEHICLE_COLORS[own.vehicleIdx % VEHICLE_COLORS.length] : undefined;
        const onActive = own !== undefined && (readOnly || own.vehicleIdx === activeIdx);
        const bg = color ?? '#1e293b';
        const border = color ?? '#94a3b8';
        const label = onActive ? `${own!.order + 1}` : c.id;
        const twIcon = c.timeWindow === 'morning' ? '🌅' : c.timeWindow === 'afternoon' ? '🌙' : '';
        const rushIcon = c.isRushOrder ? '🆘' : '';
        // Customers still to serve stay on top; other trucks' stops are dimmed.
        const zIndex = own === undefined ? 3 : onActive ? 2 : 1;
        const isDragged = drag?.id === c.id;
        const isTarget = drag?.over === c.id;
        const opacity = isDragged ? 0.3 : own !== undefined && !onActive && !isTarget ? 0.6 : 1;

        return (
          <Marker key={c.id} longitude={c.lon} latitude={c.lat} anchor="center" style={{ zIndex }}>
            <div
              data-stop-id={c.id}
              onClick={readOnly ? undefined : (e) => handleMarkerClick(e, c.id)}
              onPointerDown={readOnly ? undefined : (e) => startMarkerDrag(e, c.id)}
              onContextMenu={e => e.preventDefault()}
              style={{
                display: 'flex', flexDirection: 'column', alignItems: 'center',
                cursor: readOnly ? 'default' : 'pointer', position: 'relative', opacity,
                transform: isTarget ? 'scale(1.25)' : undefined, ...noTouchCallout,
              }}
            >
              <div style={{
                background: bg, border: isTarget ? '3px solid #ffffff' : `2px solid ${border}`, borderRadius: '50%',
                width: 30, height: 30, display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: own ? '#0f172a' : '#e2e8f0', fontFamily: 'monospace', fontWeight: 700, fontSize: 13,
                position: 'relative',
              }}>
                {label}
                {(twIcon || rushIcon) && (
                  <span style={{ position: 'absolute', top: -9, right: -9, fontSize: 13 }}>
                    {twIcon}{rushIcon}
                  </span>
                )}
              </div>
              {c.demand > 0 && !readOnly && (
                <span style={{
                  fontSize: 10, color: '#94a3b8', fontFamily: 'monospace', fontWeight: 600,
                  marginTop: 1, background: '#0f172aCC', borderRadius: 3, padding: '0 3px',
                }}>
                  {c.demand}j
                </span>
              )}
            </div>
          </Marker>
        );
      })}
    </Map>
    {drag && (
      <div style={{
        position: 'fixed', left: drag.x, top: drag.y - 56, transform: 'translateX(-50%)',
        pointerEvents: 'none', zIndex: 50, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2,
      }}>
        <div style={{
          width: 36, height: 36, borderRadius: '50%', background: '#f97316', border: '2px solid #fff',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          color: '#0f172a', fontFamily: 'monospace', fontWeight: 700, fontSize: 14,
          boxShadow: '0 4px 12px rgba(0,0,0,.5)',
        }}>
          {drag.id}
        </div>
        <span style={{
          fontSize: 11, fontWeight: 700, color: '#fff', background: '#0f172aE6', borderRadius: 4,
          padding: '1px 6px', whiteSpace: 'nowrap',
        }}>
          {drag.over
            ? (owner.has(drag.over) ? `před ${drag.over}` : 'sem ne')
            : (owner.has(drag.id) ? 'pustit = odebrat' : 'zrušit')}
        </span>
      </div>
    )}
    </>
  );
}
