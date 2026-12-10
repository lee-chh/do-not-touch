-- 기기 상태 갱신(upsert)에 필요한 읽기 허용 + 중복 없이 넣는 서버 함수(전시 맥이 호출)
create policy "mac read devices" on public.devices for select to anon using (true);
-- 중복 없이 넣는 서버 함수 두 개(전시 맥이 1분마다 호출). 2026-11-26에 Supabase에 적용한 정의 그대로.

create or replace function public.ingest_events(rows jsonb) returns int
language sql security definer set search_path = public as $$
  with ins as (
    insert into public.events (uid, device, ms, at, type, visit, room, dur, data)
    select r->>'uid', coalesce(r->>'device','exhibit-mac'), coalesce((r->>'ms')::bigint,0), (r->>'at')::timestamptz,
           coalesce(r->>'type','?'), (r->>'visit')::int, r->>'room', (r->>'dur')::real, coalesce(r->'data','{}')
    from jsonb_array_elements(rows) r
    on conflict (uid) do nothing returning 1)
  select count(*)::int from ins;
$$;

create or replace function public.ingest_guestbook(rows jsonb) returns int
language sql security definer set search_path = public as $$
  with ins as (
    insert into public.guestbook (uid, device, at, name, message, visited)
    select r->>'uid', coalesce(r->>'device','exhibit-mac'), (r->>'at')::timestamptz, left(r->>'name',40), left(r->>'message',600),
           coalesce(array(select jsonb_array_elements_text(r->'visited')), '{}')
    from jsonb_array_elements(rows) r
    on conflict (uid) do nothing returning 1)
  select count(*)::int from ins;
$$;

revoke all on function public.ingest_events(jsonb), public.ingest_guestbook(jsonb) from public;
grant execute on function public.ingest_events(jsonb), public.ingest_guestbook(jsonb) to anon;
