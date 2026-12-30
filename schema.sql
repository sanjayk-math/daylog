-- Daylog database setup. Paste all of this into Supabase > SQL Editor and press Run.
-- It is safe to run more than once: it never deletes your data.

create table if not exists public.habits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  position integer not null default 0,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

-- one box in the grid. state: 1 = done, 2 = not done, 3 = partly done. An empty box has no row.
create table if not exists public.habit_marks (
  habit_id uuid not null,
  day date not null,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  state smallint not null check (state between 1 and 3),
  primary key (habit_id, day),
  -- a mark can only belong to a habit owned by the same person
  foreign key (habit_id, user_id) references public.habits (id, user_id) on delete cascade
);

create table if not exists public.weekly_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  target smallint not null check (target between 1 and 7),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table if not exists public.weekly_counts (
  goal_id uuid not null,
  week_start date not null check (extract(isodow from week_start) = 1),   -- always a Monday
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  count smallint not null check (count between 0 and 7),
  primary key (goal_id, week_start),
  foreign key (goal_id, user_id) references public.weekly_goals (id, user_id) on delete cascade
);

create table if not exists public.day_numbers (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day date not null,
  sleep_hours numeric(4,2) check (sleep_hours between 0 and 24),
  deep_work_minutes smallint check (deep_work_minutes between 0 and 1440),
  primary key (user_id, day)
);

create table if not exists public.tracker_settings (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  start_day date not null,
  length_days smallint not null default 180 check (length_days between 1 and 1000)
);

create index if not exists habit_marks_user on public.habit_marks (user_id, day);
create index if not exists habit_marks_habit on public.habit_marks (habit_id, user_id);
create index if not exists weekly_counts_user on public.weekly_counts (user_id);
create index if not exists weekly_counts_goal on public.weekly_counts (goal_id, user_id);

-- Row Level Security: each signed-in person can reach only their own rows.
alter table public.habits enable row level security;
alter table public.habit_marks enable row level security;
alter table public.weekly_goals enable row level security;
alter table public.weekly_counts enable row level security;
alter table public.day_numbers enable row level security;
alter table public.tracker_settings enable row level security;

revoke all on public.habits, public.habit_marks, public.weekly_goals, public.weekly_counts, public.day_numbers, public.tracker_settings from anon, authenticated;
grant select, insert, update, delete on public.habits, public.habit_marks, public.weekly_goals, public.weekly_counts, public.day_numbers, public.tracker_settings to authenticated;

drop policy if exists "own habits" on public.habits;
create policy "own habits" on public.habits for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own habit marks" on public.habit_marks;
create policy "own habit marks" on public.habit_marks for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own weekly goals" on public.weekly_goals;
create policy "own weekly goals" on public.weekly_goals for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own weekly counts" on public.weekly_counts;
create policy "own weekly counts" on public.weekly_counts for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own day numbers" on public.day_numbers;
create policy "own day numbers" on public.day_numbers for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists "own settings" on public.tracker_settings;
create policy "own settings" on public.tracker_settings for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
