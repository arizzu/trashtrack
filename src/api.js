import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { SUPABASE_URL, SUPABASE_KEY, GOOGLE_CLIENT_ID, cloudEnabled } from "./config.js";

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code; // "auth" | "blocked" | "notfound" | "network" | ...
  }
}

/* Two things are kept on the phone: the sign-in tokens, which supabase-js looks after (AUTH_KEY),
   and who is signed in, for display (SESSION_KEY). */
const AUTH_KEY = "tt.auth";
const SESSION_KEY = "tt.user";
const BUCKET = "pickup-photos";
const PAGE = 1000; // the most rows Supabase sends at once
try { localStorage.removeItem("tt.session"); } catch { /* from the Google Sheets version */ }

const sb = cloudEnabled
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storageKey: AUTH_KEY, detectSessionInUrl: false } })
  : null;

export function readSession() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch { return null; }
}
export function writeSession(s) {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* storage blocked */ }
}

const offline = () => new ApiError("No connection. Your pickups are saved on this phone and will upload later.", "network");
const signInAgain = () => new ApiError("Please sign in again.", "auth");
const serverError = (status) => new ApiError("The server didn't respond (" + status + "). Try again soon.", "network");

// the signed-in user's ID. A phone that is only offline must not be treated as signed out.
async function userId() {
  if (globalThis.navigator?.onLine === false) throw offline(); // skips about 30 seconds of retries
  const { data, error } = await sb.auth.getSession(); // also renews an expired token
  if (data?.session) return data.session.user.id;
  if (error && isAuthRetryableFetchError(error)) throw offline();
  throw signInAgain();
}

// turns a database reply into its data, or an ApiError
function unwrap({ data, error, status }) {
  if (!error) return data;
  if (status === 401) throw signInAgain();
  throw status ? serverError(status) : offline();
}

// our own functions answer { ok: true, ... } or { ok: false, error, code }
function checked(out) {
  if (!out?.ok) throw new ApiError(out?.error || "Something went wrong.", out?.code);
  return out;
}
const rpc = async (fn, args) => { await userId(); return checked(unwrap(await sb.rpc(fn, args))); };

async function profile(id) {
  const rows = unwrap(await sb.from("profiles").select("name, email, blocked").eq("id", id));
  if (!rows.length) throw signInAgain();
  if (rows[0].blocked) throw new ApiError("This account is blocked. Please contact the organisers.", "blocked");
  return rows[0];
}

// tells the server when the person changed their name in the app
async function syncName(name) {
  const s = readSession();
  if (!s || !name?.trim() || name === s.name) return;
  await rpc("set_name", { p_name: name });
  writeSession({ ...readSession(), name });
}

const toDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

// a pickup's thumbnail (or its photo, if it has no thumbnail); "" if there is none, undefined if it couldn't be loaded now
async function loadThumb(path) {
  if (!path) return "";
  for (const p of [path.replace("/", "/thumbs/"), path]) {
    const { data, error } = await sb.storage.from(BUCKET).download(p);
    if (data) return toDataUrl(data);
    if (![400, 404].includes(Number(error?.status))) return undefined;
  }
  return "";
}

const REVIEW_PAGE = 24;
const REVIEW_COLUMNS = "id, type, weight, logged_at, taken_at, flags, status, reason, photo_path, event_code, profiles(name, email), events(name)";

// adds a private link to each photo, which works for an hour
async function withPhotos(rows) {
  const paths = rows.map((r) => r.photo_path).filter(Boolean);
  const urls = new Map();
  if (paths.length) {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
    if (error) throw error.status ? serverError(error.status) : offline();
    data.forEach((d) => { if (d.signedUrl) urls.set(d.path, d.signedUrl); });
  }
  return rows.map((r) => ({ id: r.id, type: r.type, weight: Number(r.weight), ts: Date.parse(r.logged_at),
    takenAt: r.taken_at ? Date.parse(r.taken_at) : null, flags: r.flags, status: r.status, reason: r.reason,
    eventCode: r.event_code || "", eventName: r.events?.name || "", name: r.profiles.name, email: r.profiles.email,
    photoUrl: urls.get(r.photo_path) || "" }));
}

