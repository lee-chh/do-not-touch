-- owner@example.com 자리에 콘솔에 로그인할 작가 계정의 이메일을 넣는다.
-- 기록·방명록·기기 상태 읽기를 작가 계정 하나로 제한
drop policy if exists "owner read events" on public.events;
drop policy if exists "owner read guestbook" on public.guestbook;
drop policy if exists "owner read devices" on public.devices;
create policy "owner read events" on public.events for select to authenticated using ((auth.jwt() ->> 'email') = 'owner@example.com');
create policy "owner read guestbook" on public.guestbook for select to authenticated using ((auth.jwt() ->> 'email') = 'owner@example.com');
create policy "owner read devices" on public.devices for select to authenticated using ((auth.jwt() ->> 'email') = 'owner@example.com');
