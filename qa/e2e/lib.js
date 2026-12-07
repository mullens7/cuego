// Shared Playwright helpers for the local e2e checks.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = process.env.BASE || 'http://localhost:4173';
const SUPA = 'https://wbedvhpahwyreqndicvv.supabase.co';
const ADMIN = '00000000-0000-0000-0000-0000000000a1';
const OUT = __dirname + '/shots';
fs.mkdirSync(OUT, { recursive: true });
const problems = [];

// Every Supabase request is redirected to the local stand-in. `cutOff` simulates a dropped connection.
async function device(browser, viewport, { staff = false } = {}) {
  const c = await browser.newContext({ viewport, deviceScaleFactor: 1, hasTouch: viewport.width < 800 });
  await c.route(SUPA + '/**', async route => {
    if (c.cutOff) return route.abort('internetdisconnected');
    const req = route.request();
    const r = await fetch(req.url().replace(SUPA, BASE), { method: req.method(), headers: req.headers(), body: req.postData() || undefined });
    await route.fulfill({ status: r.status, headers: { 'content-type': 'application/json' }, body: await r.text() });
  });
  if (staff) await c.addInitScript(t => localStorage.setItem('cuego_session', JSON.stringify({ access_token: t })), ADMIN);
  const p = await c.newPage();
  p.on('pageerror', e => problems.push(`pageerror ${viewport.width}: ${e.message}`));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`console ${viewport.width}: ${m.text()}`); });
  return { c, p };
}

// Screenshot plus mobile rules from AGENTS.md: no sideways scroll, 44px targets, 16px inputs.
async function check(p, name) {
  await p.screenshot({ path: `${OUT}/${name}.png` });
  const r = await p.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const visible = e => { const b = e.getBoundingClientRect(); return b.width && b.height && e.offsetParent; };
    const small = [...document.querySelectorAll('button,a,input,select,textarea')].filter(e => visible(e) && e.type !== 'radio' && e.getBoundingClientRect().height < 44).map(e => (e.textContent || e.id || e.type).trim().slice(0, 30));
    const smallFont = [...document.querySelectorAll('input:not([type=radio]):not([type=checkbox]),select,textarea')].filter(e => visible(e) && parseFloat(getComputedStyle(e).fontSize) < 16).map(e => e.id || e.name);
    return { overflow: document.documentElement.scrollWidth > w, small, smallFont };
  });
  if (r.overflow) problems.push(`${name}: horizontal overflow`);
  if (r.small.length) problems.push(`${name}: touch targets under 44px ${JSON.stringify(r.small)}`);
  if (r.smallFont.length) problems.push(`${name}: inputs under 16px ${r.smallFont}`);
}

function finish(browser) {
  console.log(problems.length ? 'PROBLEMS:\n' + problems.join('\n') : 'ALL GOOD');
  return browser.close().then(() => process.exit(problems.length ? 1 : 0));
}
module.exports = { chromium, BASE, device, check, finish, problems };
