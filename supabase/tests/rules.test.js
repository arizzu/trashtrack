/* Runs the real migration in an in-memory Postgres and checks the security rules.
   Run with: npm test */
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { newDatabase } from "./database.js";

const ANA = "00000000-0000-4000-8000-00000000000a";
const BEN = "00000000-0000-4000-8000-00000000000b";
const CAT = "00000000-0000-4000-8000-00000000000c"; // admin
let db;
let n = 0;

// run SQL the way the API would: as a role, with a signed-in user
const as = (role, uid, sql, params = []) => db.transaction(async (tx) => {
  await tx.query("select set_config('request.uid', $1, true)", [uid || ""]);
  await tx.exec(`set local role ${role}`);
  return (await tx.query(sql, params)).rows;
});
const user = (uid, sql, params) => as("authenticated", uid, sql, params);
const call = async (uid, fn, ...args) =>
  (await user(uid, `select public.${fn}(${args.map((_, i) => "$" + (i + 1)).join(",")}) as r`, args))[0].r;
const submit = async (uid, o = {}) => {
  const p = { id: "p" + ++n, type: "plastic", weight: 1, logged: new Date(), taken: new Date(), hash: null, event: null, ...o };
  return (await as("service_role", null, "select public.submit_pickup($1,$2,$3,$4,$5,$6,$7,$8) as r",
    [uid, p.id, p.type, p.weight, p.logged, p.taken, p.hash, p.event]))[0].r;
};
const reset = () => db.exec("delete from public.pickups; delete from public.review_log; delete from public.events; delete from private.rate_hits; update public.profiles set blocked = false, was_blocked = false, streak_goal = null");
const denied = /permission denied/;

before(async () => {
  db = await newDatabase();
  await db.query(`insert into auth.users values ($1,'ana@x.com','{"full_name":"Ana"}'),($2,'ben@x.com','{}'),($3,'cat@x.com','{"name":"=Cat"}')`, [ANA, BEN, CAT]);
  await db.query("insert into public.admins (user_id) values ($1)", [CAT]);
});

test("first sign-in creates a profile with a safe name", async () => {
  const { rows } = await db.query("select name from public.profiles order by email");
  assert.deepEqual(rows.map((r) => r.name), ["Ana", "ben", "Cat"]);
});

test("every table has row security on", async () => {
  const { rows } = await db.query("select relname from pg_class c join pg_namespace s on s.oid = relnamespace where relkind = 'r' and nspname in ('public','private') and not relrowsecurity");
  assert.deepEqual(rows, []);
});

test("signed-out visitors can't read tables or call any function", async () => {
  for (const t of ["profiles", "admins", "events", "event_members", "pickups", "review_log"])
    await assert.rejects(as("anon", null, `select * from public.${t}`), denied, t);
  const { rows } = await db.query("select proname from pg_proc p join pg_namespace s on s.oid = pronamespace where nspname in ('public','private') and has_function_privilege('anon', p.oid, 'execute')");
  assert.deepEqual(rows, []);
});

test("the app can call exactly the intended functions", async () => {
  const { rows } = await db.query("select nspname || '.' || proname as f from pg_proc p join pg_namespace s on s.oid = pronamespace where nspname in ('public','private') and has_function_privilege('authenticated', p.oid, 'execute') order by 1");
  assert.deepEqual(rows.map((r) => r.f), ["private.is_active", "private.is_admin", "private.is_member",
    "public.create_event", "public.event_stats", "public.join_event", "public.keep_streak", "public.review_pickup", "public.set_blocked", "public.set_name"]);
});

test("users can't write to tables directly, admins included", async () => {
  await reset();
  await submit(ANA, { id: "mine" });
  for (const uid of [ANA, CAT]) {
    await assert.rejects(user(uid, "update public.pickups set status = 'approved'"), denied);
    await assert.rejects(user(uid, "delete from public.review_log"), denied);
    await assert.rejects(user(uid, "insert into public.admins (user_id) values ($1)", [uid]), denied);
    await assert.rejects(user(uid, "update public.profiles set blocked = false"), denied);
    await assert.rejects(user(uid, "select * from private.rate_hits"), denied);
  }
});

