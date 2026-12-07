// Full quiz flow on a local replica: host phone, two guest phones, two venue screens.
const { chromium, BASE, device, check, finish, problems } = require('./lib');
const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch();
  const host = await device(browser, { width: 375, height: 740 }, { staff: true });
  const g1 = await device(browser, { width: 320, height: 640 });
  const g2 = await device(browser, { width: 430, height: 900 });
  const tv1 = await device(browser, { width: 1280, height: 720 });
  const tv2 = await device(browser, { width: 1280, height: 720 });

  // Author a quiz on the phone.
  await host.p.goto(`${BASE}/host/thevictoryinn/hamble?tab=quizzes`);
  await host.p.getByRole('button', { name: 'New quiz' }).click();
  await host.p.fill('#quiz-title', 'Friday Night Quiz');
  await host.p.fill('#q0-prompt', 'Which river runs past Hamble?');
  const fillAnswers = async (n, answers, correct) => {
    const fs = host.p.locator(`[data-q="${n}"]`);
    for (let i = 0; i < answers.length; i++) await fs.locator(`[data-choice-input="${i}"]`).fill(answers[i]);
    await host.p.check(`#q${n}-c${correct}`);
  };
  await fillAnswers(0, ['River Hamble', 'Thames', 'Severn', 'Avon'], 0);
  await host.p.getByRole('button', { name: 'Add question' }).click();
  await host.p.fill('#q1-prompt', 'How many sides does a hexagon have?');
  await fillAnswers(1, ['Five', 'Six'], 1);
  await host.p.selectOption('#q1-time', '10');
  await check(host.p, 'host-editor-375');
  await host.p.getByRole('button', { name: 'Save quiz' }).click();
  await host.p.getByText('Quiz saved').waitFor();
  await check(host.p, 'host-quizzes-375');

  // Pair two screens.
  await tv1.p.goto(`${BASE}/screen`); await tv2.p.goto(`${BASE}/screen`);
  const code1 = (await tv1.p.locator('.screen-pair-code').textContent()).replace(/\s/g, '');
  const code2 = (await tv2.p.locator('.screen-pair-code').textContent()).replace(/\s/g, '');
  await check(tv1.p, 'screen-pairing');
  await host.p.getByRole('button', { name: /Screens/ }).click();
  for (const [code, name, role] of [[code1, 'Main bar TV', 'main'], [code2, 'Garden TV', 'silent']]) {
    await host.p.fill('#pair-code', code); await host.p.fill('#pair-name', name); await host.p.selectOption('#pair-role', role);
    await host.p.getByRole('button', { name: 'Pair screen' }).click();
    await host.p.getByText('Screen paired').waitFor();
  }
  await tv1.p.locator('.screen-status').waitFor();
  await host.p.waitForTimeout(1500);
  await check(host.p, 'host-screens-375');

  // Open lobby; guests join.
  await host.p.getByRole('button', { name: 'Live' }).click();
  await host.p.getByRole('button', { name: 'Open quiz lobby' }).click();
  await host.p.getByText('Start first question').waitFor();
  await g1.p.goto(`${BASE}/play/thevictoryinn`); await g2.p.goto(`${BASE}/play/thevictoryinn`);
  await check(g1.p, 'guest-join-320');
  await g1.p.fill('#team-name', 'Quizzly Bears'); await g1.p.getByRole('button', { name: 'Join' }).click();
  await g2.p.fill('#team-name', 'The Hamble Ramblers'); await g2.p.getByRole('button', { name: 'Join' }).click();
  await g1.p.getByText("You're in!").waitFor(); await g2.p.getByText("You're in!").waitFor();
  await tv1.p.getByText('2 teams ready').waitFor();
  await check(g1.p, 'guest-lobby-320'); await check(tv1.p, 'screen-lobby');
  await tv1.p.locator('.screen-qr svg').waitFor();
  // Diners already ordering see the live quiz inside the venue menu.
  const diner = await device(browser, { width: 375, height: 740 });
  await diner.p.goto(`${BASE}/order/thevictoryinn/table/12`);
  await diner.p.getByText('Join the quiz →').waitFor();
  await check(diner.p, 'order-menu-quiz-link-375');
  await host.p.waitForTimeout(1600); await check(host.p, 'host-lobby-375');

  // Question 1.
  await host.p.getByRole('button', { name: 'Start first question' }).click();
  await tv1.p.getByText('Get ready…').waitFor();
  await g1.p.locator('[data-choice="0"]:not([disabled])').waitFor({ timeout: 8000 });
  await tv1.p.locator('.screen-prompt').waitFor();
  await check(g1.p, 'guest-question-320'); await check(g2.p, 'guest-question-430');
  const t2txt = await tv2.p.locator('[data-timer]').textContent({ timeout: 5000 }).catch(async () => { await tv2.p.screenshot({ path: __dirname + '/shots/debug-tv2.png' }); console.log('TV2:', (await tv2.p.textContent('body')).slice(0, 300)); throw new Error('tv2 timer'); });
  const t1 = await tv1.p.locator('[data-timer]').textContent(), t2 = t2txt;
  if (Math.abs(Number(t1) - Number(t2)) > 1) problems.push(`screens out of step: ${t1} vs ${t2}`);
  await g1.p.locator('[data-choice="0"]').click();
  await g2.p.locator('[data-choice="1"]').click();
  await g1.p.getByText('Locked in: A').waitFor();
  await tv1.p.getByText('2 of 2 teams answered').waitFor();
  await check(g1.p, 'guest-locked-320'); await check(tv1.p, 'screen-question');
  await host.p.getByText('Every team has answered').waitFor({ timeout: 8000 }); await check(host.p, 'host-question-375');

  // Screen 2 drops off Wi-Fi during the reveal and must recover.
  tv2.c.cutOff = true;
  await host.p.getByRole('button', { name: 'Reveal answer' }).click();
  await g1.p.getByText(/Correct! \+\d+/).waitFor(); await g2.p.getByText('Not this time').waitFor();
  await tv1.p.locator('.screen-choices.reveal').waitFor();
  await check(g1.p, 'guest-reveal-320'); await check(g2.p, 'guest-reveal-430'); await check(tv1.p, 'screen-reveal');
  await tv2.p.getByText('Reconnecting…').waitFor({ timeout: 10000 });
  await check(tv2.p, 'screen2-offline');
  tv2.c.cutOff = false;
  await tv2.p.locator('.screen-choices.reveal').waitFor({ timeout: 15000 });
  await check(tv2.p, 'screen2-recovered');

  await host.p.getByRole('button', { name: 'Show leaderboard' }).click();
  await tv1.p.getByText('Leaderboard').waitFor();
  await check(tv1.p, 'screen-leaderboard');
  await host.p.getByRole('button', { name: 'Next question' }).click();
  await g2.p.locator('[data-choice="1"]:not([disabled])').waitFor({ timeout: 8000 });
  await g2.p.locator('[data-choice="1"]').click();
  await host.p.getByRole('button', { name: 'Reveal answer' }).click();
  await host.p.getByRole('button', { name: 'Show leaderboard' }).click();
  await host.p.getByRole('button', { name: 'Show final results' }).click();
  await tv1.p.getByText("That's the quiz!").waitFor(); await g1.p.getByText("That's the quiz!").waitFor();
  await check(g1.p, 'guest-final-320'); await check(tv1.p, 'screen-final');
  await host.p.waitForTimeout(1600); await check(host.p, 'host-final-375');
  await host.p.getByRole('button', { name: 'Close the event' }).click();
  await host.p.getByText('Open quiz lobby').waitFor();

  // A manager can load the sample round, review it and save it.
  await host.p.goto(`${BASE}/host/thevictoryinn/hamble?tab=quizzes`);
  await host.p.getByRole('button', { name: 'Start from a sample quiz' }).click();
  await host.p.locator('#q9-prompt').waitFor();
  await check(host.p, 'host-sample-quiz-375');
  await host.p.getByRole('button', { name: 'Save quiz' }).click();
  await host.p.getByText('10 questions').waitFor();

  // Landscape phone and tablet sanity for the guest finder and host.
  await g1.p.setViewportSize({ width: 640, height: 320 }); await g1.p.goto(`${BASE}/play`); await check(g1.p, 'guest-finder-landscape');
  await host.p.setViewportSize({ width: 820, height: 1180 }); await host.p.reload(); await check(host.p, 'host-tablet');
  await g2.p.goto(`${BASE}/`); await check(g2.p, 'home-430');

  await finish(browser);
})().catch(e => { console.error('FAILED', e.message, '\n', problems.join('\n')); process.exit(1); });
