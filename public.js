// Public Cuego pages. The directory only exposes locations that are accepting orders.
let searchVersion = 0;

export function guestPage(render, request, escapeHtml) {
  document.title = 'Cuego | Order, play and sing from your table';
  searchVersion++;
  render(`<main class="hx">
  <section class="hx-hero" aria-labelledby="hx-title">
    <div class="hx-aurora" aria-hidden="true"><i></i><i></i><i></i></div><div class="hx-grain" aria-hidden="true"></div><div class="hx-spot" aria-hidden="true"></div>
    <div class="hx-wrap hx-hero-grid">
      <div class="hx-copy">
        <p class="hx-live"><span class="hx-pulse"></span>Order · Play · Sing</p>
        <h1 id="hx-title" aria-label="Your table is the bar, the quiz and the stage."><span aria-hidden="true">Your table is</span>
          <span class="hx-rotor" aria-hidden="true"><span class="hx-rotor-track"><b>the bar.</b><b>the quiz.</b><b>the stage.</b><b>the bar.</b></span></span></h1>
        <p class="hx-intro">Scan the code on your table to order drinks and food, join the quiz or sign up for karaoke. You don't need an app or an account.</p>
        <div class="venue-finder hx-finder"><label for="venue-search">Where are you today?</label>
          <div class="hx-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/></svg><input id="venue-search" type="search" autocomplete="off" enterkeyhint="search" maxlength="80" placeholder="Search for your venue" aria-describedby="venue-help venue-results" /></div>
          <div id="venue-results" class="venue-results" role="status" aria-live="polite"></div>
          <p id="venue-help" class="hx-help"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/></svg>Or point your camera at the QR code on your table.</p>
          <form class="hx-code" id="game-code-form" novalidate><label for="game-code">Got a game code from the screen?</label>
            <div><input id="game-code" inputmode="text" autocapitalize="characters" autocomplete="off" maxlength="6" placeholder="ABC123" aria-describedby="game-code-error"><button type="submit">Join <span aria-hidden="true">→</span></button></div>
            <p id="game-code-error" class="hx-code-error" role="alert"></p></form>
        </div>
      </div>
      <div class="hx-stage" aria-hidden="true">
        <div class="hx-phone"><div class="hx-notch"></div><div class="hx-screen">
          <div class="hx-scene s1"><div class="ph-top"><strong>The Local</strong><span>Table 12</span></div><div class="ph-chips"><span class="on">Drinks</span><span>Food</span><span>Snacks</span></div>
            <div class="ph-item tap"><div><b>Hazy Pale Ale</b><small>Pint · 4.8%</small></div><em>£5.20</em><span class="ph-add">+</span></div>
            <div class="ph-item"><div><b>Loaded Fries</b><small>Cheese, jalapeños</small></div><em>£6.50</em><span class="ph-add">+</span></div>
            <div class="ph-item"><div><b>Margherita</b><small>Stone-baked, 12"</small></div><em>£11.00</em><span class="ph-add">+</span></div>
            <div class="ph-basket"><span>2 items</span><strong>View basket · £11.70</strong></div></div>
          <div class="hx-scene s2"><div class="ph-tick"><svg viewBox="0 0 52 52"><path d="M14 27l8 8 16-17"/></svg></div><h4>Order sent</h4><p>Table 12 · Order A27</p>
            <ol class="ph-steps"><li class="d">Received</li><li class="d">Being prepared</li><li>On its way</li></ol></div>
          <div class="hx-scene s3"><div class="ph-q"><span>Question 3 of 10</span><span class="ph-timer"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15"/></svg><b>12</b></span></div><h4>Which planet has the most known moons?</h4>
            <div class="ph-ans"><span class="a">A · Saturn</span><span class="b">B · Jupiter</span><span class="c">C · Neptune</span><span class="d">D · Mars</span></div><p class="ph-pts">Correct! +142</p></div>
          <div class="hx-scene s4"><span class="ph-mic"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></span><p class="ph-small">Now singing</p><h4>Priya · Valerie</h4>
            <div class="ph-eq"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="ph-next"><span>You're up next</span><b>Mr. Brightside</b></div></div>
        </div></div>
        <div class="hx-float f1"><span>✓</span> No app needed</div><div class="hx-float f2"><span>⚡</span> Straight to the bar</div><div class="hx-float f3"><span>🏆</span> Live leaderboard</div>
        <div class="hx-steps-mini"><span class="m1">Order</span><span class="m2">Track</span><span class="m3">Play</span><span class="m4">Sing</span></div>
      </div>
    </div>
  </section>
  <div class="hx-marquee" aria-hidden="true"><div>${Array(2).fill('<span>Cold pints</span><i>✦</i><span>Quiz night</span><i>✦</i><span>Karaoke</span><i>✦</i><span>Loaded fries</span><i>✦</i><span>No queue at the bar</span><i>✦</i><span>Cocktails</span><i>✦</i><span>Table 12</span><i>✦</i><span>Another round?</span><i>✦</i>').join('')}</div></div>
  <section class="hx-section" aria-labelledby="hx-one">
    <div class="hx-wrap"><p class="hx-eyebrow hx-reveal">One scan. The whole night.</p><h2 id="hx-one" class="hx-h2 hx-reveal">Everything happens <em>at your table.</em></h2>
      <div class="hx-cards">
        <article class="hx-card c-order hx-reveal"><div class="hx-icon"><svg viewBox="0 0 24 24"><path d="M7 3h10l-1 18H8L7 3Z"/><path d="M7.4 8h9.2"/></svg></div><h3>Order</h3><p>Browse the full menu, choose your options and send your order straight to the bar or kitchen. Your table number is already filled in.</p></article>
        <article class="hx-card c-play hx-reveal"><div class="hx-icon"><svg viewBox="0 0 24 24"><path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M17 6h3v1a3 3 0 0 1-3 3M7 6H4v1a3 3 0 0 0 3 3"/></svg></div><h3>Play</h3><p>Join the quiz with your team name. Answer on your phone and watch the scores update on the big screen.</p></article>
        <article class="hx-card c-sing hx-reveal"><div class="hx-icon"><svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></div><h3>Sing</h3><p>Put your name down for karaoke and see how many songs are left before it's your turn.</p></article>
      </div></div>
  </section>
  <section class="hx-section hx-how" aria-labelledby="hx-how">
    <div class="hx-wrap"><p class="hx-eyebrow hx-reveal">How it works</p><h2 id="hx-how" class="hx-h2 hx-reveal">Three taps <em>to your next round.</em></h2>
      <ol class="hx-steps">
        <li class="hx-reveal"><span>01</span><h3>Scan</h3><p>Point your phone's camera at the QR code on your table. The venue's menu opens straight away.</p></li>
        <li class="hx-reveal"><span>02</span><h3>Choose</h3><p>Add what you fancy and check your basket. Prices and stock are checked live by the venue.</p></li>
        <li class="hx-reveal"><span>03</span><h3>Enjoy</h3><p>Your order goes straight to the team, and you can follow it from your phone.</p></li>
      </ol>
      <ul class="hx-promise hx-reveal"><li>No app to download</li><li>No sign-up</li><li>Works on any phone</li></ul></div>
  </section>
  <section class="hx-venue" aria-labelledby="hx-venue"><div class="hx-wrap hx-venue-inner hx-reveal">
    <div><p class="hx-eyebrow">For pubs, bars and venues</p><h2 id="hx-venue" class="hx-h2">Turn every table into a till, a quiz team and a crowd.</h2></div>
    <a class="hx-btn" href="/forvenues" data-link>Cuego for venues <span aria-hidden="true">→</span></a></div></section>
</main>`);
  const home = document.querySelector('.hx');
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' }) : null;
  home.querySelectorAll('.hx-reveal').forEach(el => io ? io.observe(el) : el.classList.add('in'));
  const hero = home.querySelector('.hx-hero');
  hero.addEventListener('pointermove', e => { if (e.pointerType !== 'mouse') return; const r = hero.getBoundingClientRect(); hero.style.setProperty('--mx', `${e.clientX - r.left}px`); hero.style.setProperty('--my', `${e.clientY - r.top}px`); });
  const codeForm = document.getElementById('game-code-form'), codeInput = document.getElementById('game-code'), codeError = document.getElementById('game-code-error');
  codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); codeError.textContent = ''; });
  codeForm.addEventListener('submit', e => {
    e.preventDefault();
    const code = codeInput.value.trim();
    if (!/^[A-Z0-9]{6}$/.test(code)) { codeError.textContent = 'Enter the 6-character code shown on the screen.'; codeInput.focus(); return; }
    location.assign(`/play?code=${encodeURIComponent(code)}`);
  });
  const input = document.getElementById('venue-search');
  const results = document.getElementById('venue-results');
  let timer;
  input.addEventListener('input', () => {
    clearTimeout(timer);
    const query = input.value.trim();
    const version = ++searchVersion;
    if (query.length < 2) { results.innerHTML = ''; return; }
    results.innerHTML = '<p class="venue-message">Searching venues…</p>';
    timer = setTimeout(async () => {
      try {
        const venues = await request('/rest/v1/rpc/find_ordering_venues', {method:'POST', body:{p_query:query}, auth:false});
        if (version !== searchVersion || !results.isConnected) return;
        results.innerHTML = Array.isArray(venues) && venues.length
          ? `<ul class="venue-list">${venues.map(v => `<li><a href="/order/${encodeURIComponent(v.organisation_slug)}/${encodeURIComponent(v.location_slug)}" data-link><span class="venue-mark" aria-hidden="true">${escapeHtml(v.name?.slice(0,1)||'V')}</span><span class="venue-name">${escapeHtml(v.name)}</span><span class="venue-arrow" aria-hidden="true">→</span></a></li>`).join('')}</ul>`
          : '<p class="venue-message">No ordering venue found. Check the name or ask the team for their QR code.</p>';
      } catch {
        if (version === searchVersion && results.isConnected) results.innerHTML = '<p class="venue-message">We can’t search venues right now. Please try again, or scan the QR code at your table.</p>';
      }
    }, 200);
  });
}

