/* Cloud settings. Both values are safe to publish.
   Leave them empty to run TrashTrack in local-only mode (data stays on each phone).
   Fill them in after following backend/SETUP.md. */

// Apps Script web app URL, ends in /exec
export const SCRIPT_URL = "";

// Google OAuth client ID, ends in .apps.googleusercontent.com
export const GOOGLE_CLIENT_ID = "";

export const cloudEnabled = Boolean(SCRIPT_URL && GOOGLE_CLIENT_ID);
