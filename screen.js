// Venue screen player: /screen. Shows a pairing code until staff approve it, then renders the
// location's live event locally from shared server state (no pixel streaming between screens).
// The main player owns sound; silent players render the same timeline with audio disabled.
import { qrSvg } from './qr.js';
import { rpc, timedRpc, createClock, esc, applyVenueTheme, LETTERS, secondsLeft, inLeadIn } from './events-api.js';

const app = document.getElementById('app');
const SECRET_KEY = 'cuego_screen_secret';
const clock = createClock();
let data = null;
let timer = null;
let frame = null;
let lastKey = '';
let failures = 0;
let audio = null;
let soundEnabled = false;
let lastBeep = null;

export function stopScreen() { clearTimeout(timer); cancelAnimationFrame(frame); timer = null; frame = null; document.body.classList.remove('screen-mode'); }

export async function initScreen() {
  stopScreen();
  document.title = 'Cuego screen';
  document.body.classList.add('screen-mode');
  lastKey = '';
  await poll();
  loop();
}

let pairingRequest = null;
let unknownPolls = 0;
// Only one pairing request at a time, so the code on screen always matches the stored secret.
function newPairing() {
  pairingRequest = pairingRequest || rpc('request_screen_pairing').then(p => { localStorage.setItem(SECRET_KEY, p.secret); return p.secret; }).finally(() => { pairingRequest = null; });
  return pairingRequest;
}

async function poll() {
  clearTimeout(timer);
  try {
    let secret = localStorage.getItem(SECRET_KEY) || await newPairing();
    const next = await timedRpc(clock, 'screen_poll', { p_secret: secret, p_clock_offset_ms: clock.offset });
    // A revoked screen starts over at once; an unknown one must be confirmed twice so a
    // transient glitch never throws away a working pairing.
    unknownPolls = next.expired ? unknownPolls + 1 : 0;
    if (next.revoked || unknownPolls >= 2) {
      localStorage.removeItem(SECRET_KEY);
      unknownPolls = 0;
      secret = await newPairing();
      data = await timedRpc(clock, 'screen_poll', { p_secret: secret });
    } else if (!next.expired) data = next;
    failures = 0;
  } catch { failures++; }
  render();
  // Back off gently while offline; keep showing the last known state meanwhile.
  const delay = failures ? Math.min(10000, 1000 * 2 ** Math.min(failures, 3)) : data?.paired ? 1000 : 2500;
  timer = setTimeout(poll, delay);
}

// The local render time includes this screen's calibration, so staff can line up slow TVs.
const screenNow = () => clock.now() + (data?.player?.calibration_ms || 0);

function key() {
  const s = data?.session;
  return [data?.paired, data?.code, data?.player?.role, data?.player?.name, s?.id, s?.state_version, s?.participant_count, s?.answered_count, failures > 1, soundEnabled, inLeadIn(s, screenNow())].join('|');
}

function render() {
  const k = key();
  if (k === lastKey) return;
  lastKey = k;
  if (!data) { app.innerHTML = '<main class="screen-app"><div class="screen-center"><h1>Connecting…</h1></div></main>'; return; }
  if (!data.paired) { pairingView(); return; }
  const s = data.session;
  const loc = data.location;
  let body;
  if (!s) body = `<div class="screen-center"><h1 class="screen-title">${esc(loc?.name || '')}</h1><p class="screen-sub">Next event coming up soon</p></div>`;
  else if (s.mode === 'karaoke') body = karaokeView(s, loc);
  else if (s.status === 'ended' || s.phase === 'final') body = boardView(s, "That's the quiz!", true);
  else if (s.phase === 'lobby') body = lobbyView(s, loc);
  else if (s.phase === 'question') body = questionView(s);
  else if (s.phase === 'reveal') body = revealView(s);
  else body = boardView(s, 'Leaderboard', false);
  const main = data.player.role === 'main';
  app.innerHTML = `<main class="venue-app screen-app"><header class="screen-top"><div class="venue-brand">${loc?.logo_url ? `<img src="${esc(loc.logo_url)}" alt="">` : ''}<strong>${esc(loc?.name || '')}</strong></div>
    ${s && s.status !== 'ended' ? `<div class="screen-join">Join at <strong>${esc(location.host)}/play</strong> · code <strong class="screen-code">${esc(s.join_code)}</strong></div>` : ''}</header>
    <section class="screen-body">${body}</section>
    <footer class="screen-status"><span class="screen-dot ${failures > 1 ? 'off' : 'on'}"></span>${esc(data.player.name)} · ${main ? 'Main screen (sound)' : 'Silent screen'}${failures > 1 ? ' · Reconnecting…' : ''}
    ${main && !soundEnabled ? '<button class="screen-sound" data-sound>Tap to enable sound</button>' : ''}</footer></main>`;
  applyVenueTheme(app.querySelector('.venue-app'), loc);
  app.querySelector('[data-sound]')?.addEventListener('click', enableSound);
  if (s?.phase === 'reveal' && lastBeep !== `reveal-${s.state_version}`) { lastBeep = `reveal-${s.state_version}`; chime(); }
}