test("users see only their own pickups, profile and photos; admins see all", async () => {
  await reset();
  await submit(ANA, { id: "a1" });
  await submit(BEN, { id: "b1" });
  await db.query("insert into storage.objects values ('pickup-photos', $1), ('pickup-photos', $2)", [ANA + "/a1.jpg", BEN + "/b1.jpg"]);
  assert.deepEqual((await user(ANA, "select id from public.pickups")).map((r) => r.id), ["a1"]);
  assert.deepEqual((await user(ANA, "select email from public.profiles")).map((r) => r.email), ["ana@x.com"]);
  assert.deepEqual((await user(ANA, "select name from storage.objects")).map((r) => r.name), [ANA + "/a1.jpg"]);
  assert.equal((await user(CAT, "select id from public.pickups")).length, 2);
  assert.equal((await user(CAT, "select name from storage.objects")).length, 2);
  await assert.rejects(user(ANA, "insert into storage.objects values ('pickup-photos', $1)", [ANA + "/x.jpg"]), /row-level security/);
});

test("only admins review; each decision is logged", async () => {
  await reset();
  await submit(ANA, { id: "r1" });
  assert.equal((await call(ANA, "review_pickup", "r1", "approved")).code, "forbidden");
  assert.equal((await call(ANA, "set_blocked", BEN, true)).code, "forbidden");
  assert.equal((await call(CAT, "review_pickup", "r1", "broken")).ok, true);
  const [p] = await user(ANA, "select status, reason, reviewed_at from public.pickups");
  assert.equal(p.status, "broken");
  assert.match(p.reason, /log this pickup again/);
  assert.ok(p.reviewed_at);
  const log = await user(CAT, "select reviewer, old_status, new_status from public.review_log");
  assert.deepEqual(log, [{ reviewer: CAT, old_status: "pending", new_status: "broken" }]);
  assert.equal((await user(ANA, "select * from public.review_log")).length, 0);
});

test("blocking takes effect immediately, also for admins", async () => {
  await reset();
  await submit(ANA);
  await call(CAT, "set_blocked", ANA, true);
  assert.equal((await user(ANA, "select * from public.pickups")).length, 0);
  assert.equal((await user(ANA, "select blocked from public.profiles"))[0].blocked, true);
  assert.equal((await submit(ANA)).code, "blocked");
  assert.equal((await call(ANA, "create_event", "x")).code, "blocked");
  await db.query("update public.profiles set blocked = true where id = $1", [CAT]);
  assert.equal((await call(CAT, "set_blocked", ANA, false)).code, "forbidden");
  assert.equal((await user(CAT, "select * from public.pickups")).length, 0);
});

test("events: members only, approved pickups count, no emails", async () => {
  await reset();
  const { event } = await call(ANA, "create_event", "=Beach day");
  assert.equal(event.name, "Beach day");
  assert.match(event.code, /^[A-HJ-NP-Z2-9]{6}$/);
  assert.equal((await user(BEN, "select * from public.events")).length, 0);
  assert.equal((await call(BEN, "event_stats", event.code)).code, "notmember");
  const out = await submit(BEN, { event: event.code });
  assert.match(out.flags[0], /Not a member/);
  assert.equal((await call(BEN, "join_event", event.code.toLowerCase())).ok, true);
  await submit(BEN, { id: "e1", event: event.code, weight: 2.5 });
  await submit(ANA, { event: event.code, weight: 3 });
  await call(CAT, "review_pickup", "e1", "approved");
  const s = await call(ANA, "event_stats", event.code);
  assert.equal(s.total, 2.5);
  assert.equal(s.pending, 3);
  assert.deepEqual(s.members.map((m) => [m.name, m.me]), [["ben", false], ["Ana", true]]);
  assert.ok(!JSON.stringify(s).includes("@"));
});

