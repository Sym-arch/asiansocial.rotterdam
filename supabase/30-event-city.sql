-- =========================================================
-- 30 — イベントの都市（ロッテルダム／アムステルダム）
-- Supabase の SQL Editor に全部貼り付けて実行してください。何度流しても壊れません。
-- 今ある回は、会場名と住所から都市を入れます。どちらでもない回は空欄のままです。
-- =========================================================
alter table events add column if not exists city text;
alter table events drop constraint if exists events_city_check;
alter table events add  constraint events_city_check check (city is null or city in ('rotterdam', 'amsterdam'));

update events set city = 'amsterdam' where city is null and (coalesce(venue,'') || ' ' || coalesce(address,'')) ilike '%amsterdam%';
update events set city = 'rotterdam' where city is null and (coalesce(venue,'') || ' ' || coalesce(address,'')) ilike '%rotterdam%';
