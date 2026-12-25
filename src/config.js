/* Cloud settings. All three values are safe to publish: the database's own security rules
   (supabase/migrations) decide what each signed-in person can see.
   Never put a Supabase SECRET key (sb_secret_…) here.
   Leave them empty to run TrashTrack in local-only mode (data stays on each phone). */

export const SUPABASE_URL = "https://abuafvsywphuguthomff.supabase.co";
export const SUPABASE_KEY = "sb_publishable_mnIZIsJan5Qp7nBXFJRy6w_4Fiw-RAo";

// Google OAuth client ID, ends in .apps.googleusercontent.com
export const GOOGLE_CLIENT_ID = "828850197030-jfrkf8jhaeptbh6t5700d3407ffc5k7g.apps.googleusercontent.com";

export const cloudEnabled = Boolean(SUPABASE_URL && SUPABASE_KEY && GOOGLE_CLIENT_ID);