test("leaderboard badges: approved pickups only, and a streak is checked, not claimed", async () => {
  await reset();
  const { event } = await call(ANA, "create_event", "Badges");
  await call(BEN, "join_event", event.code);
  const badges = async () => Object.fromEntries((await call(BEN, "event_stats", event.code)).members.map((m) => [m.name, m.badges]));
  const noon = (d) => new Date(Date.UTC(2026, 11, d, 4)); // midday in Malaysia
  const types = ["plastic", "paper", "glass", "metal", "general"];
  for (let d = 1; d <= 6; d++) await submit(ANA, { id: "b" + d, type: types[d % 5], weight: 8, logged: noon(d) });
  assert.deepEqual(await badges(), { Ana: [], ben: [] });
  assert.equal((await call(ANA, "keep_streak", 5)).streakGoal, null); // six days
  // 00:30 on the 7th in Malaysia is still the 6th in UTC
  await submit(ANA, { id: "b7", weight: 8, logged: new Date(Date.UTC(2026, 11, 6, 16, 30)) });
  assert.equal((await call(ANA, "keep_streak", 9)).streakGoal, null);
  assert.equal((await call(ANA, "keep_streak", 5)).streakGoal, 5);
  assert.equal((await call(ANA, "keep_streak", 100)).streakGoal, 5); // a higher goal later doesn't lose it
  assert.equal((await call(ANA, "keep_streak", 0)).ok, false);
  assert.deepEqual((await badges()).Ana, ["streak"]);
  for (let d = 1; d <= 7; d++) await call(CAT, "review_pickup", "b" + d, "approved");
  assert.deepEqual(await badges(), { Ana: ["first", "streak", "heavy", "sort"], ben: [] });
  await call(CAT, "review_pickup", "b4", "rejected"); // breaks the streak, the total and the types
  assert.deepEqual((await badges()).Ana, ["first"]);
});

test("Cleanup Captain: two members with approved pickups in the event", async () => {
  await reset();
  const { event } = await call(CAT, "create_event", "Group"); // Cat starts it but logs nothing
  await call(ANA, "join_event", event.code);
  await call(BEN, "join_event", event.code);
  const has = async (uid) => (await call(uid, "keep_streak", 5)).badges.includes("captain");
  await submit(ANA, { id: "c1", event: event.code });
  await submit(ANA, { id: "c2", event: event.code });
  await submit(BEN, { id: "c3", event: event.code });
  await call(CAT, "review_pickup", "c1", "approved");
  await call(CAT, "review_pickup", "c2", "approved");
  assert.deepEqual([await has(ANA), await has(BEN), await has(CAT)], [false, false, false]); // only one person so far
  await call(CAT, "review_pickup", "c3", "approved");
  assert.deepEqual([await has(ANA), await has(BEN), await has(CAT)], [true, true, true]);
  const s = await call(BEN, "event_stats", event.code);
  assert.ok(s.members.every((m) => m.badges.includes("captain")));
});

test("Trusted Spotter: 25 clean approvals in a row", async () => {
  await reset();
  const trusted = async () => (await call(ANA, "keep_streak", 5)).badges.includes("trusted");
  await db.query(`insert into public.pickups (id, user_id, type, weight, logged_at, status)
    select 't' || i, $1, 'glass', 0.1, now() - interval '1 day' + i * interval '1 minute', 'approved' from generate_series(1, 26) i`, [ANA]);
  assert.equal(await trusted(), true);
  await db.query("update public.pickups set status = 'pending' where id = 't13'");
  assert.equal(await trusted(), true); // 25 left, and one in review doesn't break the run
  await db.query("update public.pickups set status = 'approved', flags = '{No photo date}' where id = 't13'");
  assert.equal(await trusted(), true); // a missing photo date is ignored
  await db.query("update public.pickups set flags = '{No photo date,Heavy: over 25 kg}' where id = 't13'");
  assert.equal(await trusted(), false);
  await db.query("update public.pickups set status = 'rejected', flags = '{}' where id = 't13'");
  assert.equal(await trusted(), false);
});

