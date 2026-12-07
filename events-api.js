// Shared helpers for quiz/event pages: Supabase RPC calls, clock alignment and escaping.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function staffSession() {
  try { return JSON.parse(localStorage.getItem('cuego_session') || 'null'); } catch { return null; }
}
export function hasStaffSession() { return Boolean(staffSession()?.access_token); }

async function refreshStaffSession() {
  const s = staffSession();
  if (!s?.refresh_token) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: s.refresh_token })
  });
  if (!r.ok) { localStorage.removeItem('cuego_session'); return false; }
  localStorage.setItem('cuego_session', JSON.stringify(await r.json()));
  return true;
}

// Calls a database RPC. Staff calls send the signed-in session; guest and screen calls never do.
export async function rpc(fn, body = {}, { staff = false, retried = false } = {}) {
  const token = staff ? staffSession()?.access_token : null;
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body)
  });
  if (r.status === 401 && staff && !retried && await refreshStaffSession()) return rpc(fn, body, { staff, retried: true });
  const text = await r.text();
  const data = text ? JSON.parse(text) : null;
  if (!r.ok) {
    const error = new Error(data?.message || `Request failed (${r.status})`);
    error.status = r.status;
    error.code = data?.code;
    throw error;
  }
  return data;
}

// Estimates the server clock from round trips, keeping the sample with the smallest delay.
export function createClock() {
  const samples = [];
  let offset = 0;
  return {
    record(sentAt, receivedAt, serverNow) {
      const server = Date.parse(serverNow);
      if (!Number.isFinite(server)) return;
      const rtt = receivedAt - sentAt;
      samples.push({ rtt, offset: server - (sentAt + rtt / 2) });
      if (samples.length > 10) samples.shift();
      offset = samples.reduce((best, s) => (s.rtt < best.rtt ? s : best)).offset;
    },
    now() { return Date.now() + offset; },
    get offset() { return Math.round(offset); }
  };
}

export async function timedRpc(clock, fn, body, options) {
  const sentAt = Date.now();
  const data = await rpc(fn, body, options);
  if (data?.server_now) clock.record(sentAt, Date.now(), data.server_now);
  return data;
}

export function applyVenueTheme(node, location) {
  if (!node || !location) return;
  node.style.setProperty('--venue-primary', location.primary_colour || '#252629');
  node.style.setProperty('--venue-accent', location.accent_colour || '#7206fd');
  node.dataset.theme = location.theme_style || 'modern';
}

export const LETTERS = ['A', 'B', 'C', 'D'];

// Whole seconds left in the current phase, using the aligned clock.
export function secondsLeft(state, nowMs) {
  if (!state?.phase_ends_at) return null;
  return Math.max(0, Math.ceil((Date.parse(state.phase_ends_at) - nowMs) / 1000));
}
export function inLeadIn(state, nowMs) {
  return state?.phase === 'question' && nowMs < Date.parse(state.phase_started_at);
}
