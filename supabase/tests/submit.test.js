/* The real submit function against the real database functions; only sign-in and file storage are faked. */
import { test, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { newDatabase } from "./database.js";
import { handle } from "../functions/submit/index.ts";

const ANA = "00000000-0000-4000-8000-00000000000a";
let db, files, storageDown;
const jpeg = (n = 3000) => { const b = Buffer.alloc(n, 7); b[0] = 0xff; b[1] = 0xd8; b[n - 2] = 0xff; b[n - 1] = 0xd9; return b; };
const url = (b) => "data:image/jpeg;base64," + b.toString("base64");
const deps = {
  userId: async (t) => (t === "ana" ? ANA : null),
  rpc: async (fn, args) => {
    const k = Object.keys(args);
    return (await db.query(`select public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`)}) as r`, Object.values(args))).rows[0].r;
  },
  upload: async (path, bytes) => { if (storageDown) throw new Error("storage down"); files.set(path, bytes.length); },
};
const send = async (pickup, token = "ana") => {
  const res = await handle(new Request("http://x/submit", { method: "POST", body: JSON.stringify({ pickup }),
    headers: token ? { Authorization: "Bearer " + token } : {} }), deps);
  return { status: res.status, ...(await res.json()) };
};
const good = (o) => ({ id: "p1", type: "glass", weight: 1.2, photo: url(jpeg()), thumb: url(jpeg(500)),
  hash: "00000000000000ff", takenAt: Date.now(), loggedAt: Date.now(), eventCode: "", ...o });
const count = async () => (await db.query("select count(*)::int as n from public.pickups")).rows[0].n;

before(async () => { db = await newDatabase(); await db.query("insert into auth.users values ($1, 'ana@x.com')", [ANA]); });
beforeEach(async () => { files = new Map(); storageDown = false; await db.exec("delete from public.pickups"); });

test("saves the pickup, photo and thumbnail under the user's own folder", async () => {
  const out = await send(good());
  assert.deepEqual([out.ok, out.status, out.flags, out.hasPhoto], [true, "pending", [], true]);
  assert.deepEqual([...files], [[`${ANA}/p1.jpg`, 3000], [`${ANA}/thumbs/p1.jpg`, 500]]);
  assert.equal((await db.query("select photo_path from public.pickups")).rows[0].photo_path, `${ANA}/p1.jpg`);
});

test("without a valid sign-in nothing is saved", async () => {
  for (const t of [null, "junk"]) assert.equal((await send(good(), t)).code, "auth");
  assert.equal(await count() + files.size, 0);
});

test("if storing the photo fails, the retry finishes the job without a duplicate", async (t) => {
  t.mock.method(console, "error", () => {});
  storageDown = true;
  assert.equal((await send(good())).ok, false);
  storageDown = false;
  assert.equal((await send(good())).hasPhoto, true);
  assert.equal(files.size, 2);
  files.clear();
  assert.equal((await send(good())).ok, true); // already complete: photo not replaced
  assert.equal(files.size + await count(), 1);
});

test("refuses bad input before storing anything", async () => {
  for (const bad of [{ photo: "" }, { photo: "data:image/svg+xml;base64,AAAA" }, { photo: url(jpeg(2_100_000)) },
    { weight: "x" }, { id: "../../evil" }, { type: "gold" }, { id: null }])
    assert.equal((await send(good(bad))).ok, false, JSON.stringify(bad).slice(0, 60));
  assert.equal((await send(null)).ok, false);
  assert.equal(await count() + files.size, 0);
});

test("flags a photo that looks incomplete", async () => {
  assert.match((await send(good({ photo: url(Buffer.alloc(4096, 1)) }))).flags[0], /may be broken \(4 KB\)/);
});
