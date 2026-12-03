import { SCRIPT_URL, GOOGLE_CLIENT_ID } from "./config.js";

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code; // "auth" | "blocked" | "notfound" | "network" | ...
  }
}

const SESSION_KEY = "tt.session";

export function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch { return null; }
}
export function writeSession(s) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* storage blocked */ }
}

/* POST to the Apps Script web app. text/plain avoids a CORS preflight,
   which Apps Script can't answer. */
export async function api(action, data = {}) {
  const session = readSession();
  let res;
  try {
    res = await fetch(SCRIPT_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action, session: session?.token, ...data }),
    });
  } catch {
    throw new ApiError("No connection. Your pickups are saved on this phone and will upload later.", "network");
  }
  if (!res.ok) throw new ApiError("The server didn't respond (" + res.status + "). Try again soon.", "network");
  let out;
  try { out = await res.json(); } catch { throw new ApiError("Unexpected reply from the server.", "network"); }
  if (!out.ok) throw new ApiError(out.error || "Something went wrong.", out.code);
  return out;
}

/* Google Identity Services: load the script once, then render the official button. */
let gisPromise = null;
export function loadGoogle() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google);
  if (!gisPromise) {
    gisPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.onload = () => {
        if (window.google?.accounts?.id) resolve(window.google);
        else { gisPromise = null; reject(new ApiError("Google sign-in didn't load. Check your connection and reopen the app.", "network")); }
      };
      s.onerror = () => { gisPromise = null; reject(new ApiError("Couldn't reach Google. Check your connection.", "network")); };
      document.head.appendChild(s);
    });
  }
  return gisPromise;
}

export async function renderGoogleButton(el, onCredential) {
  const google = await loadGoogle();
  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    callback: (resp) => onCredential(resp.credential),
    ux_mode: "popup",
    use_fedcm_for_prompt: true,
  });
  google.accounts.id.renderButton(el, {
    theme: "outline", size: "large", shape: "pill", text: "continue_with", logo_alignment: "left",
    width: Math.min(320, el.clientWidth || 320),
  });
}
