-- =========================================================
-- 25 — 受付担当者（イベントごと）とQR受付
-- Supabase の SQL Editor に全部貼り付けて実行してください。書き換え不要です。
--
-- 担当者はテーブルを直接読めません。下の関数だけを通し、
-- 返すのは名前・人数・状態だけです（メールアドレスは渡しません）。
-- =========================================================

-- 1. 担当者。画面からは読み書きできず、追加はサーバー側（service_role）だけ
create table if not exists event_staff (
  event_id text not null,
  user_id  uuid not null references auth.users(id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (event_id, user_id)
);
alter table event_staff enable row level security;

-- 2. この回の受付をしてよいか。担当は開催日の翌日まで有効です
create or replace function public.can_door(p_event text)
returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or exists (
    select 1 from event_staff s
      join events e on e.id = s.event_id
     where s.event_id = p_event and s.user_id = auth.uid()
       and e.date >= (now() at time zone 'Europe/Amsterdam')::date - 1
  );
$$;

create or replace function public.my_door_events()
returns table (id text, title text, event_date date)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.date from events e
   where can_door(e.id) order by e.date desc;
$$;

create or replace function public.door_list(p_event text)
returns table (id text, holder_name text, quantity int, status text, checked_in_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.id, t.holder_name, t.quantity, t.status, t.checked_in_at
    from tickets t
   where t.event_id = p_event and can_door(p_event)
   order by t.holder_name, t.id;
$$;

create or replace function public.door_counts(p_event text)
returns table (people_in bigint, people_total bigint)
language sql stable security definer set search_path = public as $$
  select coalesce(sum(quantity) filter (where status = 'used'), 0),
         coalesce(sum(quantity) filter (where status <> 'void'), 0)
    from tickets where event_id = p_event and can_door(p_event);
$$;

-- 3. QRの読み取り。1文の update なので、2台で同時に読んでも片方しか通りません
create or replace function public.door_scan(p_event text, p_secret text)
returns table (result text, ticket_id text, holder text, qty int, at_time timestamptz)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare v tickets%rowtype;
begin
  if not can_door(p_event) then raise exception 'not_door_staff'; end if;

  update tickets
     set status = 'used', checked_in_at = now(), checked_in_by = auth.jwt() ->> 'email'
   where secret = p_secret and event_id = p_event and status = 'valid'
  returning * into v;

  if found then
    insert into ticket_history (ticket_id, action, by_email, detail)
    values (v.id, 'checked_in', auth.jwt() ->> 'email', '{"source":"qr"}'::jsonb);
    return query select 'ok'::text, v.id, v.holder_name, v.quantity, v.checked_in_at;
    return;
  end if;

  select * into v from tickets where secret = p_secret;
  if not found then
    return query select 'not_found'::text, null::text, null::text, null::int, null::timestamptz;
  elsif v.event_id is distinct from p_event then
    return query select 'wrong_event'::text, null::text, null::text, null::int, null::timestamptz;
  else
    return query select v.status, v.id, v.holder_name, v.quantity, v.checked_in_at;
  end if;
end $$;

-- 4. 名簿から手で通す／取り消す
create or replace function public.door_set(p_ticket text, p_in boolean)
returns void language plpgsql security definer set search_path = public as $$
declare v_event text;
begin
  select event_id into v_event from tickets where id = p_ticket;
  if v_event is null or not can_door(v_event) then raise exception 'not_door_staff'; end if;

  update tickets
     set status        = case when p_in then 'used' else 'valid' end,
         checked_in_at = case when p_in then now() end,
         checked_in_by = case when p_in then auth.jwt() ->> 'email' end
   where id = p_ticket and status = case when p_in then 'valid' else 'used' end;

  if found then
    insert into ticket_history (ticket_id, action, by_email, detail)
    values (p_ticket, case when p_in then 'checked_in' else 'undone' end,
            auth.jwt() ->> 'email', '{"source":"door"}'::jsonb);
  end if;
end $$;

-- 5. 担当者の一覧と解除（運営のみ）
create or replace function public.staff_list(p_event text)
returns table (user_id uuid, email text, name text)
language sql stable security definer set search_path = public as $$
  select s.user_id, u.email::text, p.name
    from event_staff s
    join auth.users u on u.id = s.user_id
    left join profiles p on p.id = s.user_id
   where s.event_id = p_event and is_admin()
   order by s.added_at;
$$;

create or replace function public.staff_remove(p_event text, p_user uuid)
returns void language sql security definer set search_path = public as $$
  delete from event_staff where event_id = p_event and user_id = p_user and is_admin();
$$;

revoke execute on function
  public.can_door(text), public.my_door_events(), public.door_list(text), public.door_counts(text),
  public.door_scan(text, text), public.door_set(text, boolean),
  public.staff_list(text), public.staff_remove(text, uuid)
  from public, anon;
grant execute on function
  public.can_door(text), public.my_door_events(), public.door_list(text), public.door_counts(text),
  public.door_scan(text, text), public.door_set(text, boolean),
  public.staff_list(text), public.staff_remove(text, uuid)
  to authenticated;

-- 6. 偽造チケットを塞ぐ
--    これまでは誰でも有効なチケットを登録できました。画面から作れるのは
--    「募集中の無料の回」の未入場チケットだけにします（有料分はサーバーが作ります）。
--    締切後でも、締切前に予約した人（rsvps に記録がある人）は
--    チケットを作れます。チケットの id は 't' + 予約の id です。
create or replace function public.can_issue_free(p_event text, p_ticket text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from events e
     where e.id = p_event
       and coalesce(e.price_cents, 0) = 0
       and (not e.registration_closed or exists (
             select 1 from rsvps r where r.id = substr(p_ticket, 2) and r.event_id = p_event))
  );
$$;
grant execute on function public.can_issue_free(text, text) to anon, authenticated;

drop policy if exists "anyone insert tickets" on tickets;
create policy "anyone insert tickets" on tickets
  for insert to anon, authenticated with check (
    status = 'valid' and checked_in_at is null and checked_in_by is null
    and quantity >= 1
    and can_issue_free(event_id, id)
  );

-- 来場者が自分で消し込む古い関数は使っていないので、閉じます
revoke execute on function public.check_in_ticket(text) from public, anon, authenticated;

-- =========================================================
-- 実行後の確認：有料の回なのに支払いの記録が無いチケット（0件が正常）
--
--   select t.id, t.event_title, t.holder_name, t.created_at
--     from tickets t
--     join events e on e.id = t.event_id and e.price_cents > 0
--     left join orders o on o.id = t.order_id
--    where o.stripe_checkout_session_id is null and t.status <> 'void';
-- =========================================================
