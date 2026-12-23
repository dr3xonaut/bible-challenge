-- Bible Challenge. Tables live in a schema the web API does not expose;
-- the browser can only call the five functions at the bottom.
create schema if not exists private;
revoke all on schema private from public;

create table private.settings (
  only_row    boolean primary key default true check (only_row),
  invite_code text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  max_members int  not null default 200
);
insert into private.settings default values;

create table private.members (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 40),
  secret_hash text not null unique,           -- only the hash of a personal key is stored
  created_at  timestamptz not null default now()
);
create unique index members_name_key on private.members (lower(name));

create table private.challenges (kind text primary key, max_count int not null);
insert into private.challenges values ('read',7),('verse',1),('fast',7),('pray',14),('share',7);

create table private.ticks (
  member_id uuid not null references private.members on delete cascade,
  week      date not null check (extract(isodow from week) = 1),
  kind      text not null references private.challenges,
  count     int  not null check (count >= 0),
  primary key (member_id, week, kind)
);

alter table private.settings   enable row level security;
alter table private.members    enable row level security;
alter table private.challenges enable row level security;
alter table private.ticks      enable row level security;

create function private.hash(p text) returns text
language sql immutable set search_path = '' as
$$ select encode(sha256(convert_to(p, 'UTF8')), 'hex') $$;

create function private.member_id(p_secret text) returns uuid
language plpgsql stable set search_path = '' as $$
declare v uuid;
begin
  select id into v from private.members where secret_hash = private.hash(p_secret);
  if v is null then raise exception 'unknown_member'; end if;
  return v;
end $$;

create function private.clean_name(p text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := btrim(regexp_replace(coalesce(p, ''), '[[:space:][:cntrl:]]+', ' ', 'g'));
begin
  if char_length(v) not between 1 and 40 then raise exception 'bad_name'; end if;
  return v;
end $$;

-- Join with the invite code. Returns the personal key once.
create function public.join_board(p_invite text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_max int;
begin
  -- the row lock makes joins take turns, so the member limit holds
  select max_members into v_max from private.settings where invite_code = p_invite for update;
  if v_max is null then raise exception 'bad_invite'; end if;
  if (select count(*) from private.members) >= v_max then raise exception 'board_full'; end if;
  insert into private.members (name, secret_hash)
    values (private.clean_name(p_name), private.hash(v_secret));
  return v_secret;
exception when unique_violation then raise exception 'name_taken';
end $$;

create function public.get_board(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.member_id(p_secret);
begin
  return jsonb_build_object(
    'me', v_me,
    'invite', (select invite_code from private.settings),
    'members', (
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'weeks', coalesce((
        select jsonb_object_agg(w.week, w.counts) from (
          select t.week, jsonb_object_agg(t.kind, t.count) as counts
          from private.ticks t where t.member_id = m.id group by t.week) w), '{}'::jsonb))
        order by m.created_at)
      from private.members m));
end $$;

-- Sets one of the caller's own counts, for the current week only.
-- "Current" covers every timezone, from UTC-12 to UTC+14.
create function public.set_tick(p_secret text, p_week date, p_kind text, p_count int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_me uuid := private.member_id(p_secret);
  v_utc timestamp := now() at time zone 'utc';
begin
  if p_week is null or p_week not in (
    date_trunc('week', v_utc - interval '12 hours')::date,
    date_trunc('week', v_utc + interval '14 hours')::date) then raise exception 'bad_week'; end if;
  if not exists (select 1 from private.challenges
                 where kind = p_kind and p_count between 0 and max_count) then
    raise exception 'bad_count'; end if;
  insert into private.ticks values (v_me, p_week, p_kind, p_count)
    on conflict (member_id, week, kind) do update set count = excluded.count;
end $$;

create function public.rename_me(p_secret text, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update private.members set name = private.clean_name(p_name) where id = private.member_id(p_secret);
exception when unique_violation then raise exception 'name_taken';
end $$;

create function public.leave_board(p_secret text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from private.members where id = private.member_id(p_secret);
end $$;

revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function public.join_board(text,text), public.get_board(text),
  public.set_tick(text,date,text,int), public.rename_me(text,text), public.leave_board(text)
  from public, anon, authenticated;
grant execute on function public.join_board(text,text), public.get_board(text),
  public.set_tick(text,date,text,int), public.rename_me(text,text), public.leave_board(text)
  to anon;
