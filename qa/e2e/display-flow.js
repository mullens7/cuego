// Staff order display on a local replica: a guest order containing bar and kitchen items is
// moved through Accept → Start preparing → Mark ready at each station, then Delivered, on a
// phone and on a landscape tablet. The guest's status page must follow along.
const { chromium, BASE, device, check, finish, problems } = require('./lib');

async function rpc(fn, body) {
  const r = await fetch(`${BASE}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const t = await r.text();
  if (!r.ok) throw new Error(`${fn}: ${t}`);
  return t ? JSON.parse(t) : null;
}

(async () => {
  const browser = await chromium.launch();
  const guest = await device(browser, { width: 375, height: 740 });
  for (const viewport of [{ width: 375, height: 740 }, { width: 1180, height: 820 }]) {
    const w = viewport.width;
    // A guest orders a pint at the bar and a burger from the kitchen.
    await guest.p.goto(`${BASE}/order/thevictoryinn/table/12`);
    await guest.p.getByText('Delivering to').waitFor();
    await guest.p.locator('[data-cue-action="add"]').first().click();
    await guest.p.getByText('Pint', { exact: true }).click();
    await guest.p.locator('[data-cue-action="save-product"]').click();
    await guest.p.getByRole('button', { name: 'Add The Victory' }).click();
    await guest.p.locator('[data-cue-action="save-product"]').click();
    await guest.p.locator('.floating-basket').click();
    await guest.p.locator('[data-cue-action="demo-checkout"]').click();
    await guest.p.getByText('Received', { exact: true }).waitFor();
    const orderNo = (await guest.p.textContent('body')).match(/Order #([0-9A-F]{8})/)[1];

    const staff = await device(browser, viewport, { staff: true });
    const p = staff.p;
    await p.goto(`${BASE}/display/thevictoryinn`);
    const mine = () => p.locator('.display-card', { hasText: `#${orderNo}` });
    await mine().waitFor();
    await check(p, `display-bar-new-${w}`);
    for (const station of ['Bar', 'Kitchen']) {
      await p.locator('[data-station]', { hasText: station }).click();
      const card = mine();
      for (const step of ['Accept', 'Start preparing', 'Mark ready']) {
        await card.getByRole('button', { name: step }).click();
        await card.getByRole('button', { name: step }).waitFor({ state: 'detached' });
      }
      if (station === 'Bar') await check(p, `display-bar-ready-${w}`);
    }
    // Both stations ready: the order itself is ready and can be delivered.
    await mine().getByRole('button', { name: 'Delivered' }).waitFor({ timeout: 8000 });
    await guest.p.getByText('Your order is ready!').waitFor({ timeout: 8000 });
    await check(guest.p, `display-guest-ready-${w}`);
    await check(p, `display-deliver-${w}`);
    await mine().getByRole('button', { name: 'Delivered' }).click();
    await mine().waitFor({ state: 'detached' });
    await check(p, `display-empty-${w}`);
    await guest.p.waitForTimeout(3500);
    await guest.p.getByText('Enjoy!').waitFor({ timeout: 8000 });
    await check(guest.p, `display-guest-status-${w}`);
    await staff.c.close();
  }
  await finish(browser);
})().catch(e => { console.error('FAILED', e.message, '\n', problems.join('\n')); process.exit(1); });
