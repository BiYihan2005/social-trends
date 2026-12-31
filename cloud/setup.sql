-- Run this in the SQL Editor of a NEW Supabase project used only for this site.
-- Before running: turn off public sign-ups, then add one user, yourself.
-- That user becomes the first admin. Colleagues join later through invite links.
-- Running it again is safe: it never adds members or changes roles by itself.
-- No passwords or API keys belong in this script.
begin;

-- One row per member. Campaigns stay with the member who created them.
create table if not exists public.st_workspaces (
  owner uuid primary key references auth.users(id) on delete cascade,
  enabled boolean not null default true,
  rev bigint not null default 0,
  workspace jsonb not null default '{"campaigns":[]}'::jsonb,
  due bigint,
  ai_after bigint not null default 0,
  updated_at timestamptz not null default now()
);

-- One row for the whole site: shared API keys (encrypted) and the monthly limit.
create table if not exists public.st_team (
  id smallint primary key default 1 check (id = 1),
  rev bigint not null default 0,
  secrets jsonb not null default '{}'::jsonb,
  monthly_cap integer default 3000 check (monthly_cap between 1 and 1000000),
  month text not null default '',
  used integer not null default 0
);

create table if not exists public.st_members (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  email text not null,
  role text not null check (role in ('admin','editor','viewer')),
  active boolean not null default true,
  session_hash text,
  session_until bigint not null default 0,
  created_at timestamptz not null default now()
);

-- Only a hash of each link is stored. The link itself is shown once.
create table if not exists public.st_invites (
  token_hash text primary key,
  kind text not null check (kind in ('join','reset')),
  role text check (role in ('admin','editor','viewer')),
  member uuid references public.st_members(id) on delete cascade,
  allow text not null default '',
  created_by uuid not null references public.st_members(id) on delete cascade,
  created_at bigint not null,
  expires_at bigint not null,
  used_at bigint
);

create table if not exists public.st_log (
  id bigint generated always as identity primary key,
  at bigint not null,
  name text not null,
  action text not null,
  detail text not null default ''
);

create table if not exists public.st_attempts (
  key text primary key,
  fails integer not null,
  until bigint not null
);

create index if not exists st_due on public.st_workspaces(due) where enabled and due is not null;

-- Count a login attempt before checking the password. False means wait.
create or replace function public.st_try(p_key text, p_limit integer, p_now bigint, p_window bigint)
returns boolean language plpgsql set search_path = '' as $$
declare n integer;
begin
  delete from public.st_attempts where until < p_now;
  insert into public.st_attempts as a (key, fails, until) values (p_key, 1, p_now + p_window)
  on conflict (key) do update set fails = a.fails + 1
  returning a.fails into n;
  return n <= p_limit;
end $$;

-- Reserve a few paid requests: check the monthly limit, save the reservation and
-- count them in a single transaction. The first line removes the older version.
drop function if exists public.st_commit(uuid,bigint,jsonb,bigint);
create or replace function public.st_commit(p_owner uuid, p_rev bigint, p_workspace jsonb, p_due bigint, p_count integer default 1)
returns text language plpgsql set search_path = '' as $$
declare
  t public.st_team%rowtype;
  this_month text := to_char(now() at time zone 'Asia/Shanghai', 'YYYY-MM');
  spent integer;
begin
  if p_count is null or p_count < 1 or p_count > 50 then return 'cap'; end if;
  select * into t from public.st_team where id = 1 for update;
  if not found then return 'cap'; end if;
  spent := case when t.month = this_month then t.used else 0 end;
  if t.monthly_cap is not null and spent + p_count > t.monthly_cap then return 'cap'; end if;
  update public.st_workspaces set workspace = p_workspace, due = p_due, rev = rev + 1, updated_at = now()
    where owner = p_owner and rev = p_rev and enabled;
  if not found then return 'stale'; end if;
  update public.st_team set month = this_month, used = spent + p_count where id = 1;
  return 'ok';
end $$;

-- Campaigns other members chose to share. Private ones never leave the database.
create or replace function public.st_shared(p_me uuid, p_full boolean)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('owner', w.owner, 'rev', w.rev, 'name', m.name,
    'campaigns', case when p_full then (
      select jsonb_agg(c.item) from jsonb_array_elements(w.workspace->'campaigns') as c(item)
      where c.item->'shared' = 'true'::jsonb) else '[]'::jsonb end) order by w.owner), '[]'::jsonb)
  from public.st_workspaces w join public.st_members m on m.id = w.owner
  where w.enabled and w.owner <> p_me and w.workspace @> '{"campaigns":[{"shared":true}]}'::jsonb
$$;

-- Change a member. The lock keeps two admins from removing each other at once.
create or replace function public.st_member(p_actor uuid, p_id uuid, p_role text, p_active boolean)
returns text language plpgsql set search_path = '' as $$
begin
  perform 1 from public.st_team where id = 1 for update;
  if not exists (select 1 from public.st_members where id = p_actor and role = 'admin' and active) then
    return 'role';
  end if;
  if p_actor = p_id then return 'self'; end if;
  update public.st_members set role = p_role, active = p_active,
    session_hash = case when p_active then session_hash end where id = p_id;
  if not found then return 'invalid'; end if;
  if not p_active or p_role <> 'admin' then
    delete from public.st_invites where used_at is null and (created_by = p_id or (member = p_id and not p_active));
  end if;
  return 'ok';
end $$;

-- Browsers never talk to these tables. Only the site's own backend may.
do $$
declare t text;
begin
  foreach t in array array['st_workspaces','st_team','st_members','st_invites','st_log','st_attempts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;
revoke all on function public.st_try(text,integer,bigint,bigint), public.st_commit(uuid,bigint,jsonb,bigint,integer),
  public.st_shared(uuid,boolean), public.st_member(uuid,uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.st_try(text,integer,bigint,bigint), public.st_commit(uuid,bigint,jsonb,bigint,integer),
  public.st_shared(uuid,boolean), public.st_member(uuid,uuid,text,boolean) to service_role;

insert into public.st_team(id) values (1) on conflict (id) do nothing;
-- First run only. The earliest confirmed user is the admin, any others are editors.
insert into public.st_members(id, name, email, role)
select id, split_part(email, '@', 1), lower(email),
  case when row_number() over (order by created_at, id) = 1 then 'admin' else 'editor' end
from auth.users
where email_confirmed_at is not null and email is not null
  and not exists (select 1 from public.st_members);
insert into public.st_workspaces(owner) select id from public.st_members on conflict (owner) do nothing;
commit;

notify pgrst, 'reload schema';
-- Check this list. You should be the admin, and you should know everyone in it.
select email, role, active from public.st_members order by created_at, role;
