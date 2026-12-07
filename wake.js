// Keeps venue screens, staff displays and host phones awake while they are open.
// Uses the Screen Wake Lock API where the browser supports it; elsewhere it does nothing.
let lock = null, wanted = false;
async function acquire() {
  if (!wanted || lock || document.hidden || !('wakeLock' in navigator)) return;
  try { lock = await navigator.wakeLock.request('screen'); lock.addEventListener('release', () => { lock = null; }); } catch { lock = null; }
}
document.addEventListener('visibilitychange', acquire);
export function keepAwake() { wanted = true; acquire(); }
export function releaseWake() { wanted = false; lock?.release().catch(() => {}); lock = null; }
