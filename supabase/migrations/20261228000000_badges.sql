-- Badges on the event leaderboard. Run once in the SQL Editor, after 20261225000000_init.sql.
-- The rules match src/badges.js:
--   first   one approved pickup
--   streak  daily goal reached 7 days in a row (rejected pickups don't count, same as the ring in the app)
--   heavy   50 kg approved
--   sort    an approved pickup in all five categories

-- The daily goal lives on the phone, so the goal a streak was earned with is saved here.
alter table public.profiles add column streak_goal numeric(4, 1) check (streak_goal between 0.5 and 200);

create function private.has_streak(p_user uuid, p_goal numeric) returns boolean
language sql stable security definer set search_path = '' as $$
  with closed as (
    select (logged_at at time zone 'Asia/Kuala_Lumpur')::date as d from public.pickups
    where user_id = p_user and status in ('pending', 'approved')
    group by 1 having sum(weight) >= p_goal
  ), runs as (
    select d - (row_number() over (order by d))::int as run from closed -- the same value for days in a row
  )
  select exists (select 1 from runs group by run having count(*) >= 7)
$$;

create function private.badges(p_user uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when count(*) > 0 then 'first' end,
    case when (select private.has_streak(p_user, streak_goal) from public.profiles where id = p_user and streak_goal is not null) then 'streak' end,
    case when coalesce(sum(weight), 0) >= 50 then 'heavy' end,
    case when count(distinct type) = 5 then 'sort' end
  ], null)
  from public.pickups where user_id = p_user and status = 'approved'
$$;

-- The app calls this when a streak is reached. The pickups are checked here, so it can't just be claimed.
-- Replies with the goal the badge is held with, or null when there is no streak.
create function public.keep_streak(p_goal numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_err jsonb := private.gate(auth.uid()); v_goal numeric;
begin
  if v_err is not null then return v_err; end if;
  if p_goal is null or not (p_goal between 0.5 and 200) then return private.fail('Unknown goal.'); end if;
  if not private.rate_ok(auth.uid(), 'streak', 60) then
    return private.fail('Too many checks in the last hour. Please try again later.', 'ratelimit');
  end if;
  select streak_goal into v_goal from public.profiles where id = auth.uid();
  if v_goal is null or not private.has_streak(auth.uid(), v_goal) then
    v_goal := case when private.has_streak(auth.uid(), p_goal) then round(p_goal, 1) end;
    update public.profiles set streak_goal = v_goal where id = auth.uid();
  end if;
  return jsonb_build_object('ok', true, 'streakGoal', v_goal);
end $$;

-- Same leaderboard as before, plus each member's badges.
create or replace function public.event_stats(p_code text) returns jsonb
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
    select p.name, m.user_id = auth.uid() as me, private.badges(m.user_id) as badges,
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
    'members', jsonb_agg(jsonb_build_object('name', name, 'kg', kg, 'pendingKg', pending, 'me', me, 'badges', to_jsonb(badges))
      order by kg desc, name))
  into v_out from per_member;
  return v_out;
end $$;

revoke all on function private.has_streak(uuid, numeric), private.badges(uuid), public.keep_streak(numeric)
  from public, anon, authenticated;
grant execute on function public.keep_streak(numeric) to authenticated;
