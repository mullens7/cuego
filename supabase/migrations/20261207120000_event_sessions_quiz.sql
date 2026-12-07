-- Event sessions: one tenant-scoped foundation for quiz, karaoke, music bingo and jukebox.
-- Quiz is the first implemented mode. All writes go through SECURITY DEFINER RPCs that check
-- organisation/location membership server-side; tables are not writable through the API.
-- Additive only: no existing ordering table, policy or function is changed.

-- ---------------------------------------------------------------------------------------
-- Content: organisation-level quiz library, reusable across that organisation's locations.
create table public.quizzes (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null references public.organisations(id) on delete cascade,
 title text not null check(length(trim(title)) between 2 and 80),
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(id,organisation_id)
);
create index quizzes_org_idx on public.quizzes(organisation_id,updated_at desc);
create index quizzes_created_by_idx on public.quizzes(created_by);
create table public.quiz_questions (
 id uuid primary key default gen_random_uuid(),
 quiz_id uuid not null references public.quizzes(id) on delete cascade,
 position integer not null check(position between 0 and 99),
 prompt text not null check(length(trim(prompt)) between 3 and 300),
 choices jsonb not null check(jsonb_typeof(choices)='array' and jsonb_array_length(choices) between 2 and 4),
 correct_index integer not null check(correct_index between 0 and 3),
 time_limit_seconds integer not null default 20 check(time_limit_seconds between 5 and 120),
 points integer not null default 100 check(points between 10 and 1000),
 unique(quiz_id,position),
 check(correct_index < jsonb_array_length(choices))
);

-- ---------------------------------------------------------------------------------------
-- A live event at one location. One non-ended session per location keeps guest entry simple.
create table public.event_sessions (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null,
 location_id uuid not null,
 foreign key(location_id,organisation_id) references public.locations(id,organisation_id) on delete cascade,
 mode text not null check(mode in ('quiz','karaoke','music_bingo','jukebox')),
 title text not null check(length(trim(title)) between 2 and 80),
 status text not null default 'lobby' check(status in ('lobby','live','ended')),
 join_code text not null check(join_code ~ '^[A-HJ-NP-Z2-9]{6}$'),
 quiz_id uuid,
 foreign key(quiz_id,organisation_id) references public.quizzes(id,organisation_id),
 -- Shared timeline: every client renders from these server timestamps plus its clock offset.
 phase text not null default 'lobby' check(phase in ('lobby','question','reveal','leaderboard','final')),
 question_index integer not null default -1,
 phase_started_at timestamptz not null default now(),
 phase_ends_at timestamptz,
 state_version bigint not null default 1,
 created_by uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 started_at timestamptz,
 ended_at timestamptz,
 check(mode<>'quiz' or quiz_id is not null)
);
create unique index event_sessions_one_active_idx on public.event_sessions(location_id) where status<>'ended';
create unique index event_sessions_active_code_idx on public.event_sessions(join_code) where status<>'ended';
create index event_sessions_location_idx on public.event_sessions(location_id,created_at desc);
create index event_sessions_location_org_idx on public.event_sessions(location_id,organisation_id);
create index event_sessions_quiz_idx on public.event_sessions(quiz_id,organisation_id);
create index event_sessions_created_by_idx on public.event_sessions(created_by);

-- Guests (quiz teams). Only a hash of the guest's device token is stored.
create table public.session_participants (
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null references public.event_sessions(id) on delete cascade,
 team_name text not null check(length(trim(team_name)) between 1 and 30),
 token_hash text not null,
 score integer not null default 0,
 joined_at timestamptz not null default now(),
 last_seen_at timestamptz not null default now(),
 unique(session_id,token_hash)
);
create unique index session_participants_name_idx on public.session_participants(session_id,lower(team_name));
create table public.quiz_answers (
 session_id uuid not null references public.event_sessions(id) on delete cascade,
 question_id uuid not null references public.quiz_questions(id) on delete cascade,
 participant_id uuid not null references public.session_participants(id) on delete cascade,
 choice_index integer not null check(choice_index between 0 and 3),
 is_correct boolean not null,
 points_awarded integer not null default 0,
 answered_at timestamptz not null default now(),
 primary key(session_id,question_id,participant_id)
);
create index quiz_answers_participant_idx on public.quiz_answers(participant_id);
create index quiz_answers_question_idx on public.quiz_answers(question_id);

