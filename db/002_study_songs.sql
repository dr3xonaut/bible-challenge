-- Study time: a list of recommended YouTube songs that only the board's owner can change.
-- The first person to join an empty board is its owner.
alter table private.members add column is_owner boolean not null default false;

create table private.songs (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('video', 'playlist')),
  yt_id      text not null check (yt_id ~ case kind when 'video' then '^[A-Za-z0-9_-]{11}$' else '^[A-Za-z0-9_-]{12,64}$' end),
  title      text not null check (char_length(title) between 1 and 100),
  created_at timestamptz not null default now(),
  unique (kind, yt_id)
);
alter table private.songs enable row level security;
revoke all on private.songs from public, anon, authenticated;

create or replace function public.join_board(p_invite text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_secret text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_max int;
  v_count int;
begin
  -- the row lock makes joins take turns, so the member limit and the single owner hold
  select max_members into v_max from private.settings where invite_code = p_invite for update;
  if v_max is null then raise exception 'bad_invite'; end if;
  select count(*) into v_count from private.members;
  if v_count >= v_max then raise exception 'board_full'; end if;
  insert into private.members (name, secret_hash, is_owner)
    values (private.clean_name(p_name), private.hash(v_secret), v_count = 0);
  return v_secret;
exception when unique_violation then raise exception 'name_taken';
end $$;

create or replace function public.get_board(p_secret text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := private.member_id(p_secret);
begin
  return jsonb_build_object(
    'me', v_me,
    'owner', (select is_owner from private.members where id = v_me),
    'invite', (select invite_code from private.settings),
    'songs', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'yt', s.yt_id, 'title', s.title)
      order by s.created_at, s.id), '[]'::jsonb) from private.songs s),
    'members', (
      select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'weeks', coalesce((
        select jsonb_object_agg(w.week, w.counts) from (
          select t.week, jsonb_object_agg(t.kind, t.count) as counts
          from private.ticks t where t.member_id = m.id group by t.week) w), '{}'::jsonb))
        order by m.created_at)
      from private.members m));
end $$;

create function private.require_owner(p_secret text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not (select is_owner from private.members where id = private.member_id(p_secret)) then
    raise exception 'owner_only'; end if;
end $$;

create function public.add_song(p_secret text, p_kind text, p_yt text, p_title text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(p_secret);
  if (select count(*) from private.songs) >= 50 then raise exception 'too_many_songs'; end if;
  insert into private.songs (kind, yt_id, title) values (p_kind, p_yt, btrim(p_title));
exception
  when unique_violation then raise exception 'song_exists';
  when check_violation or not_null_violation then raise exception 'bad_song';
end $$;

create function public.remove_song(p_secret text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_owner(p_secret);
  delete from private.songs where id = p_id;
end $$;

revoke all on function private.require_owner(text), public.add_song(text,text,text,text), public.remove_song(text,uuid)
  from public, anon, authenticated;
grant execute on function public.add_song(text,text,text,text), public.remove_song(text,uuid) to anon;
