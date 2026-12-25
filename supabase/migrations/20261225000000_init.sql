-- TrashTrack on Supabase: tables, security rules and functions.
-- Replaces the Users / Events / Members / Pickups tabs and most of backend/Code.gs.
--
-- How access works:
--   * The app can only READ tables, and Row Level Security (RLS) limits which rows it sees.
--   * Every WRITE goes through a function below, which checks who is calling first.
--   * submit_pickup / attach_photo can only be called by our own server code (service_role).
--   * Functions reply { ok: true, ... } or { ok: false, error, code }, like the old Apps Script.

create schema if not exists private; -- not reachable through the API

-- ---------------------------------------------------------------------------
-- Text helpers
-- ---------------------------------------------------------------------------
-- Removes control characters, and leading = + - @ so an exported CSV can't contain formulas.
create function private.clean_text(p text, p_max int default 60) returns text
language sql immutable set search_path = '' as $$
  select btrim(left(regexp_replace(btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:]]+', ' ', 'g')), '^[=+@[:space:]-]+', ''), p_max))
$$;

-- A name that is safe to show other people: never a full email address.
create function private.display_name(p_name text, p_email text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(
    nullif(private.clean_text(split_part(p_name, '@', 1)), ''),
    nullif(private.clean_text(split_part(p_email, '@', 1)), ''),
    'Member')
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  email      text not null,
  name       text not null check (char_length(name) between 1 and 60),
  blocked    boolean not null default false,
  created_at timestamptz not null default now()
);

-- Who can review pickups. Rows are added only from the Supabase dashboard.
create table public.admins (
  user_id  uuid primary key references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now()
);

create table public.events (
  code       text primary key check (code ~ '^[A-Z0-9]{4,8}$'),
  name       text not null check (char_length(name) between 1 and 80),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.event_members (
  event_code text not null references public.events (code) on delete cascade,
  user_id    uuid not null references public.profiles (id) on delete cascade,
  joined_at  timestamptz not null default now(),
  primary key (event_code, user_id)
);
create index event_members_user on public.event_members (user_id);

create table public.pickups (
  id          text primary key check (char_length(id) between 1 and 64 and id ~ '^[A-Za-z0-9_-]+$'),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  type        text not null check (type in ('plastic', 'paper', 'glass', 'metal', 'general')),
  weight      numeric(4, 1) not null check (weight > 0 and weight <= 500),
  logged_at   timestamptz not null,               -- from the phone
  received_at timestamptz not null default now(), -- from the server; upload limits use this one
  taken_at    timestamptz,                        -- from the photo, null if unknown
  photo_hash  text check (photo_hash ~ '^[0-9a-f]{16}$'),
  photo_path  text,                               -- null until the photo is stored
  flags       text[] not null default '{}',
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'broken')),
  reason      text not null default '' check (char_length(reason) <= 500),
  reviewed_at timestamptz,
  event_code  text references public.events (code) on delete set null
);
create index pickups_user on public.pickups (user_id, logged_at desc);
create index pickups_received on public.pickups (user_id, received_at desc);
create index pickups_event on public.pickups (event_code) where event_code is not null;
create index pickups_queue on public.pickups (logged_at) where status = 'pending';

-- One line per review decision. No foreign keys, so it outlives deleted pickups and accounts.
create table public.review_log (
  id         bigint generated always as identity primary key,
  pickup_id  text not null,
  reviewer   uuid, -- null: changed from the Supabase dashboard
  old_status text not null,
  new_status text not null,
  reason     text not null,
  at         timestamptz not null default now()
);
create index review_log_pickup on public.review_log (pickup_id);

create table private.rate_hits (
  user_id uuid not null references public.profiles (id) on delete cascade,
  action  text not null,
  at      timestamptz not null default clock_timestamp()
);
create index rate_hits_lookup on private.rate_hits (user_id, action, at);

-- ---------------------------------------------------------------------------
-- Who is calling?
-- ---------------------------------------------------------------------------
-- Blocking takes effect at once: these look at the table, not at the sign-in token.
create function private.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and not blocked)
$$;

create function private.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins a join public.profiles p on p.id = a.user_id
                 where a.user_id = auth.uid() and not p.blocked)
$$;

create function private.is_member(p_code text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.event_members where event_code = p_code and user_id = auth.uid())
$$;

create function private.fail(p_error text, p_code text default 'error') returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object('ok', false, 'error', p_error, 'code', p_code)
$$;

