# Cuego table service

Static, dependency-free frontend with Supabase Auth, PostgREST and a transactional order RPC. Vercel serves `index.html` for admin and customer routes. Database schema is in `supabase/` and applied to the Cuego Supabase project.

## Routes
- `/` — guest welcome and search for a venue currently accepting orders. Table QR links continue directly to the venue menu.
- `/forvenues` — venue-facing introduction with `/forvenues/how-it-works`, `/forvenues/pricing` and `/forvenues/contact`.
- `/admin` — email/password sign in, venue creation and venue list.
- `/admin/{venue}` — overview, orders, menu and tables.
- `/v/{venue}/order?table={table_uuid}` — customer ordering page.

The first release takes **pay at venue** orders. It does not process online payments, tax, tips, refunds, modifiers or ingredient/allergen data. Do not present it as a paid online checkout. The customer submission is intentionally disabled until the venue owner adds items and tables and enables ordering. The staff order screen polls every six seconds. Sales figures represent placed orders excluding cancellations, not settled payments.

Table QR codes are generated in the browser by `qr.js` (first-party, no external service). Add anti-abuse controls (rate limiting/CAPTCHA) to the guest ordering endpoint before a production rollout.

## Multi-tenant ordering foundation

This repository remains one static application on the existing Vercel project and one Supabase project. Apply the numbered `supabase/` SQL migrations in order before deploying corresponding frontend changes. Migrations 003–010 were applied to the existing Cuego Supabase project on 1 October 2026. They preserve legacy `venues` and orders while representing each venue as a location within an organisation.

- `/manage` (or legacy `/admin`) signs staff in and creates an organisation with its first location. A signed-in owner can create menus, tables, modifiers and station assignments.
- `/order/{organisationSlug}/{locationSlug}/table/{tableLabel}` is the fallback table QR URL. A single-location organisation can omit the location slug on the entry screen.
- `/display/{venueSlug}` is the authenticated, station-filtered touch display. Customer status and staff display refresh every three seconds; Supabase Realtime is not yet connected.
- A verified `location_domains.hostname` resolves a custom host to that same location. DNS and a Vercel project domain assignment are also required; inserting a domain row alone does not configure TLS or the Vercel alias. Keep `verification_status='pending'` until both are validated.
- New locations default to demo mode. Demo orders are marked `order_kind='demo'` and `payment_status='demo_simulated'`; no payment method is requested or charged. There is no Stripe integration or live online payment checkout yet.

The original pay-at-venue flow under `/v/{slug}/order` remains for compatibility. Do not use it as a live paid checkout. The first Victory Inn tenant still requires an authenticated owner to create it and its actual venue menu to be entered; no fake owner account or published menu data was inserted.

The frontend has no package manager, lint script, test runner or build step. Validate its JavaScript with `node --check app.js customer.js display.js config.js` (one file per invocation); the Vercel deployment serves these modules and styles as static assets. Exercise customer and staff flows at 320px, 375px, 430px and tablet width when a test tenant is available.

## Reserved administrator and venue accounts

Migration 011 privately reserves the platform role for `freddie@mullens.com` and the first Victory Inn owner role for `freddiemullenuk@icloud.com`. These reservations create no password and do not bypass email confirmation. On verified signup, the venue reservation creates the organisation, Hamble location, Bar/Kitchen stations and Table 12. Other venue accounts cannot call the protected platform overview RPC. The trigger and reservation tables are outside the exposed API schema.

Use `/superadmin` for the platform account and `/manage` for the venue account. Choose a password via Create account and confirm the email. `/account/reset` requests recovery; `/account/password` handles a valid recovery session. Supabase Auth Site URL should be `https://www.cuego.co.uk` with that site's `/manage` and `/account/password` allowed as redirect URLs. No invite emails were sent by this deployment.

## Public guest entry