function pairingView() {
  app.innerHTML = `<main class="screen-app screen-pairing"><div class="screen-center">
    <img class="screen-logo" src="/assets/cuego-logo.webp" alt="Cuego" width="1000" height="333">
    <p class="screen-sub">Pair this screen</p>
    <p class="screen-pair-code" aria-label="Pairing code">${esc(String(data.code || '').replace(/(\d{3})(\d{3})/, '$1 $2'))}</p>
    <p class="screen-help">On a staff phone, open <strong>Cuego host → Screens</strong> and enter this code.</p>
    ${failures > 1 ? '<p class="screen-help">Reconnecting…</p>' : ''}</div></main>`;
}

function lobbyView(s, loc) {
  const url = `${location.origin}/play?code=${encodeURIComponent(s.join_code)}`;
  return `<div class="screen-lobby"><div class="screen-lobby-text"><p class="screen-kicker">Tonight at ${esc(loc?.name || '')}</p><h1 class="screen-title">${esc(s.title)}</h1>
    <p class="screen-sub">Scan to join, or go to <strong>${esc(location.host)}/play</strong> and enter</p>
    <p class="screen-pair-code">${esc(s.join_code)}</p>
    <p class="screen-sub">${s.participant_count} ${s.participant_count === 1 ? 'team' : 'teams'} ready</p>
    <ul class="screen-teams">${(s.leaderboard || []).map(t => `<li>${esc(t.team)}</li>`).join('')}</ul></div>
    <div class="screen-qr">${qrSvg(url, { label: 'Scan to join the quiz' })}</div></div>`;
}

function karaokeView(s, loc) {
  if (s.status === 'ended') return `<div class="screen-center"><h1 class="screen-title">Thanks for singing!</h1></div>`;
  const now = s.now_singing, url = `${location.origin}/play?code=${encodeURIComponent(s.join_code)}`;
  return `<div class="screen-karaoke"><div class="screen-karaoke-main">
    <p class="screen-kicker">${esc(s.title)}</p>
    ${now ? `<p class="screen-sub">Now singing</p><h1 class="screen-title">${esc(now.singer)}</h1><p class="screen-song">${esc(now.song)}${now.artist ? ` <span>· ${esc(now.artist)}</span>` : ''}</p>`
      : `<h1 class="screen-title">The mic is free</h1><p class="screen-sub">Scan to sign up and sing</p>`}
    <h2 class="screen-next-title">Up next</h2>
    <ol class="screen-next">${(s.up_next || []).slice(0, 5).map(r => `<li><strong>${esc(r.singer)}</strong><span>${esc(r.song)}</span></li>`).join('') || '<li><span>No one yet — be first!</span></li>'}</ol></div>
    <div class="screen-karaoke-side"><div class="screen-qr">${qrSvg(url, { label: 'Scan to sign up for karaoke' })}</div><p class="screen-sub">Sign up: code <strong class="screen-code">${esc(s.join_code)}</strong></p></div></div>`;
}

