// Staff quiz host: /host/{organisation}[/{location}]. Phone-first controls for running a quiz,
// writing questions and pairing venue screens. Every action is authorised by database RPCs.
import { rpc, timedRpc, createClock, esc, applyVenueTheme, LETTERS, secondsLeft, inLeadIn, hasStaffSession } from './events-api.js';

const app = document.getElementById('app');
const clock = createClock();
let h = null;
let timer = null;
let tick = null;

export function stopHost() { clearTimeout(timer); clearInterval(tick); timer = null; tick = null; }

export async function initHost() {
  stopHost();
  const parts = location.pathname.split('/').filter(Boolean);
  h = { org: parts[1] || '', loc: parts[2] || null, tab: new URLSearchParams(location.search).get('tab') || 'live', data: null, editor: null, busy: false, notice: null, confirmEnd: false };
  document.title = 'Host | Cuego';
  if (!hasStaffSession()) { signInView(); return; }
  if (!h.org) { messageView('Choose a venue', 'Open hosting from your venue dashboard.'); return; }
  await refresh();
  tick = setInterval(updateClock, 250);
}

function signInView() {
  app.innerHTML = `<main class="host-app"><section class="host-card host-center"><img class="host-logo" src="/assets/cuego-logo.webp" alt="Cuego" width="1000" height="333">
    <h1>Sign in to host</h1><p class="host-muted">Use your venue account. After signing in, open your venue and choose <strong>Host a quiz</strong>.</p>
    <a class="host-primary" href="/manage">Sign in</a></section></main>`;
}
function messageView(title, text) {
  app.innerHTML = `<main class="host-app"><section class="host-card host-center"><h1>${esc(title)}</h1><p class="host-muted">${esc(text)}</p><a class="host-secondary" href="/manage">Venue dashboard</a></section></main>`;
}

async function refresh() {
  clearTimeout(timer);
  try {
    h.data = await timedRpc(clock, 'host_overview', { p_organisation_slug: h.org, p_location_slug: h.loc }, { staff: true });
    h.offline = false;
  } catch (err) {
    if (err.status === 401 || err.status === 403 || err.code === '42501') { h.data ? messageView('Access ended', err.message) : messageView('No access', err.message); return; }
    h.offline = true;
  }
  render();
  // Poll quickly only while an event is running and the host is watching it.
  const live = h.data?.session && h.tab === 'live';
  const screens = h.tab === 'screens';
  if (live || screens) timer = setTimeout(() => refresh(), document.hidden ? 6000 : live ? 1500 : 4000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && h?.data && timer) refresh(); });

function setTab(tab) {
  h.tab = tab; h.editor = null; h.notice = null;
  history.replaceState({}, '', `${location.pathname}?tab=${tab}`);
  refresh();
}

function render() {
  // Keep typing and editing intact: never redraw over an open editor or focused field.
  if (h.editor && app.querySelector('#quiz-editor')) return;
  if (app.contains(document.activeElement) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && app.querySelector('.host-app')) return;
  const d = h.data;
  if (!d) { messageView('Connecting…', 'Loading your venue.'); return; }
  const tabs = [['live', 'Live'], ['quizzes', 'Quizzes'], ['screens', `Screens (${d.players.length})`]];
  let body = h.tab === 'quizzes' ? (h.editor ? editorView() : quizzesView()) : h.tab === 'screens' ? screensView() : liveView();
  app.innerHTML = `<main class="host-app venue-app"><header class="host-top"><div class="venue-brand">${d.location.logo_url ? `<img src="${esc(d.location.logo_url)}" alt="">` : ''}<strong>${esc(d.location.name)}</strong></div>
    <a class="host-back" href="/manage">Dashboard</a></header>
    <nav class="host-tabs" aria-label="Host sections">${tabs.map(([k, label]) => `<button data-tab-host="${k}" class="${h.tab === k ? 'selected' : ''}" aria-current="${h.tab === k ? 'page' : 'false'}">${esc(label)}</button>`).join('')}</nav>
    ${h.offline ? '<p class="host-notice error" role="status">Reconnecting…</p>' : ''}
    ${h.notice ? `<p class="host-notice ${h.notice.error ? 'error' : ''}" role="${h.notice.error ? 'alert' : 'status'}">${esc(h.notice.text)}</p>` : ''}
    <section class="host-body">${body}</section></main>`;
  applyVenueTheme(app.querySelector('.venue-app'), d.location);
  bind();
  updateClock();
}

