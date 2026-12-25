-- =========================================================
-- 26 — 受付できるのは「今日」と「明日」の回だけ
-- Supabase の SQL Editor に全部貼り付けて実行してください（25 のあと）。
--
-- 運営も担当者も同じです。過ぎた回は選べません。
-- 日付の切り替わりはオランダ時間の朝6時です。カウントダウンのように
-- 0時をまたぐ回でも、そのまま受付を続けられます。
-- =========================================================
create or replace function public.can_door(p_event text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from events e,
           lateral (select ((now() at time zone 'Europe/Amsterdam') - interval '6 hours')::date as today) d
     where e.id = p_event
       and e.date between d.today and d.today + 1
       and (is_admin() or exists (
             select 1 from event_staff s where s.event_id = e.id and s.user_id = auth.uid()))
  );
$$;
