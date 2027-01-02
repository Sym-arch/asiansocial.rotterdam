-- =========================================================
-- 31 — 偽の注文と予約を作れないようにする
-- Supabase の SQL Editor に全部貼り付けて実行してください（25 のあと）。何度流しても壊れません。
--
-- チケットは 25 で塞ぎました。残っていたのは次の2つです。
--   注文 … 誰でも、いくらの「支払い済み」でも書けた（売上や早割の枚数がずれます）
--   予約 … 有料の回にも、支払わずに名簿へ名前を足せた
-- 画面から作れるのは無料の回の0円分だけにします。有料分はサーバーが作ります。
-- =========================================================
drop policy if exists "anyone insert orders" on orders;
create policy "anyone insert orders" on orders
  for insert to anon, authenticated with check (
    status = 'paid' and total_cents = 0 and unit_price_cents = 0 and discount_cents = 0
    and stripe_checkout_session_id is null and stripe_payment_intent_id is null
    and quantity >= 1
    and can_issue_free(event_id, id)
  );

drop policy if exists "anyone insert rsvps" on rsvps;
create policy "anyone insert rsvps" on rsvps
  for insert to anon, authenticated with check (
    exists (select 1 from events e
             where e.id = rsvps.event_id
               and coalesce(e.price_cents, 0) = 0
               and not coalesce(e.registration_closed, false))
  );