const venueNav = page => `<nav class="vx-subnav" aria-label="For venues">${[['', 'Overview'], ['how-it-works', 'How it works'], ['pricing', 'Pricing'], ['contact', 'Contact']].map(([k, l]) => `<a href="/forvenues${k ? '/' + k : ''}" data-link ${k === page ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>`;
const glow = '<div class="hx-aurora" aria-hidden="true"><i></i><i></i><i></i></div><div class="hx-grain" aria-hidden="true"></div>';
const ico = {
  qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2M14 18h2v2M18 18h2v2"/>',
  route: '<path d="M6 4v6a4 4 0 0 0 4 4h8M14 10l4 4-4 4M6 20v-2"/>',
  screen: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  phone: '<rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M17 6h3v1a3 3 0 0 1-3 3M7 6H4v1a3 3 0 0 0 3 3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  brush: '<path d="M14 4l6 6-8 8H6v-6l8-8Z"/><path d="M12 6l6 6"/>',
  shield: '<path d="M12 3l8 3v6c0 4.5-3.4 8.3-8 9-4.6-.7-8-4.5-8-9V6l8-3Z"/><path d="M9 12l2 2 4-4"/>'
};
const icon = k => `<span class="vx-ico"><svg viewBox="0 0 24 24" aria-hidden="true">${ico[k]}</svg></span>`;

const board = `<div class="vx-board" aria-hidden="true"><div class="vx-board-top"><strong>Bar display</strong><span><i></i>Live</span></div>
  <div class="vx-cols"><div><h4>New</h4><div class="vx-ticket t1"><b>Table 12</b><small>2× Hazy Pale · 1× Lime soda</small></div><div class="vx-ticket t3"><b>Table 4</b><small>3× House red</small></div></div>
  <div><h4>Preparing</h4><div class="vx-ticket t2"><b>Table 7</b><small>Loaded fries · Margherita</small></div></div>
  <div><h4>Ready</h4><div class="vx-ticket ready"><b>Table 2</b><small>2× Espresso martini</small></div></div></div></div>`;

export function forVenuesPage(render, page) {
  document.title = `${({'':'For venues','how-it-works':'How it works','pricing':'Pricing','contact':'Contact'}[page] ?? 'For venues')} | Cuego`;
  const cta = `<section class="vx-cta hx-reveal"><div><p class="hx-eyebrow">Ready when you are</p><h2 class="hx-h2">Let’s set up <em>your first night.</em></h2></div><div class="vx-cta-actions"><a class="hx-btn" href="/forvenues/contact" data-link>Talk to us <span aria-hidden="true">→</span></a><a class="vx-ghost" href="/manage" data-link>Venue sign in</a></div></section>`;
  const content = {
    '': `<section class="vx-hero"><div class="vx-hero-copy"><p class="hx-live"><span class="hx-pulse"></span>Cuego for venues</p>
        <h1>More rounds.<br>Fuller nights.<br><em>Less waiting.</em></h1>
        <p class="hx-intro">Table ordering, pub quizzes and karaoke in one platform. Your team runs it from their phones, and it shows on the screens you already have.</p>
        <div class="vx-actions"><a class="hx-btn" href="/forvenues/how-it-works" data-link>See how it works <span aria-hidden="true">→</span></a><a class="vx-ghost" href="/manage" data-link>Venue sign in</a></div></div>
        <div class="vx-hero-visual">${board}</div></section>
      <section class="vx-block"><p class="hx-eyebrow hx-reveal">Everything in one place</p><h2 class="hx-h2 hx-reveal">One platform <em>from the first order to last orders.</em></h2>
        <div class="vx-grid">
          <article class="vx-feature hx-reveal">${icon('qr')}<h3>Table QR ordering</h3><p>Guests scan, browse your menu and order with their table already filled in. They don't need an app or an account.</p></article>
          <article class="vx-feature hx-reveal">${icon('route')}<h3>Bar and kitchen routing</h3><p>Each item goes to the station that makes it, so drinks reach the bar and food reaches the kitchen.</p></article>
          <article class="vx-feature hx-reveal">${icon('screen')}<h3>Live order display</h3><p>A touch-friendly screen shows each order through received, preparing, ready and delivered.</p></article>
          <article class="vx-feature hx-reveal">${icon('phone')}<h3>Run it from your phone</h3><p>Add items, change prices, mark something sold out and manage tables in seconds.</p></article>
          <article class="vx-feature hx-reveal">${icon('trophy')}<h3>Pub quiz night</h3><p>Write a quiz, open the lobby and run each question from your phone. Teams answer on theirs, and every screen shows the timer and leaderboard.</p></article>
          <article class="vx-feature hx-reveal">${icon('mic')}<h3>Karaoke queue</h3><p>Guests sign up from their table. You reorder the queue and call each singer, and the screen shows who is up next.</p></article>
          <article class="vx-feature hx-reveal">${icon('brush')}<h3>Your brand, not ours</h3><p>Guests see your name, logo and colours on their phone and on your screens.</p></article>
          <article class="vx-feature hx-reveal">${icon('shield')}<h3>Checked by the system</h3><p>Prices, stock and totals are checked by Cuego’s servers at checkout, never trusted from a phone.</p></article>
        </div></section>
      <section class="vx-block vx-split"><div class="hx-reveal"><p class="hx-eyebrow">Built for the floor</p><h2 class="hx-h2">Made for busy hands <em>and small screens.</em></h2></div>
        <ul class="vx-ticks hx-reveal"><li><strong>Phone-first for staff.</strong> Every staff action is a big, thumb-friendly button.</li><li><strong>Any screen with a browser.</strong> Pair a TV with a 6-digit code. There's no hardware to buy.</li><li><strong>One main screen, many silent ones.</strong> Sound plays from one screen and the rest stay in sync.</li><li><strong>Several locations.</strong> One organisation can run several venues, menus and teams.</li></ul></section>
      ${cta}`,
    'how-it-works': `<section class="vx-hero solo"><div class="vx-hero-copy"><p class="hx-live"><span class="hx-pulse"></span>How it works</p><h1>From table <em>to team.</em></h1><p class="hx-intro">Cuego connects your menu, tables, staff and screens. Here is what a night looks like.</p></div></section>
      <ol class="vx-timeline">
        <li class="hx-reveal"><span>01</span><div><h3>Set up your venue</h3><p>Sign in at <code>cuego.co.uk/manage</code>, then add your tables, menu categories, products, options and stock. Choose which station prepares each item.</p></div></li>
        <li class="hx-reveal"><span>02</span><div><h3>Print your table QR codes</h3><p>Each table gets its own code, created inside Cuego. A scan opens your branded menu with that table already chosen.</p></div></li>
        <li class="hx-reveal"><span>03</span><div><h3>Guests order from their phone</h3><p>Guests browse, customise and check out. The total is recalculated on the server, and stock goes down as orders come in.</p></div></li>
        <li class="hx-reveal"><span>04</span><div><h3>Your team sees it instantly</h3><p>Orders appear on the bar or kitchen display. Staff tap through preparing, ready and delivered, and the guest's phone follows each step.</p></div></li>
        <li class="hx-reveal"><span>05</span><div><h3>Turn it into a night out</h3><p>Pair your TVs at <code>/screen</code>, then host a quiz or open karaoke sign-up from your phone. Guests join by scanning the screen.</p></div></li>
      </ol>
      <p class="vx-note hx-reveal">While online payments are being connected, orders run in a clearly marked demonstration mode that never charges a guest.</p>
      ${cta}`,
    'pricing': `<section class="vx-hero solo"><div class="vx-hero-copy"><p class="hx-live"><span class="hx-pulse"></span>Pricing</p><h1>Simple plans, <em>shaped around your venue.</em></h1><p class="hx-intro">We’re onboarding our first venues and finalising plans. We’ll talk through your setup and agree pricing before you commit to anything.</p></div></section>
      <div class="vx-grid two">
        <article class="vx-feature hx-reveal">${icon('qr')}<h3>Ordering</h3><p>Table QR ordering, menu and stock control, bar and kitchen routing, and live order displays.</p></article>
        <article class="vx-feature hx-reveal">${icon('trophy')}<h3>Entertainment</h3><p>Pub quiz and karaoke queue, with paired venue screens that share one timeline.</p></article>
      </div>${cta}`,
    'contact': `<section class="vx-hero solo"><div class="vx-hero-copy"><p class="hx-live"><span class="hx-pulse"></span>Contact</p><h1>Let’s talk <em>tables.</em></h1><p class="hx-intro">Interested in Cuego for your venue? Tell us what you run and how your team works. We’d love to hear from you.</p>
        <div class="vx-contact hx-reveal"><h2>Venue enquiries</h2><p>Get in touch directly with the Cuego team.</p><a class="hx-btn" href="mailto:freddie@mullens.com?subject=Cuego%20venue%20enquiry">Email Cuego <span aria-hidden="true">↗</span></a></div></div></section>`
  };
  render(`<main class="hx vx">${glow}<div class="hx-wrap vx-wrap">${venueNav(page)}${content[page] ?? '<section class="vx-hero solo"><div class="vx-hero-copy"><h1>Page not found</h1><p class="hx-intro">That page is not available.</p><a class="hx-btn" href="/forvenues" data-link>Back to For venues</a></div></section>'}</div></main>`);
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' }) : null;
  document.querySelectorAll('.vx .hx-reveal').forEach(el => io ? io.observe(el) : el.classList.add('in'));
}