-- Venue screens (TV players). A main player owns audio; silent players render visuals only.
create table public.location_players (
 id uuid primary key default gen_random_uuid(),
 organisation_id uuid not null,
 location_id uuid not null,
 foreign key(location_id,organisation_id) references public.locations(id,organisation_id) on delete cascade,
 name text not null check(length(trim(name)) between 1 and 40),
 role text not null default 'silent' check(role in ('main','silent')),
 secret_hash text not null unique,
 calibration_ms integer not null default 0 check(calibration_ms between -2000 and 2000),
 clock_offset_ms integer,
 paired_by uuid references auth.users(id) on delete set null,
 paired_at timestamptz not null default now(),
 last_seen_at timestamptz,
 revoked_at timestamptz
);
create unique index location_players_one_main_idx on public.location_players(location_id) where role='main' and revoked_at is null;
create index location_players_location_idx on public.location_players(location_id,organisation_id);
create index location_players_paired_by_idx on public.location_players(paired_by);
create table public.player_pairings (
 id uuid primary key default gen_random_uuid(),
 code text not null check(code ~ '^[0-9]{6}$'),
 secret_hash text not null unique,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '15 minutes'
);
create unique index player_pairings_code_idx on public.player_pairings(code);

-- Lock everything down; Supabase default privileges otherwise grant API access to new tables.
alter table public.quizzes enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.event_sessions enable row level security;
alter table public.session_participants enable row level security;
alter table public.quiz_answers enable row level security;
alter table public.location_players enable row level security;
alter table public.player_pairings enable row level security;
revoke all on public.quizzes,public.quiz_questions,public.event_sessions,public.session_participants,
 public.quiz_answers,public.location_players,public.player_pairings from public,anon,authenticated;
-- Read-only member visibility (for future Realtime subscriptions). No secrets are readable.
create policy quizzes_member_read on public.quizzes for select to authenticated using (
 exists(select 1 from public.organisation_members m where m.organisation_id=quizzes.organisation_id and m.user_id=(select auth.uid())));
create policy quiz_questions_member_read on public.quiz_questions for select to authenticated using (
 exists(select 1 from public.quizzes q join public.organisation_members m on m.organisation_id=q.organisation_id where q.id=quiz_questions.quiz_id and m.user_id=(select auth.uid())));
create policy event_sessions_member_read on public.event_sessions for select to authenticated using (public.is_location_member(event_sessions.location_id));
grant select on public.quizzes,public.quiz_questions,public.event_sessions to authenticated;