// ---- Live control -------------------------------------------------------------------------
function liveView() {
  const d = h.data, s = d.session;
  if (!s) {
    const ready = d.quizzes.filter(q => q.question_count > 0);
    return `<section class="host-card"><h1>Start a quiz</h1>${ready.length ? `<form id="start-form" class="host-form">
      <label for="start-quiz">Quiz</label><select id="start-quiz" required>${ready.map(q => `<option value="${q.id}">${esc(q.title)} (${q.question_count} questions)</option>`).join('')}</select>
      <p class="host-muted">Guests join at <strong>${esc(location.host)}/play/${esc(d.location.organisation_slug)}</strong> or with the code on the screens.</p>
      <div class="host-action-bar"><button class="host-primary" type="submit" ${h.busy ? 'disabled' : ''}>Open quiz lobby</button></div></form>`
      : `<p class="host-muted">Write a quiz first, then start it here.</p><button class="host-primary" data-tab-host="quizzes">Write a quiz</button>`}</section>
      <section class="host-card"><h2>Karaoke sign-up</h2><p class="host-muted">Guests add their name and song on their phones; you run the queue here and the screens show who is up next. Use your venue's own karaoke system and licences for music and lyrics.</p>
      <button class="host-secondary" data-start-karaoke ${h.busy ? 'disabled' : ''}>Open karaoke sign-up</button></section>
      ${d.players.length ? '' : '<section class="host-card"><h2>No screens paired</h2><p class="host-muted">Guests can still play on phones. Pair a TV to show questions in the venue.</p><button class="host-secondary" data-tab-host="screens">Pair a screen</button></section>'}`;
  }
  if (s.mode === 'karaoke') return karaokeView(s, d);
  const action = nextAction(s);
  const q = s.question;
  const online = d.players.filter(p => p.online).length;
  return `<section class="host-card host-live"><div class="host-row"><span class="host-pill">${esc(phaseLabel(s))}</span><span class="host-code">Code <strong>${esc(s.join_code)}</strong></span></div>
    <h1>${esc(s.title)}</h1>
    ${q ? `<p class="host-muted">Question ${s.question_index + 1} of ${s.question_count} · <span data-host-timer></span></p><p class="host-prompt">${esc(q.prompt)}</p>
      <ol class="host-choices">${q.choices.map((c, i) => `<li class="choice-${i} ${i === s.correct_index ? 'correct' : ''}"><span class="play-letter">${LETTERS[i]}</span>${esc(c)}${i === s.correct_index ? ' <em>(answer)</em>' : ''}${s.choice_counts ? ` <strong>${s.choice_counts[i]}</strong>` : ''}</li>`).join('')}</ol>` : ''}
    <dl class="host-stats"><div><dt>Teams</dt><dd>${s.participant_count}</dd></div>${q ? `<div><dt>Answered</dt><dd>${s.answered_count || 0}</dd></div>` : ''}<div><dt>Screens online</dt><dd>${online}/${d.players.length}</dd></div></dl>${s.phase === 'question' && s.participant_count > 0 && (s.answered_count || 0) >= s.participant_count ? '<p class="host-all-in" role="status">Every team has answered. You can reveal the answer now.</p>' : ''}</section>
    <section class="host-card"><h2>Teams</h2>${s.participants.length ? `<ul class="host-list">${s.participants.map(p => `<li><span><span class="screen-dot ${p.online ? 'on' : 'off'}"></span>${esc(p.team)}</span><span>${p.score} pts</span><button class="host-link danger" data-remove-team="${p.id}" aria-label="Remove ${esc(p.team)}">Remove</button></li>`).join('')}</ul>` : '<p class="host-muted">Waiting for teams to join…</p>'}</section>
    ${s.phase === 'final' ? '' : `<section class="host-card"><button class="host-secondary danger" data-host-end>${h.confirmEnd ? 'Tap again to end the event' : 'End event'}</button></section>`}
    <div class="host-action-bar sticky">${action ? `<button class="host-primary" data-host-action="${action[0]}" ${h.busy ? 'disabled' : ''}>${esc(action[1])}</button>` : ''}</div>`;
}
function karaokeView(s, d) {
  const singing = s.queue.find(r => r.status === 'singing');
  const queued = s.queue.filter(r => r.status === 'queued');
  const online = d.players.filter(p => p.online).length;
  return `<section class="host-card host-live"><div class="host-row"><span class="host-pill">Karaoke</span><span class="host-code">Code <strong>${esc(s.join_code)}</strong></span></div>
    <h1>${esc(s.title)}</h1>
    <div class="host-now">${singing ? `<p class="host-muted small">Now singing</p><p class="host-prompt">${esc(singing.singer)} · ${esc(singing.song)}${singing.artist ? ` <small>(${esc(singing.artist)})</small>` : ''}</p>
      <div class="host-row wrap"><button class="host-secondary small" data-k="done" data-id="${singing.id}">Finished</button><button class="host-link danger" data-k="skip" data-id="${singing.id}">Skip</button></div>` : '<p class="host-muted">Nobody is singing. Tap the button below to call up the next singer.</p>'}</div>
    <dl class="host-stats"><div><dt>In queue</dt><dd>${queued.length}</dd></div><div><dt>Sung</dt><dd>${s.sung_count || 0}</dd></div><div><dt>Screens online</dt><dd>${online}/${d.players.length}</dd></div></dl></section>
    <section class="host-card"><h2>Queue</h2>${queued.length ? `<ol class="host-queue">${queued.map((r, i) => `<li><div class="host-queue-text"><strong>${esc(r.singer)}</strong><span>${esc(r.song)}${r.artist ? ` · ${esc(r.artist)}` : ''}</span></div>
      <div class="host-queue-actions"><button class="host-secondary small" data-k="up" data-id="${r.id}" ${i === 0 ? 'disabled' : ''} aria-label="Move ${esc(r.singer)} up">↑</button><button class="host-secondary small" data-k="down" data-id="${r.id}" ${i === queued.length - 1 ? 'disabled' : ''} aria-label="Move ${esc(r.singer)} down">↓</button><button class="host-secondary small" data-k="start" data-id="${r.id}">Sing now</button><button class="host-link danger" data-k="skip" data-id="${r.id}" aria-label="Remove ${esc(r.singer)}">Remove</button></div></li>`).join('')}</ol>` : '<p class="host-muted">No songs yet. Guests sign up by scanning the screen or entering the code.</p>'}</section>
    <section class="host-card"><button class="host-secondary danger" data-host-end>${h.confirmEnd ? 'Tap again to close karaoke' : 'Close karaoke'}</button></section>
    <div class="host-action-bar sticky"><button class="host-primary" data-k="next" ${h.busy || (!queued.length && !singing) ? 'disabled' : ''}>${queued.length ? `Next singer: ${esc(queued[0].singer)}` : singing ? 'Finish current song' : 'Waiting for sign-ups'}</button></div>`;
}
async function karaokeAction(action, id) {
  h.busy = true; render();
  try { await rpc('karaoke_control', { p_session_id: h.data.session.id, p_action: action, p_request_id: id || null }, { staff: true }); h.notice = null; }
  catch (err) { h.notice = { text: err.message, error: true }; }
  h.busy = false;
  await refresh();
}
function nextAction(s) {
  if (s.status === 'ended') return null;
  if (s.phase === 'lobby') return ['start', 'Start first question'];
  if (s.phase === 'question') return ['reveal', 'Reveal answer'];
  if (s.phase === 'reveal') return ['leaderboard', 'Show leaderboard'];
  if (s.phase === 'leaderboard') return ['next', s.question_index + 1 >= s.question_count ? 'Show final results' : 'Next question'];
  if (s.phase === 'final') return ['end', 'Close the event'];
  return null;
}
const phaseLabel = s => ({ lobby: 'Lobby', question: 'Question open', reveal: 'Answer shown', leaderboard: 'Leaderboard', final: 'Final results' }[s.phase] || s.phase);

