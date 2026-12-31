-- Blocking is now done only in Supabase, by editing "blocked" in the profiles table (see SETUP.md).
-- This removes the function organisers' phones used for it. Nobody's blocked status changes.
drop function if exists public.set_blocked(uuid, boolean);
