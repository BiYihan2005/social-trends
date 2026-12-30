-- In a NEW dedicated Supabase project, turn off public sign-ups first.
-- Add and confirm the members in Authentication, then run this in SQL Editor.
-- No passwords or API keys belong in this script.
begin;
create table if not exists public.st_workspaces (
  owner uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  rev bigint not null default 0,
  session_hash text,
  session_until bigint not null default 0,
  secrets jsonb not null default '{}'::jsonb,
  workspace jsonb not null default '{"campaigns":[]}'::jsonb,
  due bigint,
  ai_after bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.st_workspaces enable row level security;
revoke all on public.st_workspaces from public, anon, authenticated;
grant select, insert, update, delete on public.st_workspaces to service_role;
create index if not exists st_due on public.st_workspaces(due) where enabled and due is not null;
-- Only confirmed users present at setup. Review the member list before running.
insert into public.st_workspaces(owner)
select id from auth.users where email_confirmed_at is not null and email is not null
on conflict (owner) do nothing;
commit;
select count(*) as enabled_members from public.st_workspaces where enabled;