async function hostAction(action) {
  const s = h.data.session;
  h.busy = true; h.confirmEnd = false; render();
  try {
    await rpc('host_control', { p_session_id: s.id, p_action: action, p_expected_version: s.state_version }, { staff: true });
    h.notice = null;
  } catch (err) { h.notice = { text: err.message, error: err.code !== '40001' }; }
  h.busy = false;
  await refresh();
}

function updateClock() {
  const node = app.querySelector('[data-host-timer]');
  const s = h?.data?.session;
  if (!node || !s) return;
  const now = clock.now();
  if (inLeadIn(s, now)) { node.textContent = 'starting…'; return; }
  const left = secondsLeft(s, now);
  node.textContent = left === null ? '' : left > 0 ? `${left}s left` : "time's up — reveal when ready";
}

// ---- Quiz library and editor --------------------------------------------------------------
function quizzesView() {
  const d = h.data, canEdit = ['owner', 'admin', 'manager'].includes(d.role);
  return `<section class="host-card"><div class="host-row"><h1>Quizzes</h1>${canEdit ? '<button class="host-secondary small" data-new-quiz>New quiz</button>' : ''}</div>
    ${d.quizzes.length ? `<ul class="host-list">${d.quizzes.map(q => `<li><span><strong>${esc(q.title)}</strong><br><small>${q.question_count} questions</small></span>${canEdit ? `<button class="host-link" data-edit-quiz="${q.id}">Edit</button>` : ''}</li>`).join('')}</ul>` : '<p class="host-muted">No quizzes yet.</p>'}
    ${canEdit ? `<div class="host-sample"><p class="host-muted">Short on time? Load a ready-made 10-question general knowledge round, check it, then save it.</p><button class="host-secondary" data-sample-quiz>Start from a sample quiz</button></div>` : '<p class="host-muted">Ask a manager to write or change quizzes.</p>'}</section>`;
}
// Original sample round so a venue can run its first quiz in minutes. Loaded into the editor, never saved automatically.
const SAMPLE_QUIZ = { title: 'Sample general knowledge round', questions: [
  ['Which planet is known as the Red Planet?', ['Venus', 'Mars', 'Jupiter', 'Mercury'], 1],
  ['How many players does each team have on the pitch in a football match?', ['9', '10', '11', '12'], 2],
  ['What is the capital city of Australia?', ['Canberra', 'Sydney', 'Melbourne', 'Perth'], 0],
  ['Which gas do plants take in from the air to make food?', ['Oxygen', 'Nitrogen', 'Helium', 'Carbon dioxide'], 3],
  ['How many sides does a hexagon have?', ['Five', 'Six', 'Seven', 'Eight'], 1],
  ['In which country is the city of Kyoto?', ['China', 'South Korea', 'Japan', 'Thailand'], 2],
  ['What is the largest ocean on Earth?', ['Pacific', 'Atlantic', 'Indian', 'Arctic'], 0],
  ['Which element has the chemical symbol Fe?', ['Fluorine', 'Lead', 'Tin', 'Iron'], 3],
  ['How many minutes are there in a full day?', ['1,240', '1,440', '1,640', '1,840'], 1],
  ['What colour do you get by mixing blue and yellow paint?', ['Purple', 'Orange', 'Green', 'Brown'], 2]
].map(([prompt, choices, correct_index]) => ({ prompt, choices, correct_index, time_limit_seconds: 20, points: 100 })) };
const blankQuestion = () => ({ prompt: '', choices: ['', '', '', ''], correct_index: 0, time_limit_seconds: 20, points: 100 });
function editorView() {
  const e = h.editor;
  return `<form id="quiz-editor" class="host-card host-form" novalidate><h1>${e.id ? 'Edit quiz' : 'New quiz'}</h1>
    <label for="quiz-title">Quiz title</label><input id="quiz-title" maxlength="80" required value="${esc(e.title)}" placeholder="Friday night quiz">
    ${e.questions.map((q, n) => `<fieldset class="host-question" data-q="${n}"><legend>Question ${n + 1}</legend>
      <label for="q${n}-prompt">Question</label><textarea id="q${n}-prompt" data-field="prompt" maxlength="300" rows="2" required>${esc(q.prompt)}</textarea>
      <p class="host-muted small">Answers: fill 2 to 4 and choose the correct one.</p>
      ${[0, 1, 2, 3].map(i => `<div class="host-answer"><input type="radio" name="q${n}-correct" id="q${n}-c${i}" value="${i}" ${q.correct_index === i ? 'checked' : ''} aria-label="Answer ${LETTERS[i]} is correct">
        <label class="play-letter" for="q${n}-c${i}">${LETTERS[i]}</label><input data-choice-input="${i}" maxlength="120" value="${esc(q.choices[i] || '')}" aria-label="Answer ${LETTERS[i]}" placeholder="Answer ${LETTERS[i]}${i > 1 ? ' (optional)' : ''}"></div>`).join('')}
      <div class="host-grid2"><div><label for="q${n}-time">Time</label><select id="q${n}-time" data-field="time_limit_seconds">${[10, 15, 20, 30, 45, 60].map(t => `<option value="${t}" ${q.time_limit_seconds === t ? 'selected' : ''}>${t} seconds</option>`).join('')}</select></div>
      <div><label for="q${n}-points">Points</label><select id="q${n}-points" data-field="points">${[50, 100, 200, 300, 500].map(t => `<option value="${t}" ${q.points === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      ${e.questions.length > 1 ? `<button type="button" class="host-link danger" data-remove-q="${n}">Remove question</button>` : ''}</fieldset>`).join('')}
    <button type="button" class="host-secondary" data-add-q ${e.questions.length >= 50 ? 'disabled' : ''}>Add question</button>
    ${e.id ? '<button type="button" class="host-link danger" data-delete-quiz>Delete quiz</button>' : ''}
    <div class="host-action-bar sticky"><button type="button" class="host-secondary" data-cancel-edit>Cancel</button><button class="host-primary" type="submit" ${h.busy ? 'disabled' : ''}>Save quiz</button></div></form>`;
}
function readEditor() {
  const form = app.querySelector('#quiz-editor');
  if (!form) return;
  h.editor.title = form.querySelector('#quiz-title').value;
  form.querySelectorAll('[data-q]').forEach(fs => {
    const q = h.editor.questions[Number(fs.dataset.q)];
    q.prompt = fs.querySelector('[data-field="prompt"]').value;
    q.choices = [...fs.querySelectorAll('[data-choice-input]')].map(i => i.value);
    q.correct_index = Number(fs.querySelector('input[type="radio"]:checked')?.value ?? 0);
    q.time_limit_seconds = Number(fs.querySelector('[data-field="time_limit_seconds"]').value);
    q.points = Number(fs.querySelector('[data-field="points"]').value);
  });
}
function redrawEditor() { const y = window.scrollY; app.querySelector('#quiz-editor')?.remove(); render(); window.scrollTo(0, y); }
async function saveQuiz() {
  readEditor();
  // Drop blank trailing answers but keep the chosen answer pointing at the same text.
  const questions = h.editor.questions.map((q, n) => {
    const kept = q.choices.map((c, i) => ({ c: c.trim(), i })).filter(x => x.c);
    const correct = kept.findIndex(x => x.i === q.correct_index);
    if (correct < 0) throw new Error(`Question ${n + 1}: the correct answer is empty`);
    return { prompt: q.prompt, choices: kept.map(x => x.c), correct_index: correct, time_limit_seconds: q.time_limit_seconds, points: q.points };
  });
  await rpc('save_quiz', { p_organisation_slug: h.data.location.organisation_slug, p_quiz_id: h.editor.id, p_title: h.editor.title, p_questions: questions }, { staff: true });
}

// ---- Screens ------------------------------------------------------------------------------
function screensView() {
  const d = h.data, canEdit = ['owner', 'admin', 'manager'].includes(d.role);
  return `${canEdit ? `<section class="host-card"><h1>Pair a screen</h1><p class="host-muted">On the TV browser or player, open <strong>${esc(location.host)}/screen</strong>. Enter the 6-digit code it shows.</p>
    <form id="pair-form" class="host-form"><label for="pair-code">Code on the screen</label><input id="pair-code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required placeholder="123 456">
    <label for="pair-name">Screen name</label><input id="pair-name" maxlength="40" required placeholder="Main bar TV">
    <label for="pair-role">Role</label><select id="pair-role"><option value="silent">Silent screen (visuals only)</option><option value="main" ${d.players.some(p => p.role === 'main') ? '' : 'selected'}>Main screen (plays sound)</option></select>
    <button class="host-primary" type="submit" ${h.busy ? 'disabled' : ''}>Pair screen</button></form></section>` : ''}
    <section class="host-card"><h2>Paired screens</h2>${d.players.length ? `<ul class="host-screens">${d.players.map(p => `<li>
      <div class="host-row"><span><span class="screen-dot ${p.online ? 'on' : 'off'}"></span><strong>${esc(p.name)}</strong></span><span class="host-pill">${p.role === 'main' ? 'Main · sound' : 'Silent'}</span></div>
      <p class="host-muted small">${p.online ? 'Online' : p.last_seen_at ? `Last seen ${new Date(p.last_seen_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'Not connected yet'}${p.clock_offset_ms !== null && p.clock_offset_ms !== undefined ? ` · clock ${p.clock_offset_ms > 0 ? '+' : ''}${p.clock_offset_ms} ms` : ''}</p>
      ${canEdit ? `<div class="host-row wrap">${p.role === 'main' ? '' : `<button class="host-secondary small" data-make-main="${p.id}">Make main screen</button>`}
      <span class="host-stepper" role="group" aria-label="Timing for ${esc(p.name)}"><button class="host-secondary small" data-calibrate="${p.id}" data-delta="-100" aria-label="Earlier">−</button><span>${p.calibration_ms} ms</span><button class="host-secondary small" data-calibrate="${p.id}" data-delta="100" aria-label="Later">+</button></span>
      <button class="host-link danger" data-unpair="${p.id}">Unpair</button></div>` : ''}</li>`).join('')}</ul>
      <p class="host-muted small">One main screen plays sound. Use timing to nudge a screen that runs early (−) or late (+).</p>` : '<p class="host-muted">No screens yet.</p>'}</section>`;
}

