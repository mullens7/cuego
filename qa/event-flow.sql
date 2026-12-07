-- Quiz/event-session checks. Run as postgres (Supabase SQL editor or a local replica).
-- Every change is rolled back. No account, email or message is created.
begin;
create temp table cuego_checks(name text,result text);
grant select,insert on cuego_checks to anon,authenticated;
select set_config('cuego.test.admin',(select m.user_id::text from public.organisation_members m join public.organisations o on o.id=m.organisation_id where o.slug='thevictoryinn' and m.role in ('owner','admin') limit 1),true);
select set_config('cuego.test.location',(select l.id::text from public.locations l join public.organisations o on o.id=l.organisation_id where o.slug='thevictoryinn' limit 1),true);
select set_config('cuego.test.guest1',gen_random_uuid()::text,true);
select set_config('cuego.test.guest2',gen_random_uuid()::text,true);

-- Anonymous visitors cannot read event tables directly.
set local role anon;
do $c$ begin
 begin perform 1 from public.quiz_questions; raise exception 'anon read quiz_questions';
 exception when insufficient_privilege then insert into pg_temp.cuego_checks values('anon_tables_denied','true'); end;
 begin perform public.host_overview('thevictoryinn'); raise exception 'anon hosted';
 exception when insufficient_privilege then insert into pg_temp.cuego_checks values('anon_host_denied','true'); end;
end $c$;
reset role;

-- An unrelated signed-in user cannot author or host.
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
set local role authenticated;
do $c$ begin
 begin perform public.host_overview('thevictoryinn'); raise exception 'outsider hosted';
 exception when insufficient_privilege then insert into pg_temp.cuego_checks values('outsider_host_denied','true'); end;
 begin perform public.save_quiz('thevictoryinn',null,'Hijack','[{"prompt":"Q?","choices":["a","b"],"correct_index":0}]'); raise exception 'outsider authored';
 exception when insufficient_privilege then insert into pg_temp.cuego_checks values('outsider_author_denied','true'); end;
end $c$;
insert into pg_temp.cuego_checks select 'outsider_quizzes_visible',count(*)::text from public.quizzes;
reset role;

-- Venue admin authors a quiz and starts an event.
select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select set_config('cuego.test.quiz',public.save_quiz('thevictoryinn',null,'QA quiz',$q$[
 {"prompt":"Which river flows past Hamble?","choices":["Hamble","Thames","Severn"],"correct_index":0,"time_limit_seconds":20,"points":100},
 {"prompt":"How many sides has a hexagon?","choices":["Five","Six"],"correct_index":1,"time_limit_seconds":10,"points":200}]$q$)::text,true);
select set_config('cuego.test.session',public.start_event_session(current_setting('cuego.test.location')::uuid,'quiz',current_setting('cuego.test.quiz')::uuid,null)::text,true);
do $c$ begin
 begin perform public.start_event_session(current_setting('cuego.test.location')::uuid,'quiz',current_setting('cuego.test.quiz')::uuid,null); raise exception 'second session';
 exception when raise_exception then if sqlerrm<>'An event is already running at this venue' then raise; end if;
  insert into pg_temp.cuego_checks values('one_active_session','true'); end;
end $c$;
reset role;

-- Guests find the event by venue and join with device tokens.
set local role anon;
insert into pg_temp.cuego_checks select 'guest_find_by_venue',(public.find_event_session(null,'thevictoryinn',null)->>'id'=current_setting('cuego.test.session'))::text;
select public.join_event_session(current_setting('cuego.test.session')::uuid,'The Quizzly Bears',current_setting('cuego.test.guest1')::uuid);
select public.join_event_session(current_setting('cuego.test.session')::uuid,'Team Two',current_setting('cuego.test.guest2')::uuid);
do $c$ begin
 begin perform public.join_event_session(current_setting('cuego.test.session')::uuid,'the quizzly bears',gen_random_uuid()); raise exception 'dup name';
 exception when raise_exception then if sqlerrm<>'That team name is taken' then raise; end if;
  insert into pg_temp.cuego_checks values('team_name_unique','true'); end;
