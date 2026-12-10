-- 「만지지 마시오」 콘솔: 관람 기록·방명록·기기 상태
-- 쓰기: 전시 맥(anon 키 + 기기 토큰 없이 insert만), 읽기: 로그인한 작가만

create table if not exists public.events (
  uid      text primary key,            -- device + ms + type + 줄 번호 해시(중복 업로드 방지)
  device   text not null default 'exhibit-mac',
  ms       bigint not null,             -- 기기 시각(ms)
  at       timestamptz not null,        -- 한국 시간 기준 기록 시각
  type     text not null,
  visit    int,
  room     text,                        -- room_enter/room_exit 의 id
  dur      real,                        -- 머문 시간(초)
  data     jsonb not null default '{}'  -- 원본 한 줄 전체
);
create index if not exists events_at_idx on public.events (at);
create index if not exists events_type_idx on public.events (type);

create table if not exists public.guestbook (
  uid     text primary key,
  device  text not null default 'exhibit-mac',
  at      timestamptz not null,
  name    text,
  message text,
  visited text[] default '{}'
);

create table if not exists public.devices (
  device    text primary key,
  last_seen timestamptz not null,
  state     jsonb not null default '{}'     -- 마지막 alive 신호
);

alter table public.events    enable row level security;
alter table public.guestbook enable row level security;
alter table public.devices   enable row level security;

-- 전시 맥: 넣기만 가능(읽기·지우기 불가)
create policy "mac insert events"    on public.events    for insert to anon with check (true);
create policy "mac insert guestbook" on public.guestbook for insert to anon with check (true);
create policy "mac upsert devices"   on public.devices   for insert to anon with check (true);
create policy "mac update devices"   on public.devices   for update to anon using (true) with check (true);

-- 작가: 로그인한 사용자만 읽기
create policy "owner read events"    on public.events    for select to authenticated using (true);
create policy "owner read guestbook" on public.guestbook for select to authenticated using (true);
create policy "owner read devices"   on public.devices   for select to authenticated using (true);
