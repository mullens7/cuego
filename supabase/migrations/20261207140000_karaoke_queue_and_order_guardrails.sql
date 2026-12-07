-- 1. Ordering guardrails: a database-level throttle so one table (or a script) cannot flood a
--    venue with orders. Applies to every order path because it runs on insert.
-- 2. Karaoke sign-up queue on the shared event-session foundation. It manages who sings next
--    alongside the venue's own karaoke system; Cuego supplies no tracks, lyrics or playback.

-- ---------------------------------------------------------------------------------------
create index if not exists orders_table_recent_idx on public.orders(table_id,created_at desc);
create function cuego_private.limit_order_rate()
returns trigger language plpgsql security definer set search_path=''
as $$
begin
 if (select count(*) from public.orders where table_id=new.table_id and created_at>now()-interval '10 minutes')>=8 then
  raise exception 'This table has placed several orders in the last few minutes. Please ask a member of staff.';
 end if;
 if (select count(*) from public.orders where venue_id=new.venue_id and created_at>now()-interval '5 minutes')>=150 then
  raise exception 'The venue is very busy right now. Please try again in a moment or ask a member of staff.';
 end if;
 return new;
end;
$$;
revoke all on function cuego_private.limit_order_rate() from public,anon,authenticated;
create trigger orders_rate_limit before insert on public.orders for each row execute function cuego_private.limit_order_rate();

-- ---------------------------------------------------------------------------------------
create table public.karaoke_requests (
 id uuid primary key default gen_random_uuid(),
 session_id uuid not null references public.event_sessions(id) on delete cascade,
 token_hash text not null,
 singer_name text not null check(length(trim(singer_name)) between 1 and 40),
 song_title text not null check(length(trim(song_title)) between 1 and 100),
 artist text not null default '' check(length(artist)<=80),
 status text not null default 'queued' check(status in ('queued','singing','done','skipped')),
 position double precision not null,
 created_at timestamptz not null default now(),
 started_at timestamptz,
 finished_at timestamptz
);
create index karaoke_requests_queue_idx on public.karaoke_requests(session_id,status,position);
create index karaoke_requests_token_idx on public.karaoke_requests(session_id,token_hash);
create unique index karaoke_requests_one_singing_idx on public.karaoke_requests(session_id) where status='singing';
alter table public.karaoke_requests enable row level security;
revoke all on public.karaoke_requests from public,anon,authenticated;

-- Public queue view: singer names and songs only; never tokens.
create function cuego_private.karaoke_public_state(p_session_id uuid)
returns jsonb language sql stable security definer set search_path=''
as $$
 select jsonb_build_object(
  'now_singing',(select jsonb_build_object('singer',r.singer_name,'song',r.song_title,'artist',r.artist,'started_at',r.started_at)
    from public.karaoke_requests r where r.session_id=p_session_id and r.status='singing'),
  'up_next',coalesce((select jsonb_agg(jsonb_build_object('singer',x.singer_name,'song',x.song_title,'artist',x.artist) order by x.position)
    from (select * from public.karaoke_requests r where r.session_id=p_session_id and r.status='queued' order by r.position limit 8) x),'[]'::jsonb),
  'queue_length',(select count(*) from public.karaoke_requests r where r.session_id=p_session_id and r.status='queued'));
$$;
revoke all on function cuego_private.karaoke_public_state(uuid) from public,anon,authenticated;

create or replace function cuego_private.event_public_state(p_session_id uuid)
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
 if s.mode='karaoke' then return v_out||cuego_private.karaoke_public_state(s.id); end if;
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

-- Guests see their own karaoke requests and queue positions alongside the shared state.
create or replace function public.get_event_state(p_session_id uuid,p_guest_token uuid default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare v_state jsonb; p public.session_participants%rowtype; a public.quiz_answers%rowtype; v_me jsonb:=null; v_rank integer; v_hash text;
begin
 v_state=cuego_private.event_public_state(p_session_id);
 if v_state is null then return null; end if;
 if p_guest_token is not null then
  v_hash=cuego_private.token_hash(p_guest_token::text);
  if v_state->>'mode'='karaoke' then
   v_me=jsonb_build_object('requests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'singer',r.singer_name,'song',r.song_title,'artist',r.artist,'status',r.status,
     'ahead',case when r.status='queued' then (select count(*) from public.karaoke_requests o where o.session_id=r.session_id and o.status='queued' and o.position<r.position) end) order by r.created_at)
     from public.karaoke_requests r where r.session_id=p_session_id and r.token_hash=v_hash and (r.status in ('queued','singing') or r.finished_at>now()-interval '30 minutes')),'[]'::jsonb));
  else
   select * into p from public.session_participants where session_id=p_session_id and token_hash=v_hash;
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
 end if;
 return v_state||jsonb_build_object('me',v_me,'server_now',now(),'location',cuego_private.location_branding((select location_id from public.event_sessions where id=p_session_id)));
end;
$$;

