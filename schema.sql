-- Daylog database setup. Paste all of this into Supabase > SQL Editor and press Run.
-- It is safe to run more than once: it never deletes your data.

create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 40),
  color smallint not null check (color between 1 and 8),
  weekly_goal_minutes integer check (weekly_goal_minutes between 1 and 10080),
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  unique (user_id, name),
  unique (id, user_id)
);

create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  category_id uuid not null,
  title text not null default '' check (char_length(title) <= 120),
  start_at timestamptz not null,
  end_at timestamptz,                       -- empty while the timer is running
  focus smallint check (focus between 1 and 5),
  note text not null default '' check (char_length(note) <= 2000),
  created_at timestamptz not null default now(),
  check (end_at is null or end_at > start_at),
  -- an entry can only use a category that belongs to the same person
  foreign key (category_id, user_id) references public.categories (id, user_id)
);

create index if not exists entries_user_start on public.entries (user_id, start_at);
create index if not exists entries_category on public.entries (category_id, user_id);
-- only one timer can run at a time
create unique index if not exists entries_one_running on public.entries (user_id) where end_at is null;

-- Row Level Security: each signed-in person can reach only their own rows.
alter table public.categories enable row level security;
alter table public.entries enable row level security;

revoke all on public.categories, public.entries from anon, authenticated;
grant select, insert, update, delete on public.categories, public.entries to authenticated;

drop policy if exists "own categories" on public.categories;
create policy "own categories" on public.categories for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "own entries" on public.entries;
create policy "own entries" on public.entries for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
