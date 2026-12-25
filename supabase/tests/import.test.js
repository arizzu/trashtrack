/* Runs the real Migrate.gs on a pretend Sheet and Drive, and the real import function on a real (in-memory) database.
   Apps Script calls the network synchronously, which Node can't, so the script runs in a worker that waits for each reply. */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { newDatabase } from "./database.js";
import { handle } from "../functions/import-sheet/index.ts";

const TOKEN = "t".repeat(64);
const jpeg = "data:image/jpeg;base64," + Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]).toString("base64");
const t0 = new Date("2026-12-01T02:00:00Z");
const P = ["ID", "Logged at", "Email", "Name", "Type", "Weight (kg)", "Photo", "Photo link", "Photo taken", "Flags", "Status",
  "Reviewed by", "Reviewed at", "Reason", "Event", "Photo hash", "Photo file ID", "Thumb"];
const row = (id, email, o = {}) => { const r = { ID: id, "Logged at": t0, Email: email, Name: "Ana B", Type: "Plastic", "Weight (kg)": 2.5,
  Status: "Pending", "Photo file ID": "file-" + id, Thumb: jpeg, ...o }; return P.map((h) => r[h] ?? ""); };
const sheets = () => ({
  Users: [["Email", "Name", "First seen", "Blocked"], ["Ana@x.com", "Ana", t0, false], ["bad@x.com", "Bad", t0, true], ["", "", "", false]],
  Events: [["Code", "Name", "Created by", "Created at"], ["ABC234", "Beach", "Ana@x.com", t0]],
  Members: [["Event code", "Email", "Name", "Joined at"], ["ABC234", "Ana@x.com", "Ana", t0], ["ABC234", "ben@x.com", "Ben", t0]],
  Pickups: [P,
    row("p1", "Ana@x.com", { Status: "Approved", "Reviewed by": "ben@x.com", "Reviewed at": t0, Event: "ABC234", Flags: "Heavy\nNo photo date", "Photo hash": "00000000000000ff" }),
    row("p2", "Ana@x.com"),
    row("p3", "ben@x.com", { Name: "Ben", Status: "Broken photo", "Photo file ID": "", Thumb: "" }),
    row("p4", "ben@x.com", { Name: "Ben", "Photo file ID": "gone", Event: "ZZZZZZ" }),
    row("p5", "ben@x.com", { Name: "Ben", "Weight (kg)": 9999 })],
});

let db, files, created, sent;
const deps = () => ({ token: TOKEN,
  query: async (q, p) => (await db.query(q, p)).rows,
  createUser: async (email, name) => { created.push(email); await db.query("insert into auth.users values (gen_random_uuid(), $1::text, $2::text::jsonb)", [email, JSON.stringify({ full_name: name })]); },
  upload: async (path, b) => { files.set(path, b.length); } });
const post = (body, token = TOKEN, d = deps()) => handle(new Request("http://x", { method: "POST", body, headers: { "x-import-token": token } }), d);

function runScript(data, fn = "copyToSupabase") {
  const code = `
    const { parentPort, workerData: w } = require("node:worker_threads");
    const logs = []; const log = (...a) => logs.push(a.join(" "));
    const ctx = { console: { log, warn: log },
      PropertiesService: { getUserProperties: () => ({ getProperty: () => w.token }) },
      Utilities: { base64Encode: (b) => Buffer.from(b).toString("base64") },
      DriveApp: { getFileById: (id) => { if (id === "gone") throw new Error("gone"); return { getBlob: () => ({ getBytes: () => [255, 216, 1, 2, 255, 217] }) }; } },
      SpreadsheetApp: { getActive: () => ({ getSheetByName: (n) => ({ getLastRow: () => w.data[n].length, getDataRange: () => ({ getValues: () => w.data[n] }) }) }) },
      UrlFetchApp: { fetch: (url, o) => {
        const flag = new Int32Array(w.flag); Atomics.store(flag, 0, 0);
        parentPort.postMessage({ body: o.payload, token: o.headers["x-import-token"] });
        Atomics.wait(flag, 0, 0);
        const text = Buffer.from(new Uint8Array(w.out, 0, flag[1])).toString();
        return { getResponseCode: () => flag[0], getContentText: () => text };
      } } };
    try { require("node:vm").runInNewContext(w.script + ";" + w.fn + "()", ctx); } catch (e) { log("THROWN " + e.message); }
    parentPort.postMessage({ logs: logs.join("\\n") });`;
  const flag = new SharedArrayBuffer(8), out = new SharedArrayBuffer(1 << 20);
  return new Promise((resolve, reject) => {
    const w = new Worker(code, { eval: true, workerData: { data, fn, flag, out, token: TOKEN,
      script: readFileSync(new URL("../../backend/Migrate.gs", import.meta.url), "utf8") } });
    w.on("error", reject);
    w.on("message", async (m) => {
      if (m.logs !== undefined) return resolve(m.logs);
      sent.push(JSON.parse(m.body));
      const res = await post(m.body, m.token);
      const b = Buffer.from(await res.text());
      new Uint8Array(out).set(b);
      const f = new Int32Array(flag); f[1] = b.length;
      Atomics.store(f, 0, res.status); Atomics.notify(f, 0);
    });
  });
}
const rows = async (q) => (await db.query(q)).rows;