create or replace function public.host_session_state(p_session_id uuid)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare s public.event_sessions%rowtype; v_out jsonb;
begin
 select * into s from public.event_sessions where id=p_session_id;
 if not found or cuego_private.member_role(s.organisation_id) is null or not public.is_location_member(s.location_id) then
  raise exception 'You do not have access to this event' using errcode='42501'; end if;
 v_out=cuego_private.event_public_state(s.id);
 if s.mode='karaoke' then
  return v_out||jsonb_build_object('server_now',now(),'queue',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'singer',r.singer_name,'song',r.song_title,
   'artist',r.artist,'status',r.status,'created_at',r.created_at) order by case r.status when 'singing' then 0 else 1 end,r.position)
   from public.karaoke_requests r where r.session_id=s.id and r.status in ('queued','singing')),'[]'::jsonb),
   'sung_count',(select count(*) from public.karaoke_requests r where r.session_id=s.id and r.status='done'));
 end if;
 if s.phase in ('question','reveal','leaderboard') then
  v_out=v_out||jsonb_build_object('correct_index',(select correct_index from public.quiz_questions where quiz_id=s.quiz_id and position=s.question_index));
 end if;
 return v_out||jsonb_build_object('server_now',now(),
  'participants',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'team',p.team_name,'score',p.score,
   'online',p.last_seen_at>now()-interval '30 seconds') order by p.joined_at) from public.session_participants p where p.session_id=s.id),'[]'::jsonb));
end;
$$;

create or replace function public.start_event_session(p_location_id uuid,p_mode text,p_quiz_id uuid,p_title text default null)
returns uuid language plpgsql security definer set search_path=''
as $$
declare l public.locations%rowtype; q public.quizzes%rowtype; v_id uuid;
begin
 select * into l from public.locations where id=p_location_id;
 if not found or cuego_private.member_role(l.organisation_id) is null then raise exception 'You do not have access to this venue' using errcode='42501'; end if;
 if p_mode not in ('quiz','karaoke') then raise exception 'That event type is not available yet'; end if;
 if p_mode='quiz' then
  select * into q from public.quizzes where id=p_quiz_id and organisation_id=l.organisation_id;
  if not found then raise exception 'Choose a quiz'; end if;
  if not exists(select 1 from public.quiz_questions where quiz_id=q.id) then raise exception 'Add questions to this quiz first'; end if;
 end if;
 -- An event left open for 12 hours without a step is treated as abandoned and closed.
 update public.event_sessions set status='ended',phase='final',phase_ends_at=null,ended_at=now(),state_version=state_version+1
  where location_id=l.id and status<>'ended' and phase_started_at<now()-interval '12 hours';
 if exists(select 1 from public.event_sessions where location_id=l.id and status<>'ended') then raise exception 'An event is already running at this venue'; end if;
 insert into public.event_sessions(organisation_id,location_id,mode,title,join_code,quiz_id,created_by,status,started_at)
 values(l.organisation_id,l.id,p_mode,coalesce(nullif(trim(p_title),''),case when p_mode='quiz' then q.title else 'Karaoke night' end),
  cuego_private.random_join_code(),case when p_mode='quiz' then q.id end,(select auth.uid()),
  case when p_mode='karaoke' then 'live' else 'lobby' end,case when p_mode='karaoke' then now() end) returning id into v_id;
 return v_id;
end;
$$;

-- Quiz steps stay quiz-only; any event can be ended.
create or replace function public.host_control(p_session_id uuid,p_action text,p_expected_version bigint)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare s public.event_sessions%rowtype; v_count integer; v_limit integer; v_next integer;
begin
 select * into s from public.event_sessions where id=p_session_id for update;
 if not found or cuego_private.member_role(s.organisation_id) is null then raise exception 'You do not have access to this event' using errcode='42501'; end if;
 if s.status='ended' then raise exception 'This event has finished'; end if;
 if p_expected_version is distinct from s.state_version then raise exception 'Another host changed the event; refreshing' using errcode='40001'; end if;
 if p_action='end' then
  update public.event_sessions set status='ended',phase='final',phase_ends_at=null,phase_started_at=now(),ended_at=now(),state_version=state_version+1 where id=s.id;
  update public.karaoke_requests set status=case when status='singing' then 'done' else 'skipped' end,finished_at=now() where session_id=s.id and status in ('queued','singing');
  return public.host_session_state(s.id);
 end if;
 if s.mode<>'quiz' then raise exception 'That step is not available now'; end if;
 select count(*) into v_count from public.quiz_questions where quiz_id=s.quiz_id;
 if (p_action='start' and s.phase='lobby') or (p_action='next' and s.phase in ('reveal','leaderboard')) then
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

-- Guests add up to two active songs; the queue is capped per event.
create function public.request_karaoke_song(p_session_id uuid,p_guest_token uuid,p_singer text,p_song text,p_artist text default '')
returns uuid language plpgsql security definer set search_path=''
as $$
declare v_hash text; v_id uuid; v_singer text:=regexp_replace(trim(coalesce(p_singer,'')),'\s+',' ','g');
 v_song text:=regexp_replace(trim(coalesce(p_song,'')),'\s+',' ','g'); v_artist text:=regexp_replace(trim(coalesce(p_artist,'')),'\s+',' ','g');
