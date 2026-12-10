import { useEffect, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import { absoluteApiUrl } from './api';

export const VEHICLE_COLORS = ['#FF6B35', '#00B4D8', '#22c55e', '#a855f7'];

/**
 * SolverTech map base (TomTom Orbis tiles from our own tile server), served same-origin through
 * the API's /tiles proxy because the tile server sends no CORS headers (the API itself allows our origins).
 */
export const SOLVERTECH_STYLE_PATH = '/tiles/styles/dark';

/** Required credit for the SolverTech base (see the solvertech-map-page skill: keep it, do not restyle it). */
export const SOLVERTECH_CREDIT = '© SolverTech s.r.o. · © TomTom · © OpenStreetMap contributors';

/** Public fallback, used only when the SolverTech tile server cannot be reached. */
export const FALLBACK_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';

let protocolRegistered = false;
function registerPmtiles() {
  if (protocolRegistered) return;
  maplibregl.addProtocol('pmtiles', new Protocol().tile);
  protocolRegistered = true;
}

export interface MapStyleChoice {
  url: string;
  isSolverTech: boolean;
}

let stylePromise: Promise<MapStyleChoice> | null = null;

/** Checks once per page load whether the SolverTech style answers; falls back to CARTO otherwise. */
export function resolveMapStyle(): Promise<MapStyleChoice> {
  if (!stylePromise) {
    registerPmtiles();
    const url = absoluteApiUrl(SOLVERTECH_STYLE_PATH);
    stylePromise = fetch(url, { signal: AbortSignal.timeout(5000) })
      .then(r => (r.ok ? { url, isSolverTech: true } : { url: FALLBACK_STYLE, isSolverTech: false }))
      .catch(() => ({ url: FALLBACK_STYLE, isSolverTech: false }));
  }
  return stylePromise;
}

/** The map style to use, or null while the check is running. */
export function useMapStyle(): MapStyleChoice | null {
  const [style, setStyle] = useState<MapStyleChoice | null>(null);
  useEffect(() => {
    let alive = true;
    resolveMapStyle().then(s => { if (alive) setStyle(s); });
    return () => { alive = false; };
  }, []);
  return style;
}
