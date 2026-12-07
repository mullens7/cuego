-- Karaoke queue and order-throttle checks. Run as postgres; every change is rolled back.
begin;
create temp table cuego_checks(name text,result text);
grant select,insert on cuego_checks to anon,authenticated;
select set_config('cuego.test.admin',(select m.user_id::text from public.organisation_members m join public.organisations o on o.id=m.organisation_id where o.slug='thevictoryinn' and m.role in ('owner','admin') limit 1),true);
select set_config('cuego.test.location',(select l.id::text from public.locations l join public.organisations o on o.id=l.organisation_id where o.slug='thevictoryinn' limit 1),true);
select set_config('cuego.test.g1',gen_random_uuid()::text,true);
select set_config('cuego.test.g2',gen_random_uuid()::text,true);
-- Close anything already running at the example venue inside this transaction only.
update public.event_sessions set status='ended' where location_id=current_setting('cuego.test.location')::uuid and status<>'ended';

select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select set_config('cuego.test.session',public.start_event_session(current_setting('cuego.test.location')::uuid,'karaoke',null,null)::text,true);
reset role;

set local role anon;
insert into pg_temp.cuego_checks select 'karaoke_findable',(public.find_event_session(null,'thevictoryinn',null)->>'mode');
select set_config('cuego.test.r1',public.request_karaoke_song(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.g1')::uuid,'Sam','Dancing Queen','ABBA')::text,true);
select set_config('cuego.test.r2',public.request_karaoke_song(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.g1')::uuid,'Sam','Valerie','')::text,true);
select set_config('cuego.test.r3',public.request_karaoke_song(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.g2')::uuid,'Alex','Wonderwall','Oasis')::text,true);
do $c$ begin
 begin perform public.request_karaoke_song(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.g1')::uuid,'Sam','Third','x'); raise exception 'third song allowed';
 exception when raise_exception then if sqlerrm<>'You already have two songs in the queue' then raise; end if;
  insert into pg_temp.cuego_checks values('two_song_limit','true'); end;
 begin perform public.cancel_karaoke_request(current_setting('cuego.test.r3')::uuid,current_setting('cuego.test.g1')::uuid); raise exception 'cancelled someone else';
 exception when raise_exception then insert into pg_temp.cuego_checks values('cannot_cancel_others','true'); end;
 begin perform public.karaoke_control(current_setting('cuego.test.session')::uuid,'next',null); raise exception 'anon controlled';
 exception when insufficient_privilege then insert into pg_temp.cuego_checks values('anon_control_denied','true'); end;
 begin perform 1 from public.karaoke_requests; raise exception 'anon read queue table';
 exception when insufficient_privilege then insert into pg_temp.cuego_checks values('anon_table_denied','true'); end;
end $c$;
insert into pg_temp.cuego_checks select 'guest_sees_position',(select string_agg(x->>'ahead',',') from jsonb_array_elements(public.get_event_state(current_setting('cuego.test.session')::uuid,current_setting('cuego.test.g2')::uuid)->'me'->'requests') x);
insert into pg_temp.cuego_checks select 'state_has_no_tokens',(public.get_event_state(current_setting('cuego.test.session')::uuid)::text not like '%token%')::text;
reset role;

select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select public.karaoke_control(current_setting('cuego.test.session')::uuid,'up',current_setting('cuego.test.r3')::uuid);
select public.karaoke_control(current_setting('cuego.test.session')::uuid,'up',current_setting('cuego.test.r3')::uuid);
select public.karaoke_control(current_setting('cuego.test.session')::uuid,'next',null);
insert into pg_temp.cuego_checks select 'reorder_then_next',public.get_event_state(current_setting('cuego.test.session')::uuid)->'now_singing'->>'singer';
select public.karaoke_control(current_setting('cuego.test.session')::uuid,'start',current_setting('cuego.test.r2')::uuid);
reset role;
insert into pg_temp.cuego_checks select 'start_finishes_previous',(select string_agg(singer_name||':'||song_title||':'||status,',' order by position) from public.karaoke_requests where session_id=current_setting('cuego.test.session')::uuid);
set local role authenticated;
do $c$ begin
 begin perform public.host_control(current_setting('cuego.test.session')::uuid,'start',(select state_version from public.event_sessions where id=current_setting('cuego.test.session')::uuid)); raise exception 'quiz step on karaoke';
 exception when raise_exception then insert into pg_temp.cuego_checks values('quiz_steps_rejected','true'); end;
end $c$;
reset role;
-- An unrelated user cannot run another venue's karaoke.
select set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
set local role authenticated;
do $c$ begin
 begin perform public.karaoke_control(current_setting('cuego.test.session')::uuid,'next',null); raise exception 'outsider controlled';
 exception when insufficient_privilege then insert into pg_temp.cuego_checks values('outsider_control_denied','true'); end;
end $c$;
reset role;
select set_config('request.jwt.claim.sub',current_setting('cuego.test.admin'),true);
set local role authenticated;
select public.host_control(current_setting('cuego.test.session')::uuid,'end',(select state_version from public.event_sessions where id=current_setting('cuego.test.session')::uuid));
reset role;
insert into pg_temp.cuego_checks select 'end_closes_queue',(select count(*)::text from public.karaoke_requests where session_id=current_setting('cuego.test.session')::uuid and status in ('queued','singing'));
reset role;

-- Order throttle: the ninth order from one table inside ten minutes is refused.
select set_config('cuego.test.table',(select id::text from public.venue_tables where venue_id=current_setting('cuego.test.location')::uuid and label='3'),true);
select set_config('cuego.test.item',(select id::text from public.menu_items where venue_id=current_setting('cuego.test.location')::uuid and name='Coca-Cola'),true);
set local role anon;
do $c$ declare i integer; begin
 for i in 1..8 loop
  perform public.place_demo_order(current_setting('cuego.test.location')::uuid,current_setting('cuego.test.table')::uuid,gen_random_uuid(),jsonb_build_array(jsonb_build_object('item_id',current_setting('cuego.test.item'),'quantity',1)),'','throttle test');
 end loop;
 begin perform public.place_demo_order(current_setting('cuego.test.location')::uuid,current_setting('cuego.test.table')::uuid,gen_random_uuid(),jsonb_build_array(jsonb_build_object('item_id',current_setting('cuego.test.item'),'quantity',1)),'','throttle test'); raise exception 'ninth order allowed';
 exception when raise_exception then if sqlerrm not like 'This table has placed several orders%' then raise; end if;
  insert into pg_temp.cuego_checks values('table_order_throttle','true'); end;
end $c$;
reset role;

do $assert$
begin
 if exists(
  select 1 from (values ('karaoke_findable','karaoke'),('two_song_limit','true'),('cannot_cancel_others','true'),
  ('anon_control_denied','true'),('anon_table_denied','true'),('guest_sees_position','2'),('state_has_no_tokens','true'),
  ('reorder_then_next','Alex'),('start_finishes_previous','Alex:Wonderwall:done,Sam:Dancing Queen:queued,Sam:Valerie:singing'),
  ('quiz_steps_rejected','true'),('outsider_control_denied','true'),('end_closes_queue','0'),('table_order_throttle','true')) expected(name,result)
  left join pg_temp.cuego_checks actual using(name)
  where actual.result is distinct from expected.result
 ) then raise exception 'Cuego karaoke checks failed: %',(select string_agg(name||'='||coalesce(result,'∅'),', ') from pg_temp.cuego_checks); end if;
end $assert$;
select * from pg_temp.cuego_checks;
rollback;
