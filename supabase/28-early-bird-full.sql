-- =========================================================
-- 28 — 枚数で締め切ったアーリーバードを、画面にも知らせる
-- Supabase の SQL Editor に全部貼り付けて実行してください。
--
-- 返すのは「枚数の上限に達した回の id」だけです。売れた枚数や残りは返しません。
-- 決済の金額は api/checkout.mjs が別に判定しています。
-- =========================================================
create or replace function public.early_bird_full()
returns setof text language sql stable security definer set search_path = public as $$
  select e.id::text from events e
   where e.early_bird and e.early_bird_limit is not null
     and (select coalesce(sum(coalesce(o.quantity, 1)), 0) from orders o
           where o.event_id = e.id and o.status = 'paid') >= e.early_bird_limit;
$$;
grant execute on function public.early_bird_full() to anon, authenticated;