function questionView(s) {
  const q = s.question;
  if (inLeadIn(s, screenNow())) return `<div class="screen-center"><p class="screen-kicker">Question ${s.question_index + 1} of ${s.question_count}</p><h1 class="screen-title">Get ready…</h1></div>`;
  return `<div class="screen-question"><div class="screen-q-head"><span>Question ${s.question_index + 1} of ${s.question_count}</span>
    <span class="screen-timer" data-timer></span></div><h1 class="screen-prompt">${esc(q.prompt)}</h1>
    <ol class="screen-choices">${q.choices.map((c, i) => `<li class="choice-${i}"><span class="play-letter">${LETTERS[i]}</span>${esc(c)}</li>`).join('')}</ol>
    <p class="screen-sub">${s.answered_count || 0} of ${s.participant_count} teams answered</p><div class="screen-bar"><span data-bar></span></div></div>`;
}

function revealView(s) {
  const counts = s.choice_counts || [];
  const total = Math.max(1, counts.reduce((a, b) => a + b, 0));
  return `<div class="screen-question"><div class="screen-q-head"><span>Question ${s.question_index + 1} of ${s.question_count}</span><span>Answer</span></div>
    <h1 class="screen-prompt">${esc(s.question.prompt)}</h1>
    <ol class="screen-choices reveal">${s.question.choices.map((c, i) => `<li class="choice-${i} ${i === s.correct_index ? 'correct' : 'wrong'}"><span class="play-letter">${LETTERS[i]}</span><span class="screen-choice-text">${esc(c)}</span><span class="screen-count">${counts[i] || 0}</span><span class="screen-fill" style="width:${Math.round(100 * (counts[i] || 0) / total)}%"></span></li>`).join('')}</ol></div>`;
}

function boardView(s, heading, final) {
  return `<div class="screen-center"><p class="screen-kicker">${esc(s.title)}</p><h1 class="screen-title">${esc(heading)}</h1>
    <ol class="screen-board ${final ? 'final' : ''}">${(s.leaderboard || []).map(t => `<li><span>${esc(t.team)}</span><strong>${t.score}</strong></li>`).join('') || '<li><span>No teams yet</span></li>'}</ol></div>`;
}

// Countdown and progress bar run locally every frame from the shared timeline.
function loop() {
  frame = requestAnimationFrame(loop);
  const s = data?.session;
  if (!s) return;
  if (key() !== lastKey) render();
  if (s.phase !== 'question') return;
  const now = screenNow();
  const left = secondsLeft(s, now);
  const node = app.querySelector('[data-timer]');
  if (node) { node.textContent = left > 0 ? String(left) : "Time's up"; node.classList.toggle('urgent', left <= 5); }
  const bar = app.querySelector('[data-bar]');
  if (bar) {
    const start = Date.parse(s.phase_started_at), end = Date.parse(s.phase_ends_at);
    bar.style.transform = `scaleX(${Math.max(0, Math.min(1, (end - now) / (end - start)))})`;
  }
  const beepKey = `${s.state_version}-${left}`;
  if (left > 0 && left <= 5 && lastBeep !== beepKey) { lastBeep = beepKey; beep(left === 1 ? 880 : 660, 0.08); }
}

// Simple generated cues; only the main player plays sound, and only after a tap (browser policy).
function enableSound() {
  audio = audio || new (window.AudioContext || window.webkitAudioContext)();
  audio.resume();
  soundEnabled = true;
  beep(660, 0.1);
  lastKey = '';
  render();
}
function beep(freq, length) {
  if (!soundEnabled || data?.player?.role !== 'main' || !audio) return;
  const osc = audio.createOscillator(), gain = audio.createGain();
  osc.frequency.value = freq; gain.gain.value = 0.15;
  osc.connect(gain).connect(audio.destination);
  osc.start(); osc.stop(audio.currentTime + length);
}
function chime() { beep(523, 0.15); setTimeout(() => beep(659, 0.15), 150); setTimeout(() => beep(784, 0.3), 300); }
