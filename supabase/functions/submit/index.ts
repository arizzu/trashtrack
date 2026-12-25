/* submit: receives one pickup with its photo from the app.
   1. checks who is signed in
   2. saves the pickup (submit_pickup applies the limits and flags)
   3. stores the photo and a small thumbnail in the private bucket
   4. marks the photo as stored
   If step 3 or 4 fails, the phone keeps the pickup queued and the retry picks up from there.
   Everything is in this one file so it can also be pasted into the Supabase dashboard. */

const BUCKET = "pickup-photos";
const MAX_BODY = 4_000_000;
const MAX_PHOTO = 2_700_000; // base64 characters, about 2 MB: the bucket's own limit
const MAX_THUMB = 200_000;

const CORS = {
  "Access-Control-Allow-Origin": "*", // requests need a sign-in token, never a cookie
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type Reply = { ok: boolean; error?: string; code?: string; [k: string]: unknown };
export type Deps = {
  userId: (token: string) => Promise<string | null>;
  rpc: (fn: string, args: Record<string, unknown>) => Promise<Reply>;
  upload: (path: string, bytes: Uint8Array) => Promise<void>;
};

const json = (body: Reply, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (error: string, code = "error", status = 200) => json({ ok: false, error, code }, status);

function decode(dataUrl: unknown, max: number): Uint8Array | null {
  if (typeof dataUrl !== "string" || dataUrl.length > max) return null;
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/]+=*)$/.exec(dataUrl);
  if (!m) return null;
  try { return Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)); } catch { return null; }
}

// a real JPEG starts with FF D8, ends with FF D9 and isn't tiny
function looksBroken(b: Uint8Array) {
  const n = b.length;
  return n < 2000 || b[0] !== 0xff || b[1] !== 0xd8 || b[n - 2] !== 0xff || b[n - 1] !== 0xd9;
}

function isoTime(ms: unknown): string | null {
  const n = Number(ms);
  return n > 0 && n < 4102444800000 ? new Date(n).toISOString() : null; // before the year 2100
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return fail("Bad request", "error", 405);
  try {
    const token = /^Bearer (.+)$/i.exec(req.headers.get("Authorization") || "")?.[1];
    const user = token ? await deps.userId(token) : null;
    if (!user) return fail("Please sign in again.", "auth", 401);

    if (Number(req.headers.get("Content-Length")) > MAX_BODY) return fail("Photo is too large.");
    const text = await req.text();
    if (text.length > MAX_BODY) return fail("Photo is too large.");
    let p: Record<string, unknown> | null = null;
    try { p = JSON.parse(text)?.pickup; } catch { /* handled below */ }
    if (!p || typeof p !== "object") return fail("Bad request");
    if (typeof p.photo === "string" && p.photo.length > MAX_PHOTO) return fail("Photo is too large.");
    const photo = decode(p.photo, MAX_PHOTO);
    if (!photo) return fail("A photo is required.");
    const weight = Number(p.weight);
    if (!Number.isFinite(weight)) return fail("Weight must be between 0.1 and 500 kg.");

    const saved = await deps.rpc("submit_pickup", {
      p_user: user, p_id: String(p.id ?? ""), p_type: String(p.type ?? ""), p_weight: weight,
      p_logged_at: isoTime(p.loggedAt), p_taken_at: isoTime(p.takenAt),
      p_hash: typeof p.hash === "string" ? p.hash : null,
      p_event_code: typeof p.eventCode === "string" ? p.eventCode : null,
      p_flags: looksBroken(photo) ? [`Photo may be broken (${Math.round(photo.length / 1024)} KB)`] : [],
    });
    if (!saved.ok || saved.hasPhoto) return json(saved);

    // submit_pickup accepted the ID, so it is safe to use in a file name
    const thumb = decode(p.thumb, MAX_THUMB);
    await Promise.all([
      deps.upload(`${user}/${p.id}.jpg`, photo),
      thumb ? deps.upload(`${user}/thumbs/${p.id}.jpg`, thumb) : null,
    ]);
    const attached = await deps.rpc("attach_photo", { p_user: user, p_id: p.id });
    return json(attached.ok ? { ...saved, hasPhoto: true } : attached);
  } catch (err) {
    console.error("submit", err); // details stay in the function's log
    return fail("Something went wrong on the server. Please try again.", "error", 500);
  }
}

// deno-lint-ignore no-explicit-any
const Deno_ = (globalThis as any).Deno;
if (Deno_?.serve) {
  const { createClient } = await import("npm:@supabase/supabase-js@2");
  const env = (k: string) => Deno_.env.get(k);
  const secret = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default || env("SUPABASE_SERVICE_ROLE_KEY");
  const db = createClient(env("SUPABASE_URL"), secret, { auth: { persistSession: false, autoRefreshToken: false } });
  Deno_.serve((req: Request) => handle(req, {
    userId: async (token) => {
      const { data, error } = await db.auth.getClaims(token);
      return error || data?.claims?.role !== "authenticated" ? null : data.claims.sub;
    },
    rpc: async (fn, args) => {
      const { data, error } = await db.rpc(fn, args);
      if (error) throw error;
      return data;
    },
    upload: async (path, bytes) => {
      const { error } = await db.storage.from(BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: true });
      if (error) throw error;
    },
  }));
}