test("a past block is remembered for that person only, never on the leaderboard", async () => {
  await reset();
  const { event } = await call(ANA, "create_event", "Group");
  await call(BEN, "join_event", event.code);
  assert.equal((await call(ANA, "keep_streak", 5)).wasBlocked, false);
  await call(CAT, "set_blocked", ANA, true);
  assert.equal((await call(ANA, "keep_streak", 5)).code, "blocked");
  await call(CAT, "set_blocked", ANA, false);
  assert.equal((await call(ANA, "keep_streak", 5)).wasBlocked, true);
  assert.equal((await call(BEN, "keep_streak", 5)).wasBlocked, false);
  assert.doesNotMatch(JSON.stringify(await call(BEN, "event_stats", event.code)), /banned|block/i);
  assert.equal((await user(BEN, "select was_blocked from public.profiles where id = $1", [ANA])).length, 0);
  await assert.rejects(user(ANA, "update public.profiles set was_blocked = false"), denied);
  await db.query("update public.profiles set blocked = true where id = $1", [BEN]); // from the dashboard
  await db.query("update public.profiles set blocked = false where id = $1", [BEN]);
  assert.equal((await call(BEN, "keep_streak", 5)).wasBlocked, true);
});

test("wrong event codes count toward the join limit", async () => {
  await reset();
  for (let i = 0; i < 30; i++) assert.equal((await call(ANA, "join_event", "NOPE" + i)).code, "notfound");
  assert.equal((await call(ANA, "join_event", "NOPE")).code, "ratelimit");
  assert.equal((await call(BEN, "join_event", "NOPE")).code, "notfound");
});

test("the 21st upload in an hour is refused", async () => {
  await reset();
  for (let i = 0; i < 20; i++) assert.equal((await submit(ANA)).ok, true);
  assert.equal((await submit(ANA)).code, "ratelimit");
  assert.equal((await submit(BEN)).ok, true);
  const { rows } = await db.query("select flags from public.pickups where user_id = $1", [ANA]); // any order: times can tie
  assert.match(rows.flatMap((r) => r.flags).join(), /Many pickups: 20 /);
});

test("suspicious pickups are flagged and bad ones refused", async () => {
  await reset();
  const day = 864e5;
  await submit(ANA, { id: "orig", hash: "00000000000000ff" });
  assert.match((await submit(BEN, { hash: "00000000000000f0" })).flags.join(), /matches orig \(other user\)/);
  assert.deepEqual((await submit(BEN, { hash: "ffffffff00000000" })).flags, []);
  assert.match((await submit(ANA, { weight: 26 })).flags.join(), /Heavy/);
  assert.match((await submit(ANA, { taken: null })).flags.join(), /No photo date/);
  assert.match((await submit(ANA, { taken: new Date(Date.now() - 3 * day) })).flags.join(), /3 days/);
  for (const bad of [{ weight: 0 }, { weight: 501 }, { weight: "NaN" }, { type: "gold" }, { id: "../x" }])
    assert.equal((await submit(ANA, bad)).ok, false, JSON.stringify(bad));
});

test("retries don't duplicate, and nobody can reuse another person's pickup ID", async () => {
  await reset();
  await submit(ANA, { id: "same" });
  assert.equal((await submit(ANA, { id: "same" })).hasPhoto, false);
  await as("service_role", null, "select public.attach_photo($1, 'same')", [ANA]);
  assert.equal((await submit(ANA, { id: "same" })).hasPhoto, true);
  assert.equal((await submit(BEN, { id: "same" })).ok, false);
  assert.equal((await db.query("select * from public.pickups")).rows.length, 1);
});

test("a name can't be an email or a formula", async () => {
  await reset();
  assert.equal((await call(ANA, "set_name", "ana@x.com")).name, "ana");
  assert.equal((await call(ANA, "set_name", "=HYPERLINK(1)")).name, "HYPERLINK(1)");
  assert.equal((await call(ANA, "set_name", "")).name, "ana");
});