-- null when the user may continue, otherwise the reply to send back
create function private.gate(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_blocked boolean;
begin
  select blocked into v_blocked from public.profiles where id = p_user;
  if not found then return private.fail('Please sign in again.', 'auth'); end if;
  if v_blocked then return private.fail('This account is blocked. Please contact the organisers.', 'blocked'); end if;
  return null;
end $$;

-- Counts one use in the last hour; false once p_max is reached. The lock makes the count exact.
-- Callers must RETURN errors after this, not RAISE: raising would undo the count.
create function private.rate_ok(p_user uuid, p_action text, p_max int) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_action, 0));
  delete from private.rate_hits where user_id = p_user and action = p_action and at < clock_timestamp() - interval '1 hour';
  if (select count(*) from private.rate_hits where user_id = p_user and action = p_action) >= p_max then return false; end if;
  insert into private.rate_hits (user_id, action) values (p_user, p_action);
  return true;
end $$;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------
-- first sign-in creates the profile
create function private.on_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, name)
  values (new.id, coalesce(new.email, ''),
    private.display_name(coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name'), new.email))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger trashtrack_new_user after insert on auth.users for each row execute function private.on_new_user();

-- every status/reason change is stamped and logged, including edits made in the dashboard
create function private.on_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'broken' and new.reason = '' then
    new.reason := 'The photo didn''t upload properly. Please log this pickup again.';
  end if;
  new.reviewed_at := now();
  insert into public.review_log (pickup_id, reviewer, old_status, new_status, reason)
  values (new.id, auth.uid(), old.status, new.status, new.reason);
  return new;
end $$;
create trigger trashtrack_review before update on public.pickups for each row
  when (old.status is distinct from new.status or old.reason is distinct from new.reason)
  execute function private.on_review();

-- ---------------------------------------------------------------------------
-- Functions the app calls
-- ---------------------------------------------------------------------------
create function public.set_name(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_err jsonb := private.gate(auth.uid()); v_name text;
begin
  if v_err is not null then return v_err; end if;
  if not private.rate_ok(auth.uid(), 'name', 30) then
    return private.fail('Too many name changes in the last hour. Please try again later.', 'ratelimit');
  end if;
  update public.profiles set name = private.display_name(p_name, email) where id = auth.uid() returning name into v_name;
  return jsonb_build_object('ok', true, 'name', v_name);
end $$;

create function public.create_event(p_name text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err jsonb := private.gate(auth.uid());
  v_abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 letters: no I, O, 0 or 1
  v_name text; v_code text; v_rnd bytea;
begin
  if v_err is not null then return v_err; end if;
  if not private.rate_ok(auth.uid(), 'event', 5) then
    return private.fail('You''ve started 5 events in the last hour. Please try again later.', 'ratelimit');
  end if;
  v_name := nullif(private.clean_text(p_name), '');
  if v_name is null then select name || '''s clean-up' into v_name from public.profiles where id = auth.uid(); end if;
  loop
    v_rnd := uuid_send(gen_random_uuid()); -- secure randomness; the first 6 bytes are fully random
    select string_agg(substr(v_abc, (get_byte(v_rnd, i) & 31) + 1, 1), '') into v_code from generate_series(0, 5) i;
    insert into public.events (code, name, created_by) values (v_code, v_name, auth.uid()) on conflict do nothing;
    exit when found;
  end loop;
  insert into public.event_members (event_code, user_id) values (v_code, auth.uid());
  return jsonb_build_object('ok', true, 'event', jsonb_build_object('code', v_code, 'name', v_name));
end $$;

create function public.join_event(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err jsonb := private.gate(auth.uid());
  v_code text := left(regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g'), 8);
  v_name text;
begin
  if v_err is not null then return v_err; end if;
  if not private.rate_ok(auth.uid(), 'join', 30) then
    return private.fail('Too many join attempts in the last hour. Please try again later.', 'ratelimit');
  end if;
  select name into v_name from public.events where code = v_code;
  if not found then return private.fail('No event with code ' || v_code || '. Check the code and try again.', 'notfound'); end if;
  insert into public.event_members (event_code, user_id) values (v_code, auth.uid()) on conflict do nothing;
  return jsonb_build_object('ok', true, 'event', jsonb_build_object('code', v_code, 'name', v_name));
end $$;

-- Leaderboard. Shows names and totals only, never emails or user IDs.
create function public.event_stats(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err jsonb := private.gate(auth.uid());
  v_code text := upper(coalesce(p_code, ''));
  v_event text; v_out jsonb;
begin
  if v_err is not null then return v_err; end if;
  if not private.rate_ok(auth.uid(), 'check', 180) then
    return private.fail('Too many refreshes in the last hour. Please try again later.', 'ratelimit');
  end if;
  select name into v_event from public.events where code = v_code;
  if not found then return private.fail('This event no longer exists.', 'notfound'); end if;
  if not private.is_member(v_code) then
    return private.fail('You''re not in this event any more. Join it again with its code.', 'notmember');
  end if;
  with per_member as (
    select p.name, m.user_id = auth.uid() as me,
      coalesce(sum(k.weight) filter (where k.status = 'approved'), 0) as kg,
      coalesce(sum(k.weight) filter (where k.status = 'pending'), 0) as pending
    from public.event_members m
    join public.profiles p on p.id = m.user_id
    left join public.pickups k on k.user_id = m.user_id and k.event_code = m.event_code
    where m.event_code = v_code
    group by m.user_id, p.name
  )
  select jsonb_build_object('ok', true, 'event', jsonb_build_object('code', v_code, 'name', v_event),
    'total', sum(kg), 'pending', sum(pending),
    'members', jsonb_agg(jsonb_build_object('name', name, 'kg', kg, 'pendingKg', pending, 'me', me) order by kg desc, name))
  into v_out from per_member;
  return v_out;
end $$;

-- ---------------------------------------------------------------------------
-- Admin functions
-- ---------------------------------------------------------------------------
create function public.review_pickup(p_id text, p_status text, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then return private.fail('Only organisers can do this.', 'forbidden'); end if;
  if p_status is null or p_status not in ('pending', 'approved', 'rejected', 'broken') then
    return private.fail('Unknown status.');
  end if;
  update public.pickups set status = p_status, reason = private.clean_text(p_reason, 500) where id = p_id;
  if not found then return private.fail('That pickup no longer exists.', 'notfound'); end if;
  return jsonb_build_object('ok', true);
end $$;

create function public.set_blocked(p_user uuid, p_blocked boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not private.is_admin() then return private.fail('Only organisers can do this.', 'forbidden'); end if;
  if p_blocked is null then return private.fail('Choose blocked or not blocked.'); end if;
  if p_user = auth.uid() then return private.fail('You can''t block yourself.'); end if;
  update public.profiles set blocked = p_blocked where id = p_user;
  if not found then return private.fail('That user no longer exists.', 'notfound'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Server-only functions, called by the submit Edge Function after it has checked the
-- user's sign-in and the photo. Order: submit_pickup, store the photo, attach_photo.
-- A retry after a dropped connection gets hasPhoto: false and stores the photo again.
-- ---------------------------------------------------------------------------
create function public.submit_pickup(
  p_user uuid, p_id text, p_type text, p_weight numeric, p_logged_at timestamptz,
  p_taken_at timestamptz default null, p_hash text default null, p_event_code text default null,
  p_flags text[] default '{}'
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_err jsonb := private.gate(p_user);
  v_old public.pickups; v_dup record; v_recent int; v_hours numeric;
  v_weight numeric := round(p_weight, 1);
  v_logged timestamptz := coalesce(p_logged_at, now());
  v_hash text := case when p_hash ~ '^[0-9a-f]{16}$' then p_hash end;
  v_event text := nullif(upper(coalesce(p_event_code, '')), '');
  v_flags text[] := coalesce(p_flags, '{}');
begin
  if v_err is not null then return v_err; end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,64}$' then return private.fail('Missing pickup ID.'); end if;
  if p_type is null or p_type not in ('plastic', 'paper', 'glass', 'metal', 'general') then
    return private.fail('Unknown trash type.');
  end if;
  if v_weight is null or not (v_weight > 0 and v_weight <= 500) then
    return private.fail('Weight must be between 0.1 and 500 kg.');
  end if;

  -- One submit at a time (a few milliseconds each; the photo is stored outside this lock), so the
  -- hourly limit is exact and two people can't send the same photo at the same moment unnoticed.
  perform pg_advisory_xact_lock(hashtextextended('trashtrack:submit', 0));

  select * into v_old from public.pickups where id = p_id;
  if found then
    if v_old.user_id <> p_user then return private.fail('Missing pickup ID.'); end if;
    return jsonb_build_object('ok', true, 'id', p_id, 'status', v_old.status, 'reason', v_old.reason,
      'flags', v_old.flags, 'hasPhoto', v_old.photo_path is not null);
  end if;

  if (select count(*) from public.pickups where user_id = p_user and received_at > now() - interval '1 hour') >= 20 then
    return private.fail('You''ve uploaded 20 pickups in the last hour. ' ||
      'The rest are saved on your phone and will upload automatically later.', 'ratelimit');
  end if;

  if v_weight > 25 then v_flags := v_flags || 'Heavy: over 25 kg'::text; end if;

  if v_event is not null and not exists
      (select 1 from public.event_members where event_code = v_event and user_id = p_user) then
    v_flags := v_flags || ('Not a member of event ' || left(v_event, 8) || ' (left out of its totals)');
    v_event := null;
  end if;

  select count(*) into v_recent from public.pickups where user_id = p_user and logged_at > now() - interval '1 hour';
  if v_recent >= 10 then v_flags := v_flags || ('Many pickups: ' || (v_recent + 1) || ' in 1 hour'); end if;

  if p_taken_at is null then
    v_flags := v_flags || 'No photo date'::text;
  else
    v_hours := extract(epoch from v_logged - p_taken_at) / 3600;
    if v_hours > 6 then
      v_flags := v_flags || ('Old photo: taken ' ||
        case when v_hours < 48 then round(v_hours) || ' h' else round(v_hours / 24) || ' days' end || ' before logging');
    end if;
  end if;

  -- fingerprints that differ in 6 of 64 bits or fewer count as the same photo
  if v_hash is not null then
    select id, user_id into v_dup from public.pickups
      where photo_hash is not null
        and bit_count(('x' || photo_hash)::bit(64) # ('x' || v_hash)::bit(64)) <= 6
      order by received_at desc limit 1;
    if found then
      v_flags := v_flags || ('Duplicate photo: matches ' || v_dup.id ||
        case when v_dup.user_id = p_user then ' (own)' else ' (other user)' end);
    end if;
  end if;

  insert into public.pickups (id, user_id, type, weight, logged_at, taken_at, photo_hash, event_code, flags)
  values (p_id, p_user, p_type, v_weight, v_logged, p_taken_at, v_hash, v_event, v_flags);
  return jsonb_build_object('ok', true, 'id', p_id, 'status', 'pending', 'reason', '', 'flags', v_flags, 'hasPhoto', false);
end $$;

create function public.attach_photo(p_user uuid, p_id text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  update public.pickups set photo_path = p_user::text || '/' || p_id || '.jpg' where id = p_id and user_id = p_user;
  if not found then return private.fail('That pickup no longer exists.', 'notfound'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------------------
-- Permissions. Supabase may open new tables and functions to the app by default,
-- so close everything first and then open only what is needed.
-- ---------------------------------------------------------------------------
revoke all on public.profiles, public.admins, public.events, public.event_members, public.pickups, public.review_log
  from public, anon, authenticated;
grant select on public.profiles, public.admins, public.events, public.event_members, public.pickups, public.review_log
  to authenticated;
grant all on public.profiles, public.admins, public.events, public.event_members, public.pickups, public.review_log
  to service_role;

revoke all on function
  public.set_name(text), public.create_event(text), public.join_event(text), public.event_stats(text),
  public.review_pickup(text, text, text), public.set_blocked(uuid, boolean),
  public.submit_pickup(uuid, text, text, numeric, timestamptz, timestamptz, text, text, text[]),
  public.attach_photo(uuid, text)
  from public, anon, authenticated;
grant execute on function
  public.set_name(text), public.create_event(text), public.join_event(text), public.event_stats(text),
  public.review_pickup(text, text, text), public.set_blocked(uuid, boolean)
  to authenticated;
grant execute on function
  public.submit_pickup(uuid, text, text, numeric, timestamptz, timestamptz, text, text, text[]),
  public.attach_photo(uuid, text)
  to service_role;

revoke all on schema private from public, anon, authenticated;
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;
grant usage on schema private to authenticated; -- the rules below call these three
grant execute on function private.is_active(), private.is_admin(), private.is_member(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Row Level Security: which rows a signed-in user can read
-- ---------------------------------------------------------------------------
alter table public.profiles      enable row level security;
alter table public.admins        enable row level security;
alter table public.events        enable row level security;
alter table public.event_members enable row level security;
alter table public.pickups       enable row level security;
alter table public.review_log    enable row level security;
alter table private.rate_hits    enable row level security;

-- a blocked user can still read their own profile, so the app can tell them they're blocked
create policy "own profile, or admin" on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "own admin row, or admin" on public.admins for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "events I'm in, or admin" on public.events for select to authenticated
  using (((select private.is_active()) and private.is_member(code)) or (select private.is_admin()));
create policy "own memberships, or admin" on public.event_members for select to authenticated
  using (((select private.is_active()) and user_id = (select auth.uid())) or (select private.is_admin()));
create policy "own pickups, or admin" on public.pickups for select to authenticated
  using (((select private.is_active()) and user_id = (select auth.uid())) or (select private.is_admin()));
create policy "admin only" on public.review_log for select to authenticated
  using ((select private.is_admin()));

-- ---------------------------------------------------------------------------
-- Photos: private bucket, files named <user id>/<pickup id>.jpg.
-- There is no upload, replace or delete rule, so only the server can write photos.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pickup-photos', 'pickup-photos', false, 2097152, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "trashtrack: own photos, or admin" on storage.objects for select to authenticated
  using (bucket_id = 'pickup-photos' and (
    ((select private.is_active()) and (storage.foldername(name))[1] = (select auth.uid())::text)
    or (select private.is_admin())));
