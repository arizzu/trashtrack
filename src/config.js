/* Cloud settings. Both values are safe to publish.
   Leave them empty to run TrashTrack in local-only mode (data stays on each phone).
   Fill them in after following backend/SETUP.md. */

// Apps Script web app URL, ends in /exec
export const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbxb96jWRZquD5TerzJxFaEAl7LiUxtjB7BBtrgrpJp8QLHKOf-jDESWX2UgXT_-FI03bA/exec";

// Google OAuth client ID, ends in .apps.googleusercontent.com
export const GOOGLE_CLIENT_ID = "828850197030-jfrkf8jhaeptbh6t5700d3407ffc5k7g.apps.googleusercontent.com";

export const cloudEnabled = Boolean(SCRIPT_URL && GOOGLE_CLIENT_ID);