-- ---------------------------------------------------------------------------------------
-- Private helpers (schema is not exposed through the API).
create function cuego_private.member_role(p_organisation_id uuid)
returns text language sql stable security definer set search_path=''
as $$ select m.role from public.organisation_members m where m.organisation_id=p_organisation_id and m.user_id=(select auth.uid()); $$;
create function cuego_private.token_hash(p_token text)
returns text language sql immutable set search_path=''
as $$ select encode(pg_catalog.sha256(convert_to(p_token,'UTF8')),'hex'); $$;
create function cuego_private.location_branding(p_location_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
 select jsonb_build_object('id',l.id,'name',l.name,'logo_url',l.logo_url,'primary_colour',l.primary_colour,
  'accent_colour',l.accent_colour,'theme_style',l.theme_style,'organisation_slug',o.slug,'location_slug',l.slug)
 from public.locations l join public.organisations o on o.id=l.organisation_id where l.id=p_location_id;
$$;
-- The state every guest phone and venue screen may see. The correct answer is withheld while a question is open.
create function cuego_private.event_public_state(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare s public.event_sessions%rowtype; q public.quiz_questions%rowtype; v_count integer:=0; v_out jsonb;
begin
 select * into s from public.event_sessions where id=p_session_id;
 if not found then return null; end if;
 if s.quiz_id is not null then select count(*) into v_count from public.quiz_questions where quiz_id=s.quiz_id; end if;
 v_out=jsonb_build_object('id',s.id,'mode',s.mode,'title',s.title,'status',s.status,'join_code',s.join_code,
  'phase',s.phase,'question_index',s.question_index,'question_count',v_count,'phase_started_at',s.phase_started_at,
  'phase_ends_at',s.phase_ends_at,'state_version',s.state_version,
  'participant_count',(select count(*) from public.session_participants p where p.session_id=s.id),
  'leaderboard',coalesce((select jsonb_agg(jsonb_build_object('team',x.team_name,'score',x.score) order by x.score desc,x.joined_at)
    from (select team_name,score,joined_at from public.session_participants p where p.session_id=s.id order by score desc,joined_at limit 10) x),'[]'::jsonb));
 if s.phase in ('question','reveal','leaderboard') and s.quiz_id is not null then
  select * into q from public.quiz_questions where quiz_id=s.quiz_id and position=s.question_index;
  if found then
   v_out=v_out||jsonb_build_object('question',jsonb_build_object('id',q.id,'prompt',q.prompt,'choices',q.choices,
    'time_limit_seconds',q.time_limit_seconds,'points',q.points),
    'answered_count',(select count(*) from public.quiz_answers a where a.session_id=s.id and a.question_id=q.id));
   if s.phase in ('reveal','leaderboard') then
    v_out=v_out||jsonb_build_object('correct_index',q.correct_index,'choice_counts',
     (select jsonb_agg(coalesce((select count(*) from public.quiz_answers a where a.session_id=s.id and a.question_id=q.id and a.choice_index=i),0) order by i)
      from generate_series(0,jsonb_array_length(q.choices)-1) i));
   end if;
  end if;
 end if;
 return v_out;
end;
$$;
create function cuego_private.random_join_code()
returns text language plpgsql volatile set search_path=''
as $$
declare a text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; v text; i integer;
begin
 for attempt in 1..20 loop
  v='';
  for i in 1..6 loop v=v||substr(a,1+floor(random()*32)::integer,1); end loop;
  if not exists(select 1 from public.event_sessions where join_code=v and status<>'ended') then return v; end if;
 end loop;
 raise exception 'Could not allocate a join code';
end;
$$;
revoke all on all functions in schema cuego_private from public,anon,authenticated;

-- ---------------------------------------------------------------------------------------
-- Public guest RPCs.
create function public.find_event_session(p_join_code text default null,p_organisation_slug text default null,p_location_slug text default null)
returns jsonb language sql stable security definer set search_path=''
as $$
 select jsonb_build_object('id',s.id,'title',s.title,'mode',s.mode,'status',s.status,'join_code',s.join_code,
  'location',cuego_private.location_branding(s.location_id))
 from public.event_sessions s join public.locations l on l.id=s.location_id join public.organisations o on o.id=l.organisation_id
 where s.status<>'ended' and s.phase_started_at>now()-interval '12 hours' and (
  (p_join_code is not null and s.join_code=upper(trim(p_join_code)))
  or (p_join_code is null and o.slug=p_organisation_slug and (l.slug=p_location_slug or p_location_slug is null)))
 order by s.created_at desc limit 1;
$$;
create function public.join_event_session(p_session_id uuid,p_team_name text,p_guest_token uuid)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_hash text; v_id uuid; v_name text:=regexp_replace(trim(coalesce(p_team_name,'')),'\s+',' ','g');
begin
 if p_guest_token is null then raise exception 'Invalid guest'; end if;
 if length(v_name) not between 1 and 30 then raise exception 'Choose a team name of up to 30 characters'; end if;
 perform 1 from public.event_sessions where id=p_session_id and status<>'ended' for update;
 if not found then raise exception 'This event has finished'; end if;
 v_hash=cuego_private.token_hash(p_guest_token::text);
 select id into v_id from public.session_participants where session_id=p_session_id and token_hash=v_hash;
 if v_id is not null then
  if exists(select 1 from public.session_participants where session_id=p_session_id and lower(team_name)=lower(v_name) and id<>v_id) then raise exception 'That team name is taken'; end if;
  update public.session_participants set team_name=v_name,last_seen_at=now() where id=v_id;
  return v_id;
 end if;
 if (select count(*) from public.session_participants where session_id=p_session_id)>=200 then raise exception 'This event is full'; end if;
 if exists(select 1 from public.session_participants where session_id=p_session_id and lower(team_name)=lower(v_name)) then raise exception 'That team name is taken'; end if;
 insert into public.session_participants(session_id,team_name,token_hash) values(p_session_id,v_name,v_hash) returning id into v_id;
 return v_id;
end;
$$;
create function public.get_event_state(p_session_id uuid,p_guest_token uuid default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_state jsonb; p public.session_participants%rowtype; a public.quiz_answers%rowtype; v_me jsonb:=null; v_rank integer;
begin
 v_state=cuego_private.event_public_state(p_session_id);
 if v_state is null then return null; end if;
 if p_guest_token is not null then
  select * into p from public.session_participants where session_id=p_session_id and token_hash=cuego_private.token_hash(p_guest_token::text);
  if found then
   if p.last_seen_at<now()-interval '10 seconds' then update public.session_participants set last_seen_at=now() where id=p.id; end if;
   select 1+count(*) into v_rank from public.session_participants x where x.session_id=p_session_id and x.score>p.score;
   v_me=jsonb_build_object('team',p.team_name,'score',p.score,'rank',v_rank);
   if v_state ? 'question' then
    select * into a from public.quiz_answers where session_id=p_session_id and participant_id=p.id and question_id=(v_state->'question'->>'id')::uuid;
    if found then
     v_me=v_me||jsonb_build_object('choice_index',a.choice_index);
     if v_state ? 'correct_index' then v_me=v_me||jsonb_build_object('is_correct',a.is_correct,'points_awarded',a.points_awarded); end if;
    end if;
   end if;
  end if;
 end if;
 return v_state||jsonb_build_object('me',v_me,'server_now',now(),'location',cuego_private.location_branding((select location_id from public.event_sessions where id=p_session_id)));
end;
$$;
create function public.submit_quiz_answer(p_session_id uuid,p_guest_token uuid,p_question_index integer,p_choice integer)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare s public.event_sessions%rowtype; q public.quiz_questions%rowtype; v_participant uuid; v_remaining numeric; v_points integer:=0;
begin
 select * into s from public.event_sessions where id=p_session_id and status='live';
 if not found or s.phase<>'question' or s.question_index<>p_question_index then raise exception 'This question is closed'; end if;
 if now()<s.phase_started_at-interval '250 milliseconds' then raise exception 'Get ready: the question opens in a moment'; end if;
 -- One second of grace absorbs network latency; the host reveal also closes answering.
 if s.phase_ends_at is not null and now()>s.phase_ends_at+interval '1 second' then raise exception 'Time is up'; end if;
 select id into v_participant from public.session_participants where session_id=p_session_id and token_hash=cuego_private.token_hash(coalesce(p_guest_token::text,''));
 if v_participant is null then raise exception 'Join the quiz first'; end if;
 select * into q from public.quiz_questions where quiz_id=s.quiz_id and position=s.question_index;
 if p_choice is null or p_choice<0 or p_choice>=jsonb_array_length(q.choices) then raise exception 'Invalid answer'; end if;
 if p_choice=q.correct_index then
  v_remaining=greatest(0,least(q.time_limit_seconds,extract(epoch from (coalesce(s.phase_ends_at,now())-now()))));
  v_points=q.points+round(q.points*0.5*v_remaining/q.time_limit_seconds)::integer;
 end if;
 insert into public.quiz_answers(session_id,question_id,participant_id,choice_index,is_correct,points_awarded)
 values(p_session_id,q.id,v_participant,p_choice,p_choice=q.correct_index,v_points)
 on conflict(session_id,question_id,participant_id) do nothing;
 if not found then raise exception 'Your answer is already locked in'; end if;
 return jsonb_build_object('choice_index',p_choice);
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Venue screen pairing. The TV shows a short code; signed-in staff approve it for a location.
create function public.request_screen_pairing()
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_secret text:=replace(gen_random_uuid()::text||gen_random_uuid()::text,'-',''); v_code text; v_expires timestamptz;
begin
 delete from public.player_pairings where expires_at<now();
 if (select count(*) from public.player_pairings)>=5000 then raise exception 'Pairing is busy; try again shortly'; end if;
 for attempt in 1..20 loop
  v_code=lpad(floor(random()*1000000)::integer::text,6,'0');
  exit when not exists(select 1 from public.player_pairings where code=v_code);
  v_code=null;
 end loop;
 if v_code is null then raise exception 'Pairing is busy; try again shortly'; end if;
 insert into public.player_pairings(code,secret_hash) values(v_code,cuego_private.token_hash(v_secret)) returning expires_at into v_expires;
 return jsonb_build_object('code',v_code,'secret',v_secret,'expires_at',v_expires);
end;
$$;
create function public.screen_poll(p_secret text,p_clock_offset_ms integer default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_hash text:=cuego_private.token_hash(coalesce(p_secret,'')); pl public.location_players%rowtype; pr public.player_pairings%rowtype; v_session uuid;
begin
 select * into pl from public.location_players where secret_hash=v_hash;
 if found then
  if pl.revoked_at is not null then return jsonb_build_object('paired',false,'revoked',true,'server_now',now()); end if;
  if pl.last_seen_at is null or pl.last_seen_at<now()-interval '4 seconds' then
   update public.location_players set last_seen_at=now(),
    clock_offset_ms=case when p_clock_offset_ms between -86400000 and 86400000 then p_clock_offset_ms else clock_offset_ms end where id=pl.id;
  end if;
  select id into v_session from public.event_sessions where location_id=pl.location_id and status<>'ended';
  return jsonb_build_object('paired',true,'server_now',now(),
   'player',jsonb_build_object('id',pl.id,'name',pl.name,'role',pl.role,'calibration_ms',pl.calibration_ms),
   'location',cuego_private.location_branding(pl.location_id),
   'session',case when v_session is null then null else cuego_private.event_public_state(v_session) end);
 end if;
 select * into pr from public.player_pairings where secret_hash=v_hash and expires_at>now();
 if found then return jsonb_build_object('paired',false,'code',pr.code,'expires_at',pr.expires_at,'server_now',now()); end if;
 return jsonb_build_object('paired',false,'expired',true,'server_now',now());
end;
$$;

-- ---------------------------------------------------------------------------------------
-- Staff RPCs. Any member may host; owners/admins/managers author quizzes and manage screens.
create function public.host_overview(p_organisation_slug text,p_location_slug text default null)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare l public.locations%rowtype; v_role text; v_session uuid;
begin
 if (select auth.uid()) is null then raise exception 'Sign in first' using errcode='42501'; end if;
 select loc.* into l from public.locations loc join public.organisations o on o.id=loc.organisation_id
 where o.slug=p_organisation_slug and (loc.slug=p_location_slug or p_location_slug is null) order by loc.created_at limit 1;
 v_role=cuego_private.member_role(l.organisation_id);
 if l.id is null or v_role is null then raise exception 'You do not have access to this venue' using errcode='42501'; end if;
 select id into v_session from public.event_sessions where location_id=l.id and status<>'ended';
 return jsonb_build_object('role',v_role,'location',cuego_private.location_branding(l.id),'server_now',now(),
  'quizzes',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'title',q.title,'updated_at',q.updated_at,
    'question_count',(select count(*) from public.quiz_questions x where x.quiz_id=q.id)) order by q.updated_at desc)
    from public.quizzes q where q.organisation_id=l.organisation_id),'[]'::jsonb),
  'session',case when v_session is null then null else public.host_session_state(v_session) end,
  'players',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'role',p.role,'calibration_ms',p.calibration_ms,
    'clock_offset_ms',p.clock_offset_ms,'last_seen_at',p.last_seen_at,'online',coalesce(p.last_seen_at>now()-interval '15 seconds',false)) order by p.role,p.name)
    from public.location_players p where p.location_id=l.id and p.revoked_at is null),'[]'::jsonb));