before(async () => { db = await newDatabase(); files = new Map(); created = []; sent = []; });
after(() => db.close());

test("a wrong or missing token is refused", async () => {
  assert.equal((await post("{}", "wrong")).status, 403);
  assert.equal((await post("{}", "")).status, 403);
  assert.equal((await post("{}", "", { ...deps(), token: "" })).status, 403);
});

test("copies people, events, pickups, photos and reviews, and reports what it couldn't", async () => {
  // Ana already signed in to the new app
  await db.query("insert into auth.users values (gen_random_uuid(), 'ana@x.com', '{\"full_name\":\"Ana New\"}')");
  const logs = await runScript(sheets());
  assert.deepEqual(created.sort(), ["bad@x.com", "ben@x.com"]);
  assert.deepEqual(await rows("select email, name, blocked from public.profiles order by email"), [
    { email: "ana@x.com", name: "Ana New", blocked: false }, { email: "bad@x.com", name: "Bad", blocked: true }, { email: "ben@x.com", name: "Ben", blocked: false }]);
  const p = await rows("select k.*, p.email from public.pickups k join public.profiles p on p.id = user_id order by k.id");
  assert.deepEqual(p.map((x) => [x.id, x.email, x.status, x.event_code, !!x.photo_path]), [
    ["p1", "ana@x.com", "approved", "ABC234", true], ["p2", "ana@x.com", "pending", null, true],
    ["p3", "ben@x.com", "broken", null, false], ["p4", "ben@x.com", "pending", null, false]]);
  assert.deepEqual(p[0].flags, ["Heavy", "No photo date"]);
  assert.equal(p[0].type, "plastic");
  assert.equal(+p[0].logged_at, +t0);
  assert.equal(+p[0].received_at, +t0);
  assert.equal(files.size, 4); // two photos, two thumbnails
  assert.deepEqual(await rows("select pickup_id, p.email, new_status from public.review_log l left join public.profiles p on p.id = reviewer order by 1"),
    [{ pickup_id: "p1", email: "ben@x.com", new_status: "approved" }, { pickup_id: "p3", email: null, new_status: "broken" }]);
  assert.equal((await rows("select * from public.event_members")).length, 2);
  assert.match(logs, /p4 \(row 5\): photo could not be read/);
  assert.match(logs, /p5.*numeric|p5.*overflow|p5.*check/);
  assert.match(logs, /DIFFERENCES/);
  assert.match(logs, /p5 \(row 6\): missing/);
});

test("running again adds only what is new and keeps reviews made in Supabase", async () => {
  await db.exec("update public.pickups set status = 'rejected', reason = 'Blurry' where id = 'p2'");
  const [ben] = await rows("select id from public.profiles where email = 'ben@x.com'");
  await db.query("insert into public.pickups (id, user_id, type, weight, logged_at) values ('mytest', $1, 'glass', 1, now())", [ben.id]);
  const data = sheets();
  data.Pickups = [P, data.Pickups[1], data.Pickups[2], data.Pickups[3],
    row("p4", "ben@x.com", { Name: "Ben", "Photo file ID": "", Status: "Approved" }), row("p6", "Ana@x.com")];
  created = []; sent = []; files.clear();
  const logs = await runScript(data);
  assert.deepEqual(created, []);
  assert.deepEqual(sent.filter((s) => s.action === "pickups").flatMap((s) => s.pickups.map((x) => x.id)), ["p4", "p6"]);
  assert.deepEqual((await rows("select id, status from public.pickups order by id")).map((x) => x.id + " " + x.status),
    ["mytest pending", "p1 approved", "p2 rejected", "p3 broken", "p4 approved", "p6 pending"]);
  assert.match(logs, /mytest {2}ben@x.com/);
  assert.match(logs, /p2 \(row 3\): pending here, rejected in Supabase/);
});

test("says DONE only when both sides match", async () => {
  const data = sheets();
  data.Pickups = [P, data.Pickups[1], row("p6", "Ana@x.com")];
  const logs = await runScript(data);
  assert.match(logs, /DONE: everything/);
  assert.match(logs, /Sheet: {4}2 pickups, 2\.5 kg approved\nSupabase: 2 of them, 2\.5 kg approved, 2 with photos/);
});