const ACTIONS = {
  async signIn({ credential, nonce }) {
    const { data, error } = await sb.auth.signInWithIdToken({ provider: "google", token: credential, nonce });
    if (error) {
      if (isAuthRetryableFetchError(error)) throw new ApiError("Couldn't reach the server. Check your connection.", "network");
      // Supabase limits sign-ins per internet address, which phones on the same Wi-Fi share
      if (error.status === 429) throw new ApiError("Lots of people are signing in, please try again in a minute.", "ratelimit");
      throw new ApiError("Google sign-in could not be verified. Try again.", "auth");
    }
    const p = await profile(data.user.id);
    return { email: p.email, name: p.name, picture: data.user.user_metadata?.avatar_url || "" };
  },

  async signOut() {
    // "local": only this phone. If the server can't be reached, still forget the tokens here.
    try { await sb.auth.signOut({ scope: "local" }); } finally { localStorage.removeItem(AUTH_KEY); }
    return {};
  },

  async submit({ pickup }) {
    await userId();
    const { data, error } = await sb.functions.invoke("submit", { body: { pickup } });
    if (!error) return checked(data);
    const status = error.context?.status;
    if (status === 401) throw signInAgain();
    throw status ? serverError(status) : offline();
  },

  // all of this user's pickups; the database is the master copy
  async mine() {
    const id = await userId();
    await profile(id); // a blocked user sees no rows, which must not look like "everything was deleted"
    const items = [];
    for (let from = 0; ; from += PAGE) {
      const rows = unwrap(await sb.from("pickups")
        .select("id, logged_at, type, weight, event_code, flags, status, reason")
        .eq("user_id", id) // admins can see everyone's pickups
        .order("received_at").order("id").range(from, from + PAGE - 1));
      for (const r of rows) {
        items.push({ id: r.id, ts: Date.parse(r.logged_at), type: r.type, weight: Number(r.weight),
          eventCode: r.event_code || "", flags: r.flags, status: r.status, reason: r.reason });
      }
      if (rows.length < PAGE) return { items };
    }
  },

  async thumbs({ ids }) {
    const id = await userId();
    const rows = unwrap(await sb.from("pickups").select("id, photo_path").eq("user_id", id).in("id", ids));
    const items = [];
    for (let i = 0; i < rows.length; i += 6) { // six at a time
      items.push(...await Promise.all(rows.slice(i, i + 6).map(async (r) => ({ id: r.id, thumb: await loadThumb(r.photo_path) }))));
    }
    return { items };
  },

  async setName({ name }) { await syncName(name); return {}; },
  async createEvent({ name, userName }) {
    await syncName(userName).catch(() => {}); // the event matters more than the name
    return rpc("create_event", { p_name: name || "" });
  },
  async joinEvent({ code, userName }) {
    await syncName(userName).catch(() => {});
    return rpc("join_event", { p_code: code });
  },
  keepStreak: ({ goal }) => rpc("keep_streak", { p_goal: goal }),
  eventStats: ({ code }) => rpc("event_stats", { p_code: code }),

  // ---- organisers only: the database refuses or returns nothing for anyone else ----
  async isAdmin() {
    const id = await userId();
    return { admin: unwrap(await sb.from("admins").select("user_id").eq("user_id", id)).length > 0 };
  },
  async adminWaiting() {
    await userId();
    const res = await sb.from("pickups").select("id", { count: "exact", head: true }).eq("status", "pending");
    unwrap(res);
    return { waiting: res.count || 0 };
  },
  // oldest first when waiting for review, otherwise the latest decision first
  async adminList({ status, offset = 0 }) {
    await userId();
    const waiting = status === "pending";
    const rows = unwrap(await sb.from("pickups").select(REVIEW_COLUMNS).eq("status", status)
      .order(waiting ? "logged_at" : "reviewed_at", { ascending: waiting, nullsFirst: false }).order("id")
      .range(offset, offset + REVIEW_PAGE)); // one extra row tells us whether there are more
    return { items: await withPhotos(rows.slice(0, REVIEW_PAGE)), more: rows.length > REVIEW_PAGE };
  },
  async adminPickup({ id }) {
    await userId();
    return { item: (await withPhotos(unwrap(await sb.from("pickups").select(REVIEW_COLUMNS).eq("id", id))))[0] || null };
  },
  review: ({ id, status, reason }) => rpc("review_pickup", { p_id: id, p_status: status, p_reason: reason || "" }),
  async adminPeople() {
    await userId();
    const items = [];
    for (let from = 0; ; from += PAGE) {
      const rows = unwrap(await sb.from("profiles").select("id, name, email, blocked, pickups(count)")
        .order("name").order("id").range(from, from + PAGE - 1));
      items.push(...rows.map(({ pickups, ...p }) => ({ ...p, pickups: pickups[0]?.count || 0 })));
      if (rows.length < PAGE) return { items };
    }
  },
  setBlocked: ({ id, blocked }) => rpc("set_blocked", { p_user: id, p_blocked: blocked }),
};

export const api = (action, data = {}) => ACTIONS[action](data);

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
  // Google puts the hashed nonce inside its sign-in; Supabase checks it against the original,
  // so a sign-in made for another page can't be reused here
  const nonce = crypto.randomUUID() + crypto.randomUUID();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(nonce));
  const hashed = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  google.accounts.id.initialize({
    client_id: GOOGLE_CLIENT_ID,
    nonce: hashed,
    callback: (resp) => onCredential(resp.credential, nonce),
    ux_mode: "popup",
    use_fedcm_for_prompt: true,
  });
  google.accounts.id.renderButton(el, {
    theme: "outline", size: "large", shape: "pill", text: "continue_with", logo_alignment: "left",
    width: Math.min(320, el.clientWidth || 320),
  });
}