end;
$$;
create function public.host_session_state(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare s public.event_sessions%rowtype; v_out jsonb;
begin
 select * into s from public.event_sessions where id=p_session_id;
 if not found or cuego_private.member_role(s.organisation_id) is null or not public.is_location_member(s.location_id) then
  raise exception 'You do not have access to this event' using errcode='42501'; end if;
 v_out=cuego_private.event_public_state(s.id);
 if s.phase in ('question','reveal','leaderboard') then
  v_out=v_out||jsonb_build_object('correct_index',(select correct_index from public.quiz_questions where quiz_id=s.quiz_id and position=s.question_index));
 end if;
 return v_out||jsonb_build_object('server_now',now(),
  'participants',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'team',p.team_name,'score',p.score,
   'online',p.last_seen_at>now()-interval '30 seconds') order by p.joined_at) from public.session_participants p where p.session_id=s.id),'[]'::jsonb));
end;
$$;
create function public.get_quiz(p_quiz_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare q public.quizzes%rowtype;
begin
 select * into q from public.quizzes where id=p_quiz_id;
 if not found or cuego_private.member_role(q.organisation_id) is null then raise exception 'Quiz not found' using errcode='42501'; end if;
 return jsonb_build_object('id',q.id,'title',q.title,'questions',coalesce((select jsonb_agg(jsonb_build_object('prompt',x.prompt,'choices',x.choices,
  'correct_index',x.correct_index,'time_limit_seconds',x.time_limit_seconds,'points',x.points) order by x.position)
  from public.quiz_questions x where x.quiz_id=q.id),'[]'::jsonb));
end;
$$;
create function public.save_quiz(p_organisation_slug text,p_quiz_id uuid,p_title text,p_questions jsonb)
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_org uuid; v_quiz uuid:=p_quiz_id; v_q jsonb; v_pos integer:=0; v_choices jsonb; v_choice jsonb;
begin
 select id into v_org from public.organisations where slug=p_organisation_slug;
 if v_org is null or coalesce(cuego_private.member_role(v_org),'') not in ('owner','admin','manager') then raise exception 'Manager access required' using errcode='42501'; end if;
 if length(trim(coalesce(p_title,''))) not between 2 and 80 then raise exception 'Give the quiz a title'; end if;
 if jsonb_typeof(p_questions)<>'array' or jsonb_array_length(p_questions) not between 1 and 50 then raise exception 'Add between 1 and 50 questions'; end if;
 if v_quiz is not null then
  perform 1 from public.quizzes where id=v_quiz and organisation_id=v_org for update;
  if not found then raise exception 'Quiz not found'; end if;
  if exists(select 1 from public.event_sessions where quiz_id=v_quiz and status<>'ended') then raise exception 'This quiz is running; end the event before editing it'; end if;
  update public.quizzes set title=trim(p_title),updated_at=now() where id=v_quiz;
  delete from public.quiz_questions where quiz_id=v_quiz;
 else
  insert into public.quizzes(organisation_id,title,created_by) values(v_org,trim(p_title),(select auth.uid())) returning id into v_quiz;
 end if;
 for v_q in select value from jsonb_array_elements(p_questions) loop
  v_choices='[]'::jsonb;
  if jsonb_typeof(v_q->'choices')<>'array' then raise exception 'Question % needs answers',v_pos+1; end if;
  for v_choice in select value from jsonb_array_elements(v_q->'choices') loop
   if jsonb_typeof(v_choice)<>'string' or length(trim(v_choice#>>'{}')) not between 1 and 120 then raise exception 'Question % has an empty or long answer',v_pos+1; end if;
   v_choices=v_choices||jsonb_build_array(trim(v_choice#>>'{}'));
  end loop;
  if jsonb_array_length(v_choices) not between 2 and 4 then raise exception 'Question % needs 2 to 4 answers',v_pos+1; end if;
  if coalesce((v_q->>'correct_index')::integer,-1) not between 0 and jsonb_array_length(v_choices)-1 then raise exception 'Choose the correct answer for question %',v_pos+1; end if;
  if length(trim(coalesce(v_q->>'prompt',''))) not between 3 and 300 then raise exception 'Question % needs wording',v_pos+1; end if;
  insert into public.quiz_questions(quiz_id,position,prompt,choices,correct_index,time_limit_seconds,points)
  values(v_quiz,v_pos,trim(v_q->>'prompt'),v_choices,(v_q->>'correct_index')::integer,
   coalesce((v_q->>'time_limit_seconds')::integer,20),coalesce((v_q->>'points')::integer,100));
  v_pos=v_pos+1;
 end loop;
 return v_quiz;
end;
$$;
create function public.delete_quiz(p_quiz_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_org uuid;
begin
 select organisation_id into v_org from public.quizzes where id=p_quiz_id;
 if v_org is null or coalesce(cuego_private.member_role(v_org),'') not in ('owner','admin','manager') then raise exception 'Manager access required' using errcode='42501'; end if;
 if exists(select 1 from public.event_sessions where quiz_id=p_quiz_id) then raise exception 'This quiz has been played; it is kept for the event history'; end if;
 delete from public.quizzes where id=p_quiz_id;
end;
$$;
create function public.start_event_session(p_location_id uuid,p_mode text,p_quiz_id uuid,p_title text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare l public.locations%rowtype; q public.quizzes%rowtype; v_id uuid;
begin
 select * into l from public.locations where id=p_location_id;
 if not found or cuego_private.member_role(l.organisation_id) is null then raise exception 'You do not have access to this venue' using errcode='42501'; end if;
 if p_mode<>'quiz' then raise exception 'Only quizzes are available so far'; end if;
 select * into q from public.quizzes where id=p_quiz_id and organisation_id=l.organisation_id;
 if not found then raise exception 'Choose a quiz'; end if;
 if not exists(select 1 from public.quiz_questions where quiz_id=q.id) then raise exception 'Add questions to this quiz first'; end if;
 -- An event left open for 12 hours without a step is treated as abandoned and closed.
 update public.event_sessions set status='ended',phase='final',phase_ends_at=null,ended_at=now(),state_version=state_version+1
  where location_id=l.id and status<>'ended' and phase_started_at<now()-interval '12 hours';
 if exists(select 1 from public.event_sessions where location_id=l.id and status<>'ended') then raise exception 'An event is already running at this venue'; end if;
 insert into public.event_sessions(organisation_id,location_id,mode,title,join_code,quiz_id,created_by)
 values(l.organisation_id,l.id,'quiz',coalesce(nullif(trim(p_title),''),q.title),cuego_private.random_join_code(),q.id,(select auth.uid())) returning id into v_id;
 return v_id;
end;
$$;
-- Host transitions are versioned so two staff phones cannot double-advance the quiz.
create function public.host_control(p_session_id uuid,p_action text,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare s public.event_sessions%rowtype; v_count integer; v_limit integer; v_next integer;
begin
 select * into s from public.event_sessions where id=p_session_id for update;
 if not found or cuego_private.member_role(s.organisation_id) is null then raise exception 'You do not have access to this event' using errcode='42501'; end if;
 if s.status='ended' then raise exception 'This event has finished'; end if;
 if p_expected_version is distinct from s.state_version then raise exception 'Another host changed the quiz; refreshing' using errcode='40001'; end if;
 select count(*) into v_count from public.quiz_questions where quiz_id=s.quiz_id;
 if p_action='end' then
  update public.event_sessions set status='ended',phase='final',phase_ends_at=null,phase_started_at=now(),ended_at=now(),state_version=state_version+1 where id=s.id;
 elsif (p_action='start' and s.phase='lobby') or (p_action='next' and s.phase in ('reveal','leaderboard')) then
  v_next=s.question_index+1;
  if v_next>=v_count then
   update public.event_sessions set phase='final',phase_ends_at=null,phase_started_at=now(),state_version=state_version+1 where id=s.id;
  else
   select time_limit_seconds into v_limit from public.quiz_questions where quiz_id=s.quiz_id and position=v_next;
   -- A short lead-in lets every screen preload and align before the countdown starts.
   update public.event_sessions set status='live',started_at=coalesce(started_at,now()),phase='question',question_index=v_next,
    phase_started_at=now()+interval '3 seconds',phase_ends_at=now()+interval '3 seconds'+make_interval(secs=>v_limit),state_version=state_version+1 where id=s.id;
  end if;
 elsif p_action='reveal' and s.phase='question' then
  update public.session_participants p set score=coalesce((select sum(a.points_awarded) from public.quiz_answers a where a.participant_id=p.id),0) where p.session_id=s.id;
  update public.event_sessions set phase='reveal',phase_ends_at=null,phase_started_at=now(),state_version=state_version+1 where id=s.id;
 elsif p_action='leaderboard' and s.phase='reveal' then
  update public.event_sessions set phase='leaderboard',phase_started_at=now(),state_version=state_version+1 where id=s.id;
 else
  raise exception 'That step is not available now';
 end if;
 return public.host_session_state(s.id);
end;
$$;
create function public.remove_participant(p_participant_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_org uuid;
begin
 select s.organisation_id into v_org from public.session_participants p join public.event_sessions s on s.id=p.session_id where p.id=p_participant_id;
 if v_org is null or cuego_private.member_role(v_org) is null then raise exception 'You do not have access to this event' using errcode='42501'; end if;
 delete from public.session_participants where id=p_participant_id;
end;
$$;
create function public.approve_screen_pairing(p_location_id uuid,p_code text,p_name text,p_role text default 'silent')
returns uuid language plpgsql security definer set search_path=''
as $$
declare l public.locations%rowtype; pr public.player_pairings%rowtype; v_id uuid;
begin
 select * into l from public.locations where id=p_location_id;
 if not found or coalesce(cuego_private.member_role(l.organisation_id),'') not in ('owner','admin','manager') then raise exception 'Manager access required' using errcode='42501'; end if;
 if p_role not in ('main','silent') then raise exception 'Invalid screen role'; end if;
 if length(trim(coalesce(p_name,''))) not between 1 and 40 then raise exception 'Name the screen, for example Bar TV'; end if;
 select * into pr from public.player_pairings where code=trim(p_code) and expires_at>now() for update;
 if not found then raise exception 'That code is not valid; check the screen and try again'; end if;
 if (select count(*) from public.location_players where location_id=l.id and revoked_at is null)>=20 then raise exception 'This venue already has 20 screens'; end if;
 if p_role='main' then update public.location_players set role='silent' where location_id=l.id and role='main' and revoked_at is null; end if;
 insert into public.location_players(organisation_id,location_id,name,role,secret_hash,paired_by)
 values(l.organisation_id,l.id,trim(p_name),p_role,pr.secret_hash,(select auth.uid())) returning id into v_id;
 delete from public.player_pairings where id=pr.id;
 return v_id;
end;
$$;
-- Promoting a screen to main atomically demotes the previous main (controlled replacement).
create function public.update_screen(p_player_id uuid,p_name text,p_role text,p_calibration_ms integer)
returns void language plpgsql security definer set search_path=''
as $$
declare pl public.location_players%rowtype;
begin
 select * into pl from public.location_players where id=p_player_id and revoked_at is null for update;
 if not found or coalesce(cuego_private.member_role(pl.organisation_id),'') not in ('owner','admin','manager') then raise exception 'Manager access required' using errcode='42501'; end if;
 if p_role not in ('main','silent') then raise exception 'Invalid screen role'; end if;
 if length(trim(coalesce(p_name,''))) not between 1 and 40 then raise exception 'Name the screen'; end if;
 if p_calibration_ms not between -2000 and 2000 then raise exception 'Timing adjustment must be within two seconds'; end if;
 if p_role='main' and pl.role<>'main' then
  update public.location_players set role='silent' where location_id=pl.location_id and role='main' and revoked_at is null;
 end if;
 update public.location_players set name=trim(p_name),role=p_role,calibration_ms=p_calibration_ms where id=pl.id;
end;
$$;
create function public.revoke_screen(p_player_id uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare v_org uuid;
begin
 select organisation_id into v_org from public.location_players where id=p_player_id and revoked_at is null;
 if v_org is null or coalesce(cuego_private.member_role(v_org),'') not in ('owner','admin','manager') then raise exception 'Manager access required' using errcode='42501'; end if;
 update public.location_players set revoked_at=now(),role='silent' where id=p_player_id;
end;
$$;

-- Explicit grants: Supabase grants EXECUTE to anon by default, so revoke and re-grant narrowly.
do $grants$
declare f record;
begin
 for f in select p.oid::regprocedure sig,p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
  ('find_event_session','join_event_session','get_event_state','submit_quiz_answer','request_screen_pairing','screen_poll',
   'host_overview','host_session_state','get_quiz','save_quiz','delete_quiz','start_event_session','host_control',
   'remove_participant','approve_screen_pairing','update_screen','revoke_screen') loop
  execute format('revoke all on function %s from public,anon,authenticated',f.sig);
  if f.proname in ('find_event_session','join_event_session','get_event_state','submit_quiz_answer','request_screen_pairing','screen_poll') then
   execute format('grant execute on function %s to anon,authenticated',f.sig);
  else
   execute format('grant execute on function %s to authenticated',f.sig);
  end if;
 end loop;
end;
$grants$;
