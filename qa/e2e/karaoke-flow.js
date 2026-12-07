// Karaoke sign-up queue on a local replica: host phone, two guest phones, one paired venue screen.
const { chromium, BASE, device, check, finish, problems } = require('./lib');

(async () => {
  const browser = await chromium.launch();
  const host = await device(browser, { width: 375, height: 740 }, { staff: true });
  const g1 = await device(browser, { width: 320, height: 640 });
  const g2 = await device(browser, { width: 430, height: 900 });
  const tv = await device(browser, { width: 1280, height: 720 });

  // The screen paired in the quiz flow was a fresh browser; pair this one too.
  await tv.p.goto(`${BASE}/screen`);
  const code = (await tv.p.locator('.screen-pair-code').textContent()).replace(/\s/g, '');
  await host.p.goto(`${BASE}/host/thevictoryinn/hamble?tab=screens`);
  await host.p.fill('#pair-code', code); await host.p.fill('#pair-name', 'Stage TV'); await host.p.selectOption('#pair-role', 'main');
  await host.p.getByRole('button', { name: 'Pair screen' }).click();
  await host.p.getByText('Screen paired').waitFor();

  await host.p.getByRole('button', { name: 'Live' }).click();
  await host.p.getByRole('button', { name: 'Open karaoke sign-up' }).click();
  await host.p.getByText('Waiting for sign-ups').waitFor();
  await tv.p.getByText('The mic is free').waitFor();
  await tv.p.locator('.screen-qr svg').waitFor();
  await check(tv.p, 'karaoke-screen-empty');

  // Guests sign up from the venue page.
  for (const [g, singer, song, artist] of [[g1, 'Alex', 'Wonderwall', 'Oasis'], [g2, 'Sam & Jo', 'Dancing Queen', 'ABBA']]) {
    await g.p.goto(`${BASE}/play/thevictoryinn`);
    await g.p.locator('#singer').waitFor();
    await g.p.fill('#singer', singer); await g.p.fill('#song', song); await g.p.fill('#artist', artist);
    await g.p.getByRole('button', { name: 'Add me to the queue' }).click();
    await g.p.getByText('Your songs').waitFor();
  }
  await check(g1.p, 'karaoke-guest-queued-320');
  await g2.p.getByText('1 ahead').waitFor();
  await g2.p.fill('#song', 'Valerie'); await g2.p.fill('#artist', '');
  await g2.p.getByRole('button', { name: 'Add me to the queue' }).click();
  await g2.p.getByText('two songs in the queue').waitFor();
  await check(g2.p, 'karaoke-guest-limit-430');

  // Host reorders: Sam & Jo's first song moves to the top.
  await host.p.getByText('Next singer: Alex').waitFor({ timeout: 5000 });
  await host.p.getByRole('button', { name: 'Move Sam & Jo up' }).first().click();
  await host.p.getByText('Next singer: Sam & Jo').waitFor();
  await check(host.p, 'karaoke-host-queue-375');
  await host.p.getByRole('button', { name: 'Next singer: Sam & Jo' }).click();
  await tv.p.getByText('Dancing Queen').waitFor();
  await g2.p.getByText('You’re on!').waitFor();
  await g1.p.getByText('Up next').waitFor();
  await check(tv.p, 'karaoke-screen-singing'); await check(g2.p, 'karaoke-guest-singing-430');

  // Guest cancels their second song; host moves on.
  await g2.p.getByRole('button', { name: 'Cancel' }).click();
  await g2.p.getByText('Add another song').waitFor();
  await host.p.getByRole('button', { name: 'Next singer: Alex' }).click();
  await tv.p.getByText('Wonderwall').waitFor();
  await host.p.getByRole('button', { name: 'Finished' }).click();
  await tv.p.getByText('The mic is free').waitFor();
  await host.p.waitForTimeout(1500); await check(host.p, 'karaoke-host-empty-375');

  await host.p.getByRole('button', { name: 'Close karaoke' }).click();
  await host.p.getByRole('button', { name: 'Tap again to close karaoke' }).click();
  await host.p.getByText('Open karaoke sign-up').waitFor();
  await g1.p.getByText('Karaoke has finished').waitFor({ timeout: 8000 });

  // Landscape phone sanity.
  await g1.p.setViewportSize({ width: 640, height: 320 }); await check(g1.p, 'karaoke-guest-landscape');
  await finish(browser);
})().catch(e => { console.error('FAILED', e.message, '\n', problems.join('\n')); process.exit(1); });
