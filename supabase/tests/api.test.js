/* The app's own src/api.js with a pretend server, to check what a phone does when things go wrong. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";

const store = new Map();
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) } });
// supabase-js only uses localStorage when it believes it is in a browser
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.document = { visibilityState: "visible" };
const UID = "00000000-0000-4000-8000-00000000000a";
let routes, calls;
globalThis.fetch = async (input, init) => {
  const req = new Request(input, init);
  const u = new URL(req.url);
  calls.push(u);
  const hit = Object.keys(routes).find((k) => u.pathname.includes(k));
  const out = hit ? routes[hit](u) : "offline";
  if (out === "offline") throw new TypeError("fetch failed");
  return new Response(JSON.stringify(out.body), { status: out.status || 200, headers: { "Content-Type": "application/json" } });
};
const ok = (body) => () => ({ body });
const signedIn = (expiresIn = 3600) => {
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const exp = Math.floor(Date.now() / 1000) + expiresIn;
  store.set("tt.auth", JSON.stringify({ access_token: `${b({ alg: "ES256" })}.${b({ sub: UID, exp })}.x`, refresh_token: "r",
    token_type: "bearer", expires_in: expiresIn, expires_at: exp, user: { id: UID } }));
  store.set("tt.user", JSON.stringify({ email: "a@x.com", name: "Ana" }));
};
const { api, readSession } = await import("../../src/api.js");
const me = (blocked = false) => ok([{ name: "Ana", email: "a@x.com", blocked }]);
const row = (i) => ({ id: "p" + i, logged_at: "2026-12-25T00:00:00+00:00", type: "glass", weight: 1.5, event_code: null, flags: [], status: "approved", reason: "" });

beforeEach(() => { store.clear(); calls = []; routes = {}; signedIn(); });

test("signed out: asks to sign in, without contacting the server", async () => {
  store.clear();
  await assert.rejects(api("mine"), { code: "auth" });
  assert.equal(calls.length, 0);
});

test("offline is reported as offline, never as signed out", { timeout: 30000 }, async (t) => {
  // supabase-js retries with growing waits (about 30 s): run the same retries with 50x shorter waits
  const wait = globalThis.setTimeout;
  t.mock.method(globalThis, "setTimeout", (f, ms, ...a) => wait(f, ms / 50, ...a));
  await assert.rejects(api("mine"), { code: "network" });
  await assert.rejects(api("submit", { pickup: {} }), { code: "network" });
  signedIn(-100); // the token also ran out while offline
  await assert.rejects(api("mine"), { code: "network" });
  assert.ok(store.get("tt.auth"), "sign-in is kept");
});

test("a phone that knows it is offline doesn't try the server", async (t) => {
  Object.defineProperty(globalThis.navigator, "onLine", { configurable: true, value: false });
  t.after(() => delete globalThis.navigator.onLine);
  await assert.rejects(api("mine"), { code: "network" });
  assert.equal(calls.length, 0);
});

test("a blocked user gets an error, not an empty list that would wipe the phone's history", async () => {
  routes = { "/profiles": me(true), "/pickups": ok([]) };
  await assert.rejects(api("mine"), { code: "blocked" });
});

test("loads every page of a long history, only for this user", async () => {
  routes = { "/profiles": me(), "/pickups": (u) => ({ body: Array.from({ length: u.searchParams.get("offset") === "0" ? 1000 : 3 }, (_, i) => row(i)) }) };
  const { items } = await api("mine");
  assert.equal(items.length, 1003);
  assert.deepEqual(items[0], { id: "p0", ts: 1798156800000, type: "glass", weight: 1.5, eventCode: "", flags: [], status: "approved", reason: "" });
  assert.ok(calls.filter((u) => u.pathname.includes("/pickups")).every((u) => u.searchParams.get("user_id") === "eq." + UID));
});

test("review list: private photo links, names, and whether there are more", async () => {
  const r = (i) => ({ ...row(i), status: "pending", taken_at: null, photo_path: i ? `u/p${i}.jpg` : null, profiles: { name: "Ben", email: "b@x.com" }, events: null });
  routes = { "/rest/v1/pickups": () => ({ body: Array.from({ length: 25 }, (_, i) => r(i)) }),
    "/object/sign/": ok(Array.from({ length: 23 }, (_, i) => ({ path: `u/p${i + 1}.jpg`, signedURL: `/object/sign/pickup-photos/u/p${i + 1}.jpg?token=t`, error: null }))) };
  const out = await api("adminList", { status: "pending" });
  assert.deepEqual([out.items.length, out.more, out.items[0].photoUrl, out.items[1].name], [24, true, "", "Ben"]);
  assert.match(out.items[1].photoUrl, /^https:.*\/u\/p1\.jpg\?token=t/);
  assert.match(calls[0].searchParams.get("order"), /^logged_at\.asc/);
});

test("someone who isn't an organiser is told so when they try to review", async () => {
  routes = { "/admins": ok([]), "/rpc/review_pickup": ok({ ok: false, error: "Only organisers can do this.", code: "forbidden" }) };
  assert.equal((await api("isAdmin")).admin, false);
  await assert.rejects(api("review", { id: "p1", status: "approved" }), { code: "forbidden" });
});

test("server refusals keep their message and code", async () => {
  routes = { "/functions/v1/submit": ok({ ok: false, error: "Too many", code: "ratelimit" }) };
  await assert.rejects(api("submit", { pickup: {} }), { code: "ratelimit", message: "Too many" });
  routes = { "/functions/v1/submit": () => ({ status: 401, body: {} }) };
  await assert.rejects(api("submit", { pickup: {} }), { code: "auth" });
  routes = { "/functions/v1/submit": () => ({ status: 500, body: {} }) };
  await assert.rejects(api("submit", { pickup: {} }), { code: "network" });
});

test("a name is sent once, and a failed name doesn't stop joining an event", async () => {
  routes = { "/rpc/set_name": ok({ ok: true }), "/rpc/join_event": ok({ ok: true, event: { code: "ABC234" } }) };
  await api("setName", { name: "Ana" });
  assert.equal(calls.length, 0);
  await api("setName", { name: "Annie" });
  await api("joinEvent", { code: "ABC234", userName: "Annie" });
  assert.equal(calls.length, 2);
  assert.equal(readSession().name, "Annie");
  routes["/rpc/set_name"] = ok({ ok: false, code: "ratelimit" });
  assert.equal((await api("joinEvent", { code: "ABC234", userName: "Zed" })).event.code, "ABC234");
});

test("a crowd signing in at once is asked to wait; a bad sign-in still says so", async () => {
  store.clear();
  routes = { "/auth/v1/token": () => ({ status: 429, body: { code: "over_request_rate_limit", message: "Request rate limit reached" } }) };
  await assert.rejects(api("signIn", { credential: "c", nonce: "n" }),
    { code: "ratelimit", message: "Lots of people are signing in, please try again in a minute." });
  routes = { "/auth/v1/token": () => ({ status: 400, body: { code: "bad_jwt", message: "Bad ID token" } }) };
  await assert.rejects(api("signIn", { credential: "c", nonce: "n" }), { code: "auth" });
});

test("signing out offline still removes the tokens from the phone", async () => {
  await api("signOut").catch(() => {});
  assert.equal(store.has("tt.auth"), false);
});