// ---- Events -------------------------------------------------------------------------------
async function run(fn, success) {
  h.busy = true; h.notice = null;
  try { await fn(); if (success) h.notice = { text: success }; }
  catch (err) { h.notice = { text: err.message, error: true }; }
  h.busy = false;
}

function bind() {
  app.querySelectorAll('[data-tab-host]').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tabHost)));
  app.querySelector('[data-host-action]')?.addEventListener('click', e => hostAction(e.currentTarget.dataset.hostAction));
  app.querySelector('[data-host-end]')?.addEventListener('click', () => {
    if (!h.confirmEnd) { h.confirmEnd = true; render(); setTimeout(() => { if (h.confirmEnd) { h.confirmEnd = false; render(); } }, 5000); return; }
    hostAction('end');
  });
  app.querySelectorAll('[data-remove-team]').forEach(b => b.addEventListener('click', async () => { await run(() => rpc('remove_participant', { p_participant_id: b.dataset.removeTeam }, { staff: true }), 'Team removed'); refresh(); }));
  app.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => karaokeAction(b.dataset.k, b.dataset.id)));
  app.querySelector('[data-start-karaoke]')?.addEventListener('click', async () => {
    await run(() => rpc('start_event_session', { p_location_id: h.data.location.id, p_mode: 'karaoke', p_quiz_id: null }, { staff: true }));
    refresh();
  });
  app.querySelector('#start-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    await run(() => rpc('start_event_session', { p_location_id: h.data.location.id, p_mode: 'quiz', p_quiz_id: app.querySelector('#start-quiz').value }, { staff: true }));
    refresh();
  });
  app.querySelector('[data-sample-quiz]')?.addEventListener('click', () => { h.editor = { id: null, title: SAMPLE_QUIZ.title, questions: SAMPLE_QUIZ.questions.map(q => ({ ...q, choices: [...q.choices] })) }; render(); app.querySelector('#quiz-title')?.focus(); });
  app.querySelector('[data-new-quiz]')?.addEventListener('click', () => { h.editor = { id: null, title: '', questions: [blankQuestion()] }; render(); app.querySelector('#quiz-title')?.focus(); });
  app.querySelectorAll('[data-edit-quiz]').forEach(b => b.addEventListener('click', async () => {
    await run(async () => {
      const q = await rpc('get_quiz', { p_quiz_id: b.dataset.editQuiz }, { staff: true });
      h.editor = { id: q.id, title: q.title, questions: q.questions.map(x => ({ ...x, choices: [0, 1, 2, 3].map(i => x.choices[i] || '') })) };
    });
    render();
  }));
  const editor = app.querySelector('#quiz-editor');
  if (editor) {
    editor.addEventListener('submit', async e => {
      e.preventDefault();
      await run(saveQuiz, 'Quiz saved');
      if (!h.notice?.error) h.editor = null;
      app.querySelector('#quiz-editor')?.remove();
      await refresh();
      if (h.notice?.error) render();
    });
    app.querySelector('[data-add-q]')?.addEventListener('click', () => { readEditor(); h.editor.questions.push(blankQuestion()); redrawEditor(); app.querySelector(`#q${h.editor.questions.length - 1}-prompt`)?.focus(); });
    app.querySelectorAll('[data-remove-q]').forEach(b => b.addEventListener('click', () => { readEditor(); h.editor.questions.splice(Number(b.dataset.removeQ), 1); redrawEditor(); }));
    app.querySelector('[data-cancel-edit]')?.addEventListener('click', () => { h.editor = null; editor.remove(); render(); });
    app.querySelector('[data-delete-quiz]')?.addEventListener('click', async () => {
      if (!confirm('Delete this quiz?')) return;
      await run(() => rpc('delete_quiz', { p_quiz_id: h.editor.id }, { staff: true }), 'Quiz deleted');
      if (!h.notice?.error) { h.editor = null; editor.remove(); }
      await refresh(); render();
    });
  }
  app.querySelector('#pair-form')?.addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.currentTarget;
    await run(() => rpc('approve_screen_pairing', { p_location_id: h.data.location.id, p_code: f.querySelector('#pair-code').value.replace(/\s/g, ''), p_name: f.querySelector('#pair-name').value, p_role: f.querySelector('#pair-role').value }, { staff: true }), 'Screen paired');
    document.activeElement?.blur();
    refresh();
  });
  const player = id => h.data.players.find(p => p.id === id);
  const updateScreen = (p, changes, msg) => run(() => rpc('update_screen', { p_player_id: p.id, p_name: p.name, p_role: changes.role ?? p.role, p_calibration_ms: changes.calibration_ms ?? p.calibration_ms }, { staff: true }), msg).then(() => refresh());
  app.querySelectorAll('[data-make-main]').forEach(b => b.addEventListener('click', () => updateScreen(player(b.dataset.makeMain), { role: 'main' }, 'Main screen changed')));
  app.querySelectorAll('[data-calibrate]').forEach(b => b.addEventListener('click', () => { const p = player(b.dataset.calibrate); updateScreen(p, { calibration_ms: Math.max(-2000, Math.min(2000, p.calibration_ms + Number(b.dataset.delta))) }); }));
  app.querySelectorAll('[data-unpair]').forEach(b => b.addEventListener('click', async () => { if (!confirm('Unpair this screen?')) return; await run(() => rpc('revoke_screen', { p_player_id: b.dataset.unpair }, { staff: true }), 'Screen unpaired'); refresh(); }));
}
