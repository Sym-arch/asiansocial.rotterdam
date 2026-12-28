-- =========================================================
-- 29 — アンケート（回答と会員のひも付け、集計、抽選）
-- Supabase の SQL Editor に全部貼り付けて実行してください。何度流しても壊れません。
--
-- 回答の表は、誰も直接は読めません。下の関数だけを通します。
--   回答する人 … 自分の回答を送る／自分のを読む
--   運営       … 全員の回答を読む／当選者を抽選する
-- =========================================================

-- 住んでいる街の選択肢を増やします（18 の制約を置き換え）
alter table profiles drop constraint if exists profiles_city_check;
alter table profiles add  constraint profiles_city_check check (
  city is null or city in ('rotterdam', 'amsterdam', 'delft', 'the-hague', 'utrecht', 'eindhoven', 'other-nl', 'abroad')
);

create table if not exists survey_responses (
  survey     text not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  answers    jsonb not null,
  source     text,
  won        boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (survey, user_id)
);
alter table survey_responses enable row level security;
revoke all on survey_responses from anon, authenticated;

-- 回答を送ります。締め切りはここで守ります（画面の表示は飾りです）
create or replace function public.survey_submit(
  p_survey text, p_answers jsonb, p_source text,
  p_nationality text, p_city text, p_birthdate date)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_survey <> '2027-01' then raise exception 'Unknown survey'; end if;
  if now() >= timestamp '2027-02-01 00:00' at time zone 'Europe/Amsterdam' then
    raise exception 'This survey has closed';
  end if;
  if pg_column_size(p_answers) > 8000 then raise exception 'Answer too long'; end if;

  insert into survey_responses (survey, user_id, answers, source)
  values (p_survey, auth.uid(), p_answers, left(p_source, 40))
  on conflict (survey, user_id)
  do update set answers = excluded.answers, updated_at = now();

  update profiles
     set nationality = p_nationality, city = p_city, birthdate = p_birthdate
   where id = auth.uid();
end;
$$;

-- 自分の回答（未回答なら null）
create or replace function public.survey_mine(p_survey text)
returns jsonb
language sql stable security definer set search_path = public as $$
  select answers from survey_responses where survey = p_survey and user_id = auth.uid();
$$;

-- 運営用：全員の回答
create or replace function public.survey_rows(p_survey text)
returns table (user_id uuid, email text, name text, nationality text, city text,
               birthdate date, answers jsonb, source text, won boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Organisers only'; end if;
  return query
    select r.user_id, p.email::text, p.name::text, p.nationality, p.city,
           p.birthdate, r.answers, r.source, r.won, r.created_at
      from survey_responses r
      left join profiles p on p.id = r.user_id
     where r.survey = p_survey
     order by r.created_at desc;
end;
$$;

-- 運営用：抽選。当選者がすでに決まっていれば、何度押しても引き直しません。
-- 運営メンバー自身の回答は対象から外します
create or replace function public.survey_draw(p_survey text, p_count int)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'Organisers only'; end if;
  update survey_responses set won = true
   where survey = p_survey and user_id in (
     select r.user_id from survey_responses r
      where r.survey = p_survey and not r.won
        and not exists (select 1 from admins a where a.user_id = r.user_id)
      order by random()
      limit greatest(0, p_count - (select count(*) from survey_responses w
                                    where w.survey = p_survey and w.won)));
end;
$$;

revoke execute on function
  public.survey_submit(text, jsonb, text, text, text, date), public.survey_mine(text),
  public.survey_rows(text), public.survey_draw(text, int) from public, anon;
grant execute on function
  public.survey_submit(text, jsonb, text, text, text, date), public.survey_mine(text),
  public.survey_rows(text), public.survey_draw(text, int) to authenticated;
