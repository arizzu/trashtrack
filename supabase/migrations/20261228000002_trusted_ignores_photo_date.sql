-- Trusted Spotter ignores "No photo date", because some phones leave the date out of photos.
-- Run in the SQL Editor, after 20261228000001_more_badges.sql.

select 'private.is_trusted(uuid)'::regprocedure; -- stops here with an error if that file hasn't been run yet

create or replace function private.is_trusted(p_user uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  with reviewed as (
    select id, logged_at, status = 'approved' and array_remove(flags, 'No photo date') = '{}' as clean
    from public.pickups where user_id = p_user and status <> 'pending'
  ), runs as (
    select clean, row_number() over (order by logged_at, id)
      - row_number() over (partition by clean order by logged_at, id) as run -- the same value within one run
    from reviewed
  )
  select exists (select 1 from runs where clean group by run having count(*) >= 25)
$$;
