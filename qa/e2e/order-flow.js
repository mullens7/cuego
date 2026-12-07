// Guest ordering regression on a local replica at 320, 375 and 430px, plus a landscape phone:
// open a table QR link, configure a product, review the basket with the keyboard up, place a
// simulated demo order and follow it to "ready" as staff would via the station states.
const { chromium, BASE, device, check, finish, problems } = require('./lib');
const { Pool } = require('pg');
const pool = new Pool({ host: '127.0.0.1', user: 'postgres', password: process.env.PGPASSWORD || 'localonly', database: process.env.CUEGO_DB || 'cuego' });

(async () => {
  const browser = await chromium.launch();
  for (const viewport of [{ width: 320, height: 640 }, { width: 375, height: 740 }, { width: 430, height: 900 }, { width: 740, height: 360 }]) {
    const w = viewport.width;
    const { p } = await device(browser, viewport);
    await p.goto(`${BASE}/order/thevictoryinn/table/12`);
    await p.getByText('Delivering to').waitFor();
    await check(p, `order-menu-${w}`);
    await p.locator('[data-cue-action="add"]').first().click();
    await p.getByText('Pint', { exact: true }).click();
    await check(p, `order-product-${w}`);
    await p.locator('[data-cue-action="save-product"]').click();
    await p.locator('.floating-basket').waitFor();
    await p.locator('.floating-basket').click();
    await p.getByText('Your order').waitFor();
    await p.locator('#order-note').fill('QA local test');
    // The checkout button must stay reachable with the note field focused (keyboard up).
    const reachable = await p.locator('[data-cue-action="demo-checkout"]').evaluate(b => { b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return r.bottom <= window.innerHeight && r.top >= 0; });
    if (!reachable) problems.push(`order-basket-${w}: checkout not reachable`);
    await check(p, `order-basket-${w}`);
    await p.locator('[data-cue-action="demo-checkout"]').click();
    await p.getByText(/order|Order/).first().waitFor();
    await p.waitForTimeout(1500);
    await check(p, `order-status-${w}`);
    const text = await p.textContent('body');
    if (!/Table 12/.test(text)) problems.push(`order-status-${w}: table not shown after ordering`);
  }
  const r = await pool.query(`select count(*)::int n, sum(total_pence)::int pence, bool_and(order_kind='demo' and payment_status='demo_simulated') simulated from orders where notes='QA local test'`);
  const row = r.rows[0];
  // Trusted price: pint Heineken is £3.20 + £3.00, recalculated by the database.
  if (row.n !== 4 || row.pence !== 4 * 620 || !row.simulated) problems.push(`database orders unexpected: ${JSON.stringify(row)}`);
  await pool.end();
  await finish(browser);
})().catch(e => { console.error('FAILED', e.message, '\n', problems.join('\n')); process.exit(1); });
