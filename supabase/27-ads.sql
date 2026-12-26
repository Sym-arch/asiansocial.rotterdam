-- =========================================================
-- 27 — 広告（イベントページ上部のバナーと、ホームのポップアップ）
-- Supabase の SQL Editor に全部貼り付けて実行してください。書き換え不要です。
--
-- 来場者はテーブルを直接読めません。下の関数だけを通します。
-- 数えるのは「日ごとの表示回数とクリック回数」だけで、人の情報は残しません。
-- =========================================================

-- 1. 広告。読み書きできるのは運営だけ
create table if not exists ads (
  id         uuid primary key default gen_random_uuid(),
  advertiser text not null,
  slot       text not null check (slot in ('banner', 'popup')),
  image      text not null,
  link       text not null check (link ~* '^https?://'),
  start_date date,
  end_date   date,
  fee_memo   text,
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
alter table ads enable row level security;
drop policy if exists ads_admin on ads;
create policy ads_admin on ads for all to authenticated using (is_admin()) with check (is_admin());

-- 2. 日ごとの集計
create table if not exists ad_stats (
  ad_id  uuid not null references ads(id) on delete cascade,
  day    date not null,
  views  int not null default 0,
  clicks int not null default 0,
  primary key (ad_id, day)
);
alter table ad_stats enable row level security;
drop policy if exists ad_stats_admin on ad_stats;
create policy ad_stats_admin on ad_stats for select to authenticated using (is_admin());

-- 3. 次に出す広告。掲載期間中のもののうち、今日の表示が一番少ないものを返すので、
--    何社あっても表示回数がほぼ均等になります
create or replace function public.next_ad(p_slot text)
returns table (id uuid, advertiser text, image text, link text)
language sql volatile security definer set search_path = public as $$
  select a.id, a.advertiser, a.image, a.link
    from ads a
    left join ad_stats s
      on s.ad_id = a.id and s.day = (now() at time zone 'Europe/Amsterdam')::date
   where a.slot = p_slot and a.active
     and (a.start_date is null or a.start_date <= (now() at time zone 'Europe/Amsterdam')::date)
     and (a.end_date   is null or a.end_date   >= (now() at time zone 'Europe/Amsterdam')::date)
   order by coalesce(s.views, 0), random()
   limit 1;
$$;

-- 4. 表示とクリックを1つ数えます。掲載中の広告だけが対象です
create or replace function public.ad_hit(p_ad uuid, p_kind text)
returns void
language sql security definer set search_path = public as $$
  insert into ad_stats as s (ad_id, day, views, clicks)
  select a.id, (now() at time zone 'Europe/Amsterdam')::date,
         (p_kind = 'view')::int, (p_kind = 'click')::int
    from ads a
   where a.id = p_ad and a.active and p_kind in ('view', 'click')
     and (a.start_date is null or a.start_date <= (now() at time zone 'Europe/Amsterdam')::date)
     and (a.end_date   is null or a.end_date   >= (now() at time zone 'Europe/Amsterdam')::date)
  on conflict (ad_id, day)
  do update set views = s.views + excluded.views, clicks = s.clicks + excluded.clicks;
$$;

-- 5. 管理画面の合計
create or replace function public.ad_totals()
returns table (ad_id uuid, views bigint, clicks bigint)
language sql stable security definer set search_path = public as $$
  select s.ad_id, sum(s.views), sum(s.clicks) from ad_stats s where is_admin() group by s.ad_id;
$$;

revoke execute on function public.next_ad(text), public.ad_hit(uuid, text), public.ad_totals() from public;
grant execute on function public.next_ad(text), public.ad_hit(uuid, text) to anon, authenticated;
revoke execute on function public.ad_totals() from anon;
grant execute on function public.ad_totals() to authenticated;
