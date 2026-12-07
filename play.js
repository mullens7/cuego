// Guest quiz play: /play, /play/{organisation}[/{location}], /play?code=ABC123.
// Venue-branded, one-handed phone layout. All answers are validated and scored by the database.
import { rpc, timedRpc, createClock, esc, applyVenueTheme, LETTERS, secondsLeft, inLeadIn } from './events-api.js';

const app = document.getElementById('app');
const clock = createClock();
let st = null;
let timer = null;
let tick = null;
let lastKey = '';
let busy = false;
let notice = '';

function tokenFor(sessionId) {
  const key = `cuego_guest_${sessionId}`;
  let token = localStorage.getItem(key);
  if (!token) { token = crypto.randomUUID(); localStorage.setItem(key, token); }
  return token;
}
const joinedKey = id => `cuego_guest_joined_${id}`;

export function stopPlay() { clearTimeout(timer); clearInterval(tick); timer = null; tick = null; }

export async function initPlay() {
  stopPlay();
  st = { session: null, state: null, location: null, error: '' };
  lastKey = '';
  const parts = location.pathname.split('/').filter(Boolean);
  const code = new URLSearchParams(location.search).get('code');
  document.title = 'Play | Cuego';
  try {
    if (code) st.session = await rpc('find_event_session', { p_join_code: code });
    else if (parts[1]) st.session = await rpc('find_event_session', { p_organisation_slug: parts[1], p_location_slug: parts[2] || null });
  } catch { st.error = 'We could not reach the quiz. Check your connection and try again.'; }
  if (!st.session) { renderFinder(parts[1], code); return; }
  st.location = st.session.location;
  document.title = `${st.session.title} | ${st.location?.name || 'Quiz'}`;
  await poll();
  tick = setInterval(updateClock, 250);
}

function shell(inner) {
  const loc = st?.location;
  app.innerHTML = `<main class="venue-app play-app"><header class="play-top">
    <div class="venue-brand">${loc?.logo_url ? `<img src="${esc(loc.logo_url)}" alt="">` : ''}<strong>${esc(loc?.name || 'Cuego')}</strong></div>
    ${st?.state?.me?.team ? `<div class="play-me"><span>${esc(st.state.me.team)}</span><strong>${st.state.me.score} pts</strong></div>` : ''}
  </header><section class="play-body">${inner}</section>
  <p class="venue-powered">Powered by <strong>Cuego</strong></p></main>`;
  applyVenueTheme(app.querySelector('.venue-app'), loc);
}

function renderFinder(orgSlug, code) {
  st.location = null;
  const message = st.error || (code ? 'That code does not match a quiz that is running.' : orgSlug ? 'There is no quiz running here right now.' : 'Enter the code shown on the venue screen.');
  shell(`<div class="play-card"><p class="venue-kicker">Join a quiz</p><h1>Ready to play?</h1>
    <p class="play-muted" role="status">${esc(message)}</p>
    <form id="code-form" class="play-form"><label class="venue-field" for="join-code">Quiz code</label>
    <input id="join-code" class="play-input play-code" inputmode="text" autocapitalize="characters" autocomplete="off" maxlength="6" pattern="[A-Za-z0-9]{6}" required placeholder="ABC123" value="${esc(code || '')}">
    <button class="venue-button" type="submit">Find quiz</button></form>
    ${orgSlug ? `<a class="venue-text-button play-link" href="/order/${encodeURIComponent(orgSlug)}">Order from the menu instead</a>` : ''}</div>`);
  app.querySelector('#code-form').addEventListener('submit', e => {
    e.preventDefault();
    const value = app.querySelector('#join-code').value.trim().toUpperCase();
    history.pushState({}, '', `/play?code=${encodeURIComponent(value)}`);
    initPlay();
  });
}

async function poll() {
  clearTimeout(timer);
  if (!st?.session) return;
  try {
    const joined = localStorage.getItem(joinedKey(st.session.id));
    const karaoke = st.session.mode === 'karaoke';
    st.state = await timedRpc(clock, 'get_event_state', { p_session_id: st.session.id, p_guest_token: joined || karaoke ? tokenFor(st.session.id) : null });
    st.location = st.state?.location || st.location;
    st.offline = false;
    // The host may have removed this team; let the guest rejoin.
    if (joined && !karaoke && st.state && !st.state.me) localStorage.removeItem(joinedKey(st.session.id));
  } catch { st.offline = true; }
  render();
  const delay = document.hidden ? 5000 : st.state?.status === 'ended' ? 15000 : st.state?.phase === 'lobby' ? 2000 : 1000;
  timer = setTimeout(poll, st.offline ? 3000 : delay);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && st?.session && timer) poll(); });

function viewKey() {
  const s = st.state;
  if (!s) return 'missing';
  if (s.mode === 'karaoke') return ['k', s.state_version, s.status, JSON.stringify(s.me), st.offline, notice, busy].join('|');
  return [s.state_version, s.phase, s.me?.team, s.me?.choice_index, s.me?.score, s.participant_count, st.offline, notice, busy, inLeadIn(s, clock.now())].join('|');
}