begin
 if p_guest_token is null then raise exception 'Invalid guest'; end if;
 perform 1 from public.event_sessions where id=p_session_id and mode='karaoke' and status<>'ended' for update;
 if not found then raise exception 'Karaoke sign-up is closed'; end if;
 if length(v_singer) not between 1 and 40 then raise exception 'Add the singer name (up to 40 characters)'; end if;
 if length(v_song) not between 1 and 100 then raise exception 'Add the song title (up to 100 characters)'; end if;
 if length(v_artist)>80 then raise exception 'The artist name is too long'; end if;
 v_hash=cuego_private.token_hash(p_guest_token::text);
 if (select count(*) from public.karaoke_requests where session_id=p_session_id and token_hash=v_hash and status in ('queued','singing'))>=2 then
  raise exception 'You already have two songs in the queue'; end if;
 if (select count(*) from public.karaoke_requests where session_id=p_session_id and status='queued')>=150 then raise exception 'The queue is full for tonight'; end if;
 insert into public.karaoke_requests(session_id,token_hash,singer_name,song_title,artist,position)
 values(p_session_id,v_hash,v_singer,v_song,v_artist,coalesce((select max(position) from public.karaoke_requests where session_id=p_session_id),0)+1) returning id into v_id;
 update public.event_sessions set state_version=state_version+1 where id=p_session_id;
 return v_id;
end;
$$;
create function public.cancel_karaoke_request(p_request_id uuid,p_guest_token uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare r public.karaoke_requests%rowtype;
begin
 select * into r from public.karaoke_requests where id=p_request_id and token_hash=cuego_private.token_hash(coalesce(p_guest_token::text,'')) for update;
 if not found or r.status<>'queued' then raise exception 'That song can no longer be cancelled'; end if;
 update public.karaoke_requests set status='skipped',finished_at=now() where id=r.id;
 update public.event_sessions set state_version=state_version+1 where id=r.session_id;
end;
$$;
-- Staff queue control: start a singer (finishing whoever was singing), finish, skip, reorder.
create function public.karaoke_control(p_session_id uuid,p_action text,p_request_id uuid default null)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare s public.event_sessions%rowtype; r public.karaoke_requests%rowtype; v_swap public.karaoke_requests%rowtype;
begin
 select * into s from public.event_sessions where id=p_session_id for update;
 if not found or cuego_private.member_role(s.organisation_id) is null then raise exception 'You do not have access to this event' using errcode='42501'; end if;
 if s.mode<>'karaoke' or s.status='ended' then raise exception 'Karaoke is not running'; end if;
 if p_request_id is not null then
  select * into r from public.karaoke_requests where id=p_request_id and session_id=s.id for update;
  if not found then raise exception 'That song is no longer in the queue'; end if;
 end if;
 if p_action='next' then
  select * into r from public.karaoke_requests where session_id=s.id and status='queued' order by position limit 1 for update;
  update public.karaoke_requests set status='done',finished_at=now() where session_id=s.id and status='singing';
  if r.id is not null then update public.karaoke_requests set status='singing',started_at=now() where id=r.id; end if;
 elsif p_action='start' and r.status='queued' then
  update public.karaoke_requests set status='done',finished_at=now() where session_id=s.id and status='singing';
  update public.karaoke_requests set status='singing',started_at=now() where id=r.id;
 elsif p_action='done' and r.status='singing' then
  update public.karaoke_requests set status='done',finished_at=now() where id=r.id;
 elsif p_action='skip' and r.status in ('queued','singing') then
  update public.karaoke_requests set status='skipped',finished_at=now() where id=r.id;
 elsif p_action in ('up','down') and r.status='queued' then
  select * into v_swap from public.karaoke_requests where session_id=s.id and status='queued'
   and (case when p_action='up' then position<r.position else position>r.position end)
   order by case when p_action='up' then -position else position end limit 1 for update;
  if v_swap.id is null then raise exception 'That song cannot move further'; end if;
  update public.karaoke_requests set position=v_swap.position where id=r.id;
  update public.karaoke_requests set position=r.position where id=v_swap.id;
 else
  raise exception 'That step is not available now';
 end if;
 update public.event_sessions set state_version=state_version+1,phase_started_at=now() where id=s.id;
 return public.host_session_state(s.id);
end;
$$;

do $grants$
declare f record;
begin
 for f in select p.oid::regprocedure sig,p.proname from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
  ('get_event_state','host_session_state','start_event_session','host_control','request_karaoke_song','cancel_karaoke_request','karaoke_control') loop
  execute format('revoke all on function %s from public,anon,authenticated',f.sig);
  if f.proname in ('get_event_state','request_karaoke_song','cancel_karaoke_request') then
   execute format('grant execute on function %s to anon,authenticated',f.sig);
  else
   execute format('grant execute on function %s to authenticated',f.sig);
  end if;
 end loop;
end;
$grants$;
revoke all on function cuego_private.event_public_state(uuid) from public,anon,authenticated;
