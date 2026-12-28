-- Two more badges. Run once in the SQL Editor, after 20261228000000_badges.sql.
--   captain  started an event, or logged an approved pickup in one, where at least two members have approved pickups
--   trusted  25 reviewed pickups in a row that were approved with no flags (ones still in review are skipped)

create function private.is_captain(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.event_members mine
    join public.events e on e.code = mine.event_code
    join public.pickups k on k.event_code = e.code and k.status = 'approved'
    join public.event_members m on m.event_code = e.code and m.user_id = k.user_id
    where mine.user_id = p_user
    group by e.code, e.created_by
    having count(distinct k.user_id) >= 2 and (e.created_by is not distinct from p_user or bool_or(k.user_id = p_user))
  )
$$;

create function private.is_trusted(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with reviewed as (
    select id, logged_at, status = 'approved' and flags = '{}' as clean
    from public.pickups where user_id = p_user and status <> 'pending'
  ), runs as (
    select clean, row_number() over (order by logged_at, id)
      - row_number() over (partition by clean order by logged_at, id) as run -- the same value within one run
    from reviewed
  )
  select exists (select 1 from runs where clean group by run having count(*) >= 25)
$$;

create or replace function private.badges(p_user uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when count(*) > 0 then 'first' end,
    case when (select private.has_streak(p_user, streak_goal) from public.profiles where id = p_user and streak_goal is not null) then 'streak' end,
    case when coalesce(sum(weight), 0) >= 50 then 'heavy' end,
    case when count(distinct type) = 5 then 'sort' end,
    case when private.is_captain(p_user) then 'captain' end,
    case when private.is_trusted(p_user) then 'trusted' end
  ], null)
  from public.pickups where user_id = p_user and status = 'approved'
$$;

-- Same as before, and also replies with the caller's badges: the phone can't see teammates' pickups,
-- so it can't work out Cleanup Captain itself.
create or replace function public.keep_streak(p_goal numeric) returns jsonb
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
  return jsonb_build_object('ok', true, 'streakGoal', v_goal, 'badges', to_jsonb(private.badges(auth.uid())));
end $$;

revoke all on function private.is_captain(uuid), private.is_trusted(uuid) from public, anon, authenticated;