function render() {
  const key = viewKey();
  if (key === lastKey) return;
  // Never replace the page while the guest is typing their team name.
  if (document.activeElement?.id === 'team-name' && st.state?.phase === lastKey.split('|')[1]) return;
  if (['singer', 'song', 'artist'].includes(document.activeElement?.id)) return;
  lastKey = key;
  const s = st.state;
  if (!s) { shell('<div class="play-card"><h1>Quiz not found</h1><p class="play-muted">Ask the team for the code on the screen.</p></div>'); return; }
  const offline = st.offline ? '<p class="play-offline" role="status">Reconnecting…</p>' : '';
  const msg = notice ? `<p class="venue-alert play-notice" role="alert">${esc(notice)}</p>` : '';
  if (s.mode === 'karaoke') { shell(offline + msg + karaokeView(s)); bindKaraoke(); return; }
  if (!s.me && s.status !== 'ended') { shell(offline + msg + joinView(s)); bindJoin(); return; }
  let body = '';
  if (s.status === 'ended' || s.phase === 'final') body = finalView(s);
  else if (s.phase === 'lobby') body = `<div class="play-card play-center"><p class="venue-kicker">${esc(s.title)}</p><h1>You're in!</h1><p class="play-muted">Watch the screen. The first question appears here when the host starts.</p><p class="play-big">${s.participant_count} ${s.participant_count === 1 ? 'team' : 'teams'} joined</p><button class="venue-text-button" data-play="rename">Change team name</button></div>`;
  else if (s.phase === 'question') body = questionView(s);
  else body = revealView(s);
  shell(offline + msg + body);
  app.querySelector('[data-play="rename"]')?.addEventListener('click', () => { localStorage.removeItem(joinedKey(st.session.id)); st.state.me = null; lastKey = ''; render(); });
  app.querySelectorAll('[data-choice]').forEach(b => b.addEventListener('click', () => answer(Number(b.dataset.choice))));
  updateClock();
}

function joinView(s) {
  return `<div class="play-card"><p class="venue-kicker">${esc(s.title)}</p><h1>Join the quiz</h1>
    <p class="play-muted">Pick a team name. It will show on the venue screens.</p>
    <form id="join-form" class="play-form"><label class="venue-field" for="team-name">Team name</label>
    <input id="team-name" class="play-input" maxlength="30" autocomplete="off" enterkeyhint="go" required placeholder="e.g. Quiz Team Aguilera">
    <button class="venue-button" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Joining…' : 'Join'}</button></form></div>`;
}
function bindJoin() {
  app.querySelector('#join-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const name = app.querySelector('#team-name').value;
    busy = true; notice = '';
    try {
      await rpc('join_event_session', { p_session_id: st.session.id, p_team_name: name, p_guest_token: tokenFor(st.session.id) });
      localStorage.setItem(joinedKey(st.session.id), '1');
    } catch (err) { notice = err.message; }
    busy = false; lastKey = '';
    await poll();
  });
}

function questionView(s) {
  const q = s.question;
  const chosen = s.me?.choice_index;
  const locked = chosen !== undefined && chosen !== null;
  const waiting = inLeadIn(s, clock.now());
  return `<div class="play-question"><div class="play-progress"><span>Question ${s.question_index + 1} of ${s.question_count}</span><span class="play-timer" data-timer aria-live="off"></span></div>
    <h1 class="play-prompt">${esc(q.prompt)}</h1>
    <div class="play-choices" role="group" aria-label="Answers">${q.choices.map((c, i) => `<button class="play-choice choice-${i} ${chosen === i ? 'chosen' : ''}" data-choice="${i}" ${locked || busy || waiting ? 'disabled' : ''} aria-pressed="${chosen === i}"><span class="play-letter">${LETTERS[i]}</span><span>${esc(c)}</span></button>`).join('')}</div>
    <p class="play-status" role="status">${locked ? `Locked in: ${LETTERS[chosen]}. Wait for the reveal.` : ''}</p></div>`;
}

function revealView(s) {
  const me = s.me || {};
  const answered = me.choice_index !== undefined && me.choice_index !== null;
  const correct = s.question?.choices?.[s.correct_index];
  const headline = !answered ? 'No answer this time' : me.is_correct ? `Correct! +${me.points_awarded}` : 'Not this time';
  return `<div class="play-card play-center play-result ${answered && me.is_correct ? 'good' : 'miss'}">
    <p class="venue-kicker">Question ${s.question_index + 1} of ${s.question_count}</p><h1>${esc(headline)}</h1>
    <p class="play-muted">The answer was <strong>${LETTERS[s.correct_index] || ''}: ${esc(correct || '')}</strong></p>
    <p class="play-big">You're ${ordinal(me.rank)} with ${me.score ?? 0} points</p></div>`;
}

