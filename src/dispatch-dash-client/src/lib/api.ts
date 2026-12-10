/**
 * Address of the game server. Empty when the client is served by the server itself (local dev, and
 * dispatch-dash.azurewebsites.net). The Static Web Apps build sets VITE_API_BASE to the App Service
 * address, because that host serves only the static files.
 */
const API_BASE = (import.meta.env.VITE_API_BASE ?? '').replace(/\/$/, '');

export function apiUrl(path: string): string {
  return API_BASE + path;
}

/** Absolute form, for places that need a full URL (the map style). */
export function absoluteApiUrl(path: string): string {
  return API_BASE ? API_BASE + path : window.location.origin + path;
}
