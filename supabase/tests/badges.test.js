/* The badge rules on the phone (src/badges.js) */
import { test } from "node:test";
import assert from "node:assert/strict";
import { BADGES, badgesFor, cleanRun, goalStreak } from "../../src/badges.js";

const now = new Date(2026, 11, 28, 15).getTime();
const ago = (days) => new Date(2026, 11, 28 - days, 10).getTime();
const log = (o) => ({ ts: ago(0), type: "plastic", weight: 1, status: "approved", ...o });
const week = (o) => [1, 2, 3, 4, 5, 6, 7].map((d) => log({ ts: ago(d), weight: 5, status: "pending", ...o }));
const earned = (logs, settings = { goal: 5 }) =>
  badgesFor(logs, settings, { reviewed: true, now }).filter((b) => b.earned).map((b) => b.id);

test("nothing is earned before an organiser approves", () => {
  assert.deepEqual(earned([]), []);
  assert.deepEqual(earned([log({ status: "pending", weight: 60 }), log({ status: "rejected" })]), []);
  assert.deepEqual(earned([log()]), ["first"]);
});

test("Heavy Lifter needs 50 approved kg, Sort Master all five types", () => {
  assert.deepEqual(earned([log({ weight: 49.9 })]), ["first"]);
  assert.deepEqual(earned([log({ weight: 49.9 }), log({ weight: 0.1 })]), ["first", "heavy"]);
  const all = ["plastic", "paper", "glass", "metal", "general"].map((type) => log({ type }));
  assert.deepEqual(earned(all), ["first", "sort"]);
  assert.deepEqual(earned(all.slice(1)), ["first"]);
});

test("Streak Keeper needs seven days in a row, and survives a higher goal", () => {
  assert.deepEqual(earned(week()), ["streak"]);
  assert.deepEqual(earned(week().slice(1)), []);
  assert.deepEqual(earned(week().map((l, i) => (i === 3 ? { ...l, status: "rejected" } : l))), []);
  assert.deepEqual(earned(week(), { goal: 8 }), []);
  assert.deepEqual(earned(week(), { goal: 8, streakGoal: 5 }), ["streak"]);
  assert.deepEqual(goalStreak(week().slice(0, 3), 5, now), { best: 3, current: 3 }); // today isn't over yet
  const parts = [1.1, 2.2, 1.7].map((weight) => log({ weight })); // adds up to 5, despite rounding in JavaScript
  assert.equal(goalStreak(parts, 5, now).current, 1);
});

test("Trusted Spotter needs 25 clean approvals in a row; pickups in review don't break it", () => {
  const run = (n) => Array.from({ length: n }, (_, i) => log({ ts: ago(0) + i * 1000, weight: 0.1, flags: [] }));
  assert.ok(earned(run(25)).includes("trusted"));
  assert.ok(!earned(run(24)).includes("trusted"));
  const with13th = (o) => run(26).map((l, i) => (i === 12 ? { ...l, ...o } : l));
  assert.ok(earned(with13th({ status: "pending" })).includes("trusted"));
  assert.ok(earned(with13th({ flags: ["No photo date"] })).includes("trusted"));
  for (const o of [{ flags: ["No photo date", "Heavy: over 25 kg"] }, { flags: ["Duplicate photo: matches x (own)"] }, { status: "rejected" }, { status: "broken" }])
    assert.deepEqual(cleanRun(with13th(o)), { best: 13, current: 13 });
});

test("Cleanup Captain is decided by the server", () => {
  assert.deepEqual(earned([], { goal: 5, captain: true }), ["captain"]);
});

test("the hidden badge isn't listed until it is earned", () => {
  assert.equal(badgesFor([], { goal: 5 }).length, 6);
  assert.deepEqual(earned([], { goal: 5, wasBlocked: true }), ["banned"]);
  assert.ok(!BADGES.some((b) => b.id === "banned"), "the leaderboard only shows badges in BADGES");
});
