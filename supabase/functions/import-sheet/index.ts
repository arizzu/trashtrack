/* import-sheet: TEMPORARY. Receives the old Google Sheet and Drive data from backend/Migrate.gs.
   Delete this function and the IMPORT_TOKEN secret when the copy is finished (supabase/MIGRATE.md).

   It can be run again safely: rows that are already in Supabase are not duplicated or overwritten,
   except that a review made in the Sheet is applied to a pickup that is still pending here.
   One file, so it can be pasted into the Supabase dashboard. */

type Row = Record<string, unknown>;
export type Deps = {
  token: string; // the IMPORT_TOKEN secret
  query: (sql: string, params: unknown[]) => Promise<Row[]>;
  createUser: (email: string, name: string) => Promise<void>;
  upload: (path: string, bytes: Uint8Array) => Promise<void>;
};

const json = (body: Row, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const message = (e: unknown) => String((e as Error)?.message || e).slice(0, 200);
const list = (x: unknown): Row[] => (Array.isArray(x) ? x : []);

async function sameToken(a: string, b: string) {
  const [x, y] = await Promise.all([a, b].map(async (s) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

function jpeg(data: unknown): Uint8Array | null {
  const m = typeof data === "string" && /^(?:data:image\/jpeg;base64,)?([A-Za-z0-9+/]+=*)$/.exec(data);
  return m ? Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)) : null;
}

// accounts are created now, so pickups have an owner; signing in with the same Google email links to them
async function people(rows: Row[], d: Deps) {
  const errors: string[] = [];
  const have = new Set((await d.query("select lower(email) as email from public.profiles", [])).map((r) => r.email));
  let created = 0;
  for (const r of rows) {
    const email = String(r.email || "").trim().toLowerCase();
    try {
      if (!have.has(email)) { await d.createUser(email, String(r.name || "")); have.add(email); created++; }
      await d.query(`update public.profiles set blocked = blocked or $2::text::boolean,
        created_at = least(created_at, $3::text::timestamptz) where lower(email) = $1::text`,
        [email, String(r.blocked === true), r.firstSeen ?? null]);
    } catch (e) { errors.push(`User ${email}: ${message(e)}`); }
  }
  return { created, errors };
}

async function events(rows: Row[], members: Row[], d: Deps) {
  const errors: string[] = [];
  for (const r of rows) {
    try {
      await d.query(`insert into public.events (code, name, created_by, created_at) values ($1::text, $2::text,
        (select id from public.profiles where lower(email) = lower($3::text) limit 1), coalesce($4::text::timestamptz, now()))
        on conflict (code) do nothing`, [r.code, r.name, r.createdBy ?? null, r.createdAt ?? null]);
    } catch (e) { errors.push(`Event ${r.code}: ${message(e)}`); }
  }
  for (const r of members) {
    try {
      await d.query(`insert into public.event_members (event_code, user_id, joined_at)
        select $1::text, id, coalesce($3::text::timestamptz, now()) from public.profiles where lower(email) = lower($2::text)
        on conflict do nothing`, [r.code, r.email, r.joinedAt ?? null]);
    } catch (e) { errors.push(`Member ${r.email} of ${r.code}: ${message(e)}`); }
  }
  return { errors };
}

async function pickup(r: Row, d: Deps) {
  const [owner] = await d.query("select id from public.profiles where lower(email) = lower($1::text)", [r.email]);
  if (!owner) throw new Error("no account for " + r.email);
  // received_at gets the old date too, so copied pickups don't count toward the owner's hourly upload limit
  const added = await d.query(`
    with ins as (
      insert into public.pickups (id, user_id, type, weight, logged_at, received_at, taken_at, photo_hash,
        flags, status, reason, reviewed_at, event_code)
      values ($1::text, $2::text::uuid, $3::text, round($4::text::numeric, 1), $5::text::timestamptz, $5::text::timestamptz,
        $6::text::timestamptz, $7::text, array(select jsonb_array_elements_text($8::text::jsonb)), $9::text, $10::text,
        case when $9::text <> 'pending' then $11::text::timestamptz end,
        (select code from public.events where code = $12::text))
      on conflict (id) do nothing returning id, status, reason, reviewed_at)
    , log as (
      insert into public.review_log (pickup_id, reviewer, old_status, new_status, reason, at)
      select id, (select id from public.profiles where lower(email) = lower($13::text) limit 1),
        'pending', status, reason, coalesce(reviewed_at, now()) from ins where status <> 'pending')
    select id from ins`,
    [r.id, owner.id, r.type, String(r.weight), r.loggedAt, r.takenAt ?? null, r.hash || null, JSON.stringify(r.flags || []),
      r.status, r.reason || "", r.reviewedAt ?? null, r.event || null, r.reviewedBy || null]);
  if (!added.length) {
    const [old] = await d.query("select user_id from public.pickups where id = $1::text", [r.id]);
    if (old.user_id !== owner.id) throw new Error("this ID belongs to someone else in Supabase");
    await d.query(`update public.pickups set status = $2::text, reason = $3::text
      where id = $1::text and status = 'pending' and $2::text <> 'pending'`, [r.id, r.status, r.reason || ""]);
  }
  const photo = jpeg(r.photo);
  if (photo) {
    const path = `${owner.id}/${r.id}.jpg`; // the ID passed the table's own format check above
    const thumb = jpeg(r.thumb);
    await Promise.all([d.upload(path, photo), thumb ? d.upload(`${owner.id}/thumbs/${r.id}.jpg`, thumb) : null]);
    await d.query("update public.pickups set photo_path = $2::text where id = $1::text", [r.id, path]);
  }
}

export async function handle(req: Request, d: Deps): Promise<Response> {
  if (req.method !== "POST") return json({ ok: false, error: "Bad request" }, 405);
  if (d.token.length < 32) return json({ ok: false, error: "IMPORT_TOKEN is not set in Supabase" }, 403);
  if (!(await sameToken(req.headers.get("x-import-token") || "", d.token))) return json({ ok: false, error: "Wrong import token" }, 403);
  try {
    const b = await req.json();
    if (b.action === "people") return json({ ok: true, ...(await people(list(b.people), d)) });
    if (b.action === "events") return json({ ok: true, ...(await events(list(b.events), list(b.members), d)) });
    if (b.action === "pickups") {
      const errors: string[] = [];
      await Promise.all(list(b.pickups).map((r) => pickup(r, d).catch((e) => errors.push(`Pickup ${r.id}: ${message(e)}`))));
      return json({ ok: true, errors });
    }
    // what is in Supabase now, for skipping finished rows and for the final comparison
    if (b.action === "status") {
      return json({ ok: true, pickups: await d.query(`select k.id, p.email, k.status, k.weight::float8 as weight,
        k.photo_path is not null as photo from public.pickups k join public.profiles p on p.id = k.user_id order by k.logged_at`, []) });
    }
    return json({ ok: false, error: "Unknown action" });
  } catch (e) {
    console.error("import-sheet", e);
    return json({ ok: false, error: message(e) }, 500);
  }
}

// deno-lint-ignore no-explicit-any
const Deno_ = (globalThis as any).Deno;
if (Deno_?.serve) {
  const { createClient } = await import("npm:@supabase/supabase-js@2");
  const { default: postgres } = await import("npm:postgres@3");
  const env = (k: string) => Deno_.env.get(k);
  const secret = JSON.parse(env("SUPABASE_SECRET_KEYS") || "{}").default || env("SUPABASE_SERVICE_ROLE_KEY");
  const sb = createClient(env("SUPABASE_URL"), secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const sql = postgres(env("SUPABASE_DB_URL"), { prepare: false, max: 3 });
  Deno_.serve((req: Request) => handle(req, {
    token: env("IMPORT_TOKEN") || "",
    // deno-lint-ignore no-explicit-any
    query: async (q, params) => [...(await sql.unsafe(q, params as any[]))] as Row[],
    createUser: async (email, name) => {
      const { error } = await sb.auth.admin.createUser({ email, email_confirm: true, user_metadata: { full_name: name } });
      if (error) throw error;
    },
    upload: async (path, bytes) => {
      const { error } = await sb.storage.from("pickup-photos").upload(path, bytes, { contentType: "image/jpeg", upsert: true });
      if (error) throw error;
    },
  }));
}