Migration 012 adds `find_ordering_venues(text)`, a limited public lookup of name and route slugs for locations currently accepting orders. The homepage searches after two characters and sends a guest to `/order/{organisationSlug}/{locationSlug}`. It never displays dormant or paused venues, and does not guess a venue from the generic Cuego host. A venue must be onboarded, populated and switched to accepting orders before it appears. Venue account creation remains in `/manage`, linked from the For venues page.

## Victory Inn demonstration (18 October 2026)

- `/order/thevictoryinn` identifies the table; `/order/thevictoryinn/table/12` opens the menu directly.
- `/display/thevictoryinn` is the authenticated Bar/Kitchen display.
- `/admin/thevictoryinn` manages products, prices, availability, modifiers, tables, branding and stations.
- The confirmed platform administrator has an explicit membership for this demo. The reserved iCloud account gains owner membership after verified signup; no password was fabricated and no confirmation was bypassed.
- The uploaded `VI-Square-B.webp` is preserved unchanged at `assets/venues/thevictoryinn/logo.webp`.
- Food names and prices were transcribed from the main menu image linked by https://thevictoryinn.co.uk/eat on 18 October 2026. Descriptions were shortened. Drinks names were informed by https://thevictoryinn.co.uk/drink; drinks prices, soft drinks and glass sizes are illustrative demo data, not a verified live drinks menu. The ordering UI labels prices as preview data. No allergen-free claims were inferred.
- Demo checkout uses trusted database prices, modifier validation, stock checks, idempotency and station routing. The legacy pay-at-venue RPC rejects demo locations.
- Customer status/display poll every three seconds; menu changes refresh every five seconds while the menu is visible and no dialog is open. This remains polling, not Supabase Realtime subscriptions.
- The two timestamped migrations in `supabase/migrations/` follow numbered files 001–012 in `supabase/`; apply in that order on a new database. Both were applied to the existing project. Existing tenant data was preserved.
- `qa/mobile.html` provides actual 320px, 375px and 430px iframe viewports against the shared app for responsive flow checks. It contains no authentication bypass or private data.
- The future ordering domain is not configured or marked verified. Later, add the Vercel/DNS domain and its verified mapping to this location; the same app and database will serve it.

## Event sessions and quiz (7 December 2026)

Migration `supabase/migrations/20261207120000_event_sessions_quiz.sql` adds the shared entertainment foundation and the first mode, quiz. It is additive and changes no ordering table, policy or function.

- **Model.** `event_sessions` belong to an organisation and location (`mode` is quiz, karaoke, music_bingo or jukebox; quiz and the karaoke queue are implemented). One non-ended session per location. A session carries a shared timeline: `phase`, `question_index`, `phase_started_at`, `phase_ends_at` and a `state_version`. Quizzes (`quizzes`, `quiz_questions`) are an organisation-level library. Guests are `session_participants` (teams) identified by a hash of a device token; `quiz_answers` are scored in the database. Venue screens are `location_players` (one `main` per location plays sound; others are `silent`), paired through short-lived `player_pairings` codes.
- **Security.** All new tables have RLS and no API write grants; anonymous users cannot read them. Every write is a SECURITY DEFINER RPC with an explicit membership check: any organisation member may host; owners/admins/managers author quizzes and manage screens. The correct answer is never returned while a question is open. Answers are rejected before the 3-second lead-in ends, after time (1s grace) or once revealed. Host steps carry `state_version` so two staff phones cannot double-advance. Guest and screen secrets are stored only as SHA-256 hashes.
- **Routes.** `/play`, `/play/{organisation}[/{location}]` and `/play?code=ABC123` (guest, venue-branded); `/host/{organisation}/{location}` (staff: Live, Quizzes, Screens; linked from the venue dashboard as “Quiz & karaoke”); `/screen` (TV/player: shows a pairing code, then renders the live event). The homepage links to `/play` for quiz codes.
- **Sync.** Screens and phones render locally from server timestamps. Each client estimates its clock offset from the lowest-latency round trip, and each screen applies a staff-set calibration (±2s). Screens poll about once a second (phones 1–2s, slower when hidden) and keep rendering the last state while reconnecting. This is still polling, not Supabase Realtime; it is not frame-accurate sync, nor does it claim to be.
- **Audio.** Only the main screen plays the generated countdown/reveal cues, after a tap to satisfy browser autoplay rules. No music, karaoke tracks or lyrics are supplied.
- **QA.** `qa/event-flow.sql` (rolled back, 28 checks) covers anonymous/outsider denial, single active session, hidden answers, lead-in, answer locking, scoring, stale host versions, single-use pairing codes, main-screen replacement, revocation and end-of-event. A Playwright run drove the full flow on a local replica: host phone (375px), guests at 320px and 430px, two 1280×720 screens, including a screen dropping off and recovering. No horizontal overflow, touch targets under 44px, inputs under 16px or console errors were found.
- **Join QR and menu entry.** Screens show a first-party QR code (`qr.js`) for `/play?code=…`. While a quiz is running, the venue's ordering menu shows a “Join the quiz” link.
- **Not yet done.** Supabase Realtime, auto-reveal on timeout, physical TV-stick testing, and music bingo/jukebox (blocked on content rights).