end $c$;
reset role;

-- Host starts; the open question never exposes the answer.
select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select public.host_control(current_setting('cuego.test.session')::uuid,'start',1);
do $c$ begin
 begin perform public.host_control(current_setting('cuego.test.session')::uuid,'reveal',1); raise exception 'stale version accepted';
 exception when serialization_failure then insert into pg_temp.cuego_checks values('stale_host_rejected','true'); end;
end $c$;
reset role;
set local role anon;
do $c$ begin
 begin perform public.submit_quiz_answer(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.guest1')::uuid,0,0); raise exception 'early answer';
 exception when raise_exception then if sqlerrm not like 'Get ready%' then raise; end if;
  insert into pg_temp.cuego_checks values('lead_in_enforced','true'); end;
end $c$;
reset role;
update public.event_sessions set phase_started_at=now()-interval '1 second',phase_ends_at=now()+interval '9 seconds' where id=current_setting('cuego.test.session')::uuid;
set local role anon;
insert into pg_temp.cuego_checks select 'answer_hidden_while_open',(not (public.get_event_state(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.guest1')::uuid) ? 'correct_index'))::text;
select public.submit_quiz_answer(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.guest1')::uuid,0,0);
select public.submit_quiz_answer(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.guest2')::uuid,0,2);
do $c$ begin
 begin perform public.submit_quiz_answer(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.guest1')::uuid,0,1); raise exception 'changed answer';
 exception when raise_exception then if sqlerrm<>'Your answer is already locked in' then raise; end if;
  insert into pg_temp.cuego_checks values('answer_locked','true'); end;
 begin perform public.submit_quiz_answer(current_setting('cuego.test.session')::uuid,gen_random_uuid(),0,0); raise exception 'stranger answered';
 exception when raise_exception then if sqlerrm<>'Join the quiz first' then raise; end if;
  insert into pg_temp.cuego_checks values('unjoined_answer_denied','true'); end;
 begin perform public.submit_quiz_answer(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.guest1')::uuid,1,0); raise exception 'future question';
 exception when raise_exception then if sqlerrm<>'This question is closed' then raise; end if;
  insert into pg_temp.cuego_checks values('other_question_closed','true'); end;
end $c$;
insert into pg_temp.cuego_checks select 'answered_count',public.get_event_state(current_setting('cuego.test.session')::uuid)->>'answered_count';
reset role;

select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select public.host_control(current_setting('cuego.test.session')::uuid,'reveal',2);
reset role;
set local role anon;
select set_config('cuego.test.state',public.get_event_state(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.guest1')::uuid)::text,true);
insert into pg_temp.cuego_checks select 'reveal_correct_index',current_setting('cuego.test.state')::jsonb->>'correct_index';
insert into pg_temp.cuego_checks select 'reveal_counts',current_setting('cuego.test.state')::jsonb->>'choice_counts';
insert into pg_temp.cuego_checks select 'guest1_correct',current_setting('cuego.test.state')::jsonb->'me'->>'is_correct';
insert into pg_temp.cuego_checks select 'guest1_rank',current_setting('cuego.test.state')::jsonb->'me'->>'rank';
insert into pg_temp.cuego_checks select 'speed_bonus_scored',((current_setting('cuego.test.state')::jsonb->'me'->>'score')::integer between 101 and 150)::text;
reset role;

-- Venue screens: pair, poll, promote to main, revoke.
set local role anon;
select set_config('cuego.test.pair1',public.request_screen_pairing()::text,true);
select set_config('cuego.test.pair2',public.request_screen_pairing()::text,true);
insert into pg_temp.cuego_checks select 'unpaired_poll',public.screen_poll(current_setting('cuego.test.pair1')::jsonb->>'secret')->>'paired';
reset role;
select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select set_config('cuego.test.player1',public.approve_screen_pairing(current_setting('cuego.test.location')::uuid,current_setting('cuego.test.pair1')::jsonb->>'code','Main TV','main')::text,true);
select set_config('cuego.test.player2',public.approve_screen_pairing(current_setting('cuego.test.location')::uuid,current_setting('cuego.test.pair2')::jsonb->>'code','Bar TV','silent')::text,true);
do $c$ begin
 begin perform public.approve_screen_pairing(current_setting('cuego.test.location')::uuid,current_setting('cuego.test.pair2')::jsonb->>'code','Again','silent'); raise exception 'code reused';
 exception when raise_exception then if sqlerrm not like 'That code is not valid%' then raise; end if;
  insert into pg_temp.cuego_checks values('pair_code_single_use','true'); end;
end $c$;
select public.update_screen(current_setting('cuego.test.player2')::uuid,'Bar TV','main',120);
insert into pg_temp.cuego_checks select 'single_main_screen',(select string_agg(name||':'||role,',' order by name) from jsonb_to_recordset(public.host_overview('thevictoryinn')->'players') as x(name text,role text));
reset role;
set local role anon;
select set_config('cuego.test.poll',public.screen_poll(current_setting('cuego.test.pair2')::jsonb->>'secret',35)::text,true);
insert into pg_temp.cuego_checks select 'screen_sees_reveal',current_setting('cuego.test.poll')::jsonb->'session'->>'phase';
insert into pg_temp.cuego_checks select 'screen_role_calibration',(current_setting('cuego.test.poll')::jsonb->'player'->>'role')||':'||(current_setting('cuego.test.poll')::jsonb->'player'->>'calibration_ms');
reset role;
select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select public.revoke_screen(current_setting('cuego.test.player1')::uuid);
select public.host_control(current_setting('cuego.test.session')::uuid,'next',3);
select public.host_control(current_setting('cuego.test.session')::uuid,'end',4);
do $c$ begin
 begin perform public.delete_quiz(current_setting('cuego.test.quiz')::uuid); raise exception 'played quiz deleted';
 exception when raise_exception then insert into pg_temp.cuego_checks values('played_quiz_kept','true'); end;
end $c$;
reset role;
set local role anon;
insert into pg_temp.cuego_checks select 'revoked_screen',public.screen_poll(current_setting('cuego.test.pair1')::jsonb->>'secret')->>'revoked';
insert into pg_temp.cuego_checks select 'ended_not_findable',(public.find_event_session(null,'thevictoryinn',null) is null)::text;
reset role;

do $assert$
begin
 if exists(
  select 1 from (values ('anon_tables_denied','true'),('anon_host_denied','true'),('outsider_host_denied','true'),
  ('outsider_author_denied','true'),('outsider_quizzes_visible','0'),('one_active_session','true'),('guest_find_by_venue','true'),
  ('team_name_unique','true'),('stale_host_rejected','true'),('lead_in_enforced','true'),('answer_hidden_while_open','true'),
  ('answer_locked','true'),('unjoined_answer_denied','true'),('other_question_closed','true'),('answered_count','2'),
  ('reveal_correct_index','0'),('reveal_counts','[1, 0, 1]'),('guest1_correct','true'),('guest1_rank','1'),('speed_bonus_scored','true'),
  ('unpaired_poll','false'),('pair_code_single_use','true'),('single_main_screen','Bar TV:main,Main TV:silent'),
  ('screen_sees_reveal','reveal'),('screen_role_calibration','main:120'),('played_quiz_kept','true'),
  ('revoked_screen','true'),('ended_not_findable','true')) expected(name,result)
  left join pg_temp.cuego_checks actual using(name)
  where actual.result is distinct from expected.result
 ) then raise exception 'Cuego event checks failed: %',(select string_agg(name||'='||coalesce(result,'∅'),', ') from pg_temp.cuego_checks); end if;
end $assert$;
select * from pg_temp.cuego_checks;
rollback;