function finalView(s) {
  const me = s.me;
  return `<div class="play-card play-center"><p class="venue-kicker">${esc(s.title)}</p><h1>That's the quiz!</h1>
    ${me ? `<p class="play-big">You finished ${ordinal(me.rank)} with ${me.score} points</p>` : ''}
    <ol class="play-board">${(s.leaderboard || []).map(t => `<li><span>${esc(t.team)}</span><strong>${t.score}</strong></li>`).join('')}</ol>
    ${st.location?.organisation_slug ? `<a class="venue-button" href="/order/${encodeURIComponent(st.location.organisation_slug)}">Order another round</a>` : ''}</div>`;
}

function karaokeView(s) {
  if (s.status === 'ended') return `<div class="play-card play-center"><p class="venue-kicker">${esc(s.title)}</p><h1>Karaoke has finished</h1><p class="play-muted">Thanks for singing!</p></div>`;
  const mine = s.me?.requests || [];
  const active = mine.filter(r => r.status === 'queued' || r.status === 'singing');
  const now = s.now_singing;
  return `<div class="play-karaoke"><p class="venue-kicker">${esc(s.title)}</p>
    <div class="play-now">${now ? `<span>Now singing</span><strong>${esc(now.singer)}</strong><small>${esc(now.song)}${now.artist ? ` · ${esc(now.artist)}` : ''}</small>` : '<span>The mic is free</span><strong>Be the first to sign up</strong>'}</div>
    ${active.length ? `<h2 class="play-h2">Your songs</h2><ul class="play-requests">${active.map(r => `<li class="${r.status}"><div><strong>${esc(r.song)}</strong><small>${esc(r.singer)}${r.artist ? ` · ${esc(r.artist)}` : ''}</small></div>
      ${r.status === 'singing' ? '<span class="play-badge">You’re on!</span>' : `<span class="play-badge">${r.ahead === 0 ? 'Up next' : `${r.ahead} ahead`}</span><button class="venue-text-button play-cancel" data-cancel="${r.id}">Cancel</button>`}</li>`).join('')}</ul>` : ''}
    ${active.length < 2 ? `<form id="song-form" class="play-form"><h2 class="play-h2">${active.length ? 'Add another song' : 'Sign up to sing'}</h2>
      <label class="venue-field" for="singer">Singer name(s)</label><input id="singer" class="play-input" maxlength="40" autocomplete="nickname" required value="${esc(localStorage.getItem('cuego_singer') || '')}">
      <label class="venue-field" for="song">Song</label><input id="song" class="play-input" maxlength="100" required autocomplete="off">
      <label class="venue-field" for="artist">Artist (optional)</label><input id="artist" class="play-input" maxlength="80" autocomplete="off">
      <button class="venue-button" type="submit" ${busy ? 'disabled' : ''}>${busy ? 'Adding…' : 'Add me to the queue'}</button></form>` : '<p class="play-muted">You have two songs in the queue — that’s the limit for now.</p>'}
    <p class="play-muted small">${s.queue_length} ${s.queue_length === 1 ? 'song' : 'songs'} in the queue. The host may change the order.</p></div>`;
}
function bindKaraoke() {
  app.querySelector('#song-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.currentTarget, singer = f.querySelector('#singer').value;
    busy = true; notice = '';
    try {
      await rpc('request_karaoke_song', { p_session_id: st.session.id, p_guest_token: tokenFor(st.session.id), p_singer: singer, p_song: f.querySelector('#song').value, p_artist: f.querySelector('#artist').value });
      localStorage.setItem('cuego_singer', singer.trim());
      document.activeElement?.blur();
    } catch (err) { notice = err.message; }
    busy = false; lastKey = '';
    await poll();
  });
  app.querySelectorAll('[data-cancel]').forEach(b => b.addEventListener('click', async () => {
    busy = true;
    try { await rpc('cancel_karaoke_request', { p_request_id: b.dataset.cancel, p_guest_token: tokenFor(st.session.id) }); } catch (err) { notice = err.message; }
    busy = false; lastKey = '';
    await poll();
  }));
}

const ordinal = n => { if (!n) return '—'; const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

function updateClock() {
  const s = st?.state;
  const node = app.querySelector('[data-timer]');
  if (!s || !node) return;
  const now = clock.now();
  if (inLeadIn(s, now)) { node.textContent = 'Get ready…'; return; }
  if (lastKey.split('|')[9] === 'true') { lastKey = ''; render(); return; }
  const left = secondsLeft(s, now);
  node.textContent = left === null ? '' : left > 0 ? `${left}s` : "Time's up";
  node.classList.toggle('urgent', left !== null && left <= 5);
  if (left === 0) app.querySelectorAll('[data-choice]').forEach(b => { b.disabled = true; });
}

async function answer(choice) {
  if (busy || !st.state) return;
  busy = true; notice = '';
  app.querySelectorAll('[data-choice]').forEach(b => { b.disabled = true; });
  try {
    await rpc('submit_quiz_answer', { p_session_id: st.session.id, p_guest_token: tokenFor(st.session.id), p_question_index: st.state.question_index, p_choice: choice });
    st.state.me = { ...st.state.me, choice_index: choice };
    navigator.vibrate?.(30);
  } catch (err) { notice = err.message; }
  busy = false; lastKey = '';
  render();
  poll();
}
