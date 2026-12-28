-- Hidden badge "Banned from the Bin": remembers that someone has been blocked, also after they're unblocked.
-- Only that person's own Home screen shows it: private.badges, used by the leaderboard, doesn't include it.
-- Run once in the SQL Editor, after 20261228000002_trusted_ignores_photo_date.sql.

alter table public.profiles add column was_blocked boolean not null default false;
update public.profiles set was_blocked = true where blocked; -- earlier blocks that were already lifted weren't recorded

-- a trigger, so blocks made in the Supabase dashboard count too
create function private.on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.was_blocked := true;
  return new;
end $$;
create trigger trashtrack_block before insert or update on public.profiles for each row
  when (new.blocked and not new.was_blocked) execute function private.on_block();

-- Same as before, and also tells the caller whether they were ever blocked.
create or replace function public.keep_streak(p_goal numeric) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_err jsonb := private.gate(auth.uid()); v_goal numeric; v_was_blocked boolean;
begin
  if v_err is not null then return v_err; end if;
  if p_goal is null or not (p_goal between 0.5 and 200) then return private.fail('Unknown goal.'); end if;
  if not private.rate_ok(auth.uid(), 'streak', 60) then
    return private.fail('Too many checks in the last hour. Please try again later.', 'ratelimit');
  end if;
  select streak_goal, was_blocked into v_goal, v_was_blocked from public.profiles where id = auth.uid();
  if v_goal is null or not private.has_streak(auth.uid(), v_goal) then
    v_goal := case when private.has_streak(auth.uid(), p_goal) then round(p_goal, 1) end;
    update public.profiles set streak_goal = v_goal where id = auth.uid();
  end if;
  return jsonb_build_object('ok', true, 'streakGoal', v_goal, 'badges', to_jsonb(private.badges(auth.uid())),
    'wasBlocked', v_was_blocked);
end $$;

revoke all on function private.on_block() from public, anon, authenticated;