## Karaoke queue and order guardrails (7 December 2026)

Migration `supabase/migrations/20261207140000_karaoke_queue_and_order_guardrails.sql` is additive.

- **Karaoke sign-up.** Staff open “Karaoke sign-up” from `/host`. Guests scan the screen's QR code or enter the code at `/play`, then add a singer name, song and optional artist (at most two active songs per phone and 150 in the queue). Guests see their place in the queue and can cancel. The host can reorder the queue, call the next singer, mark a song as finished or skip it, and close the night. Screens show who is singing now, the next five singers and the sign-up QR code. Requests live in `karaoke_requests` (RLS on, no API grants). They are written only through `request_karaoke_song`, `cancel_karaoke_request` and the staff-only `karaoke_control`. Cuego supplies **no backing tracks or lyrics**: the venue uses its own licensed karaoke system, and Cuego runs the queue.
- **Order throttle.** A `BEFORE INSERT` trigger on `orders` refuses a table's ninth order within 10 minutes and a venue's 151st within 5 minutes, with a message asking the guest to speak to staff. Prices, stock and totals are still calculated by the database.
- **QA.** `qa/karaoke-flow.sql` (rolled back, 13 checks) and `qa/e2e/karaoke-flow.js` (host phone at 375px, guests at 320px and 430px, one TV, landscape phone).

## Live database status (7 December 2026)

Both event migrations (`event_sessions_quiz`, then `karaoke_queue_and_order_guardrails`) are applied to the live Supabase project. The live function source matches the repository. `qa/event-flow.sql` (28 checks), `qa/karaoke-flow.sql` (13) and `qa/order-flow.sql` (10) all pass against live inside transactions that were forced to roll back; afterwards the new tables were empty and no test orders remained. The live database has no `pg_net` extension, webhooks or notifying triggers, so these checks cannot send anything. Supabase advisor warnings about anonymous `SECURITY DEFINER` functions are expected: those are the guest RPCs, and each one checks access itself. Still to do in the Supabase dashboard: turn on leaked-password protection (Authentication settings).

## Local end-to-end checks

`qa/e2e/run-all.sh` builds a disposable local Postgres replica from the repository migrations, runs the SQL QA suites, then drives the real pages in Playwright against a small local stand-in for the Supabase API (`qa/e2e/server.js`, RPCs and simple reads with the same roles and RLS). It never contacts the live project and sends no email. `display-flow.js` takes a bar-and-kitchen order through every station step to Delivered on a phone and a landscape tablet while the guest's status page follows; `order-flow.js` places demo orders at 320, 375, 430px and landscape and checks the database-recalculated total; `quiz-flow.js` runs a host phone, two guest phones and two screens through a full quiz, including a dropped screen; `karaoke-flow.js` runs a karaoke night from sign-up to close. Each page is checked for sideways scrolling, touch targets under 44px and inputs under 16px; screenshots go to `qa/e2e/shots/` (git-ignored). Requires a local Postgres and the preinstalled Playwright.
