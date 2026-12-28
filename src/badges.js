/* The badges and the rules for earning them.
   The leaderboard's copy of these rules is in supabase/migrations (the files from 20261228). */
import { TYPES, kg, sum, dayKey, counted } from "./lib.js";
import { cloudEnabled } from "./config.js";

export const STREAK_DAYS = 7;
export const HEAVY_KG = 50;
export const TRUSTED_RUN = 25;

export const BADGES = [
  { id: "first", name: "First Pickup", about: "Log your first litter pickup with a photo and have it approved by an organiser." },
  { id: "streak", name: "Streak Keeper", about: `Close your daily goal ring for ${STREAK_DAYS} days in a row.` },
  { id: "heavy", name: "Heavy Lifter", about: `Remove and log ${HEAVY_KG} kg of litter approved by an organiser.` },
  { id: "sort", name: "Sort Master", about: "Log at least one approved pickup in every category: plastic, paper, glass, metal and general." },
  { id: "captain", name: "Cleanup Captain", about: "Start a clean-up event, or join one with its code, and get pickups approved together with a teammate." },
  { id: "trusted", name: "Trusted Spotter", about: `Get ${TRUSTED_RUN} pickups in a row approved with no duplicate, broken photo or other warnings. A missing photo date is fine.` },
];

// Hidden until earned, and only ever shown on the person's own Home screen, never on the leaderboard.
export const SECRET_BADGE = { id: "banned", name: "Banned from the Bin",
  about: "Somehow got blocked by an organiser. Not quite the leaderboard spot you were aiming for." };

// The most days in a row that reached the goal, and the run still going (today may not be done yet).
// Uses the same pickups as the ring: everything except rejected ones.
export function goalStreak(logs, goal, now = Date.now()) {
  const perDay = new Map();
  for (const l of counted(logs)) perDay.set(dayKey(l.ts), (perDay.get(dayKey(l.ts)) || 0) + (Number(l.weight) || 0));
  const closed = (d) => goal > 0 && Math.round((perDay.get(d.toDateString()) || 0) * 10) / 10 >= goal;
  const back = (d) => { d.setDate(d.getDate() - 1); return d; };
  const runFrom = (d) => { let n = 0; while (closed(d)) { n++; back(d); } return n; };
  let best = 0;
  for (const day of perDay.keys()) best = Math.max(best, runFrom(new Date(day)));
  const today = new Date(now);
  return { best, current: runFrom(closed(today) ? today : back(today)) };
}

// Some phones leave the date out of photos, so that warning doesn't count against Trusted Spotter.
const isClean = (l) => (l.flags || []).every((f) => f === "No photo date");

// Reviewed pickups in a row that were approved with no other flags: the longest run, and the latest one.
export function cleanRun(logs) {
  let best = 0, current = 0;
  for (const l of [...logs].sort((a, b) => a.ts - b.ts)) {
    if (l.status === "pending") continue; // not reviewed yet
    current = (l.status === "approved" || !l.status) && isClean(l) ? current + 1 : 0;
    best = Math.max(best, current);
  }
  return { best, current };
}

/* Each badge with { earned, progress }.
   settings.streakGoal is the goal the streak was earned with, so raising the goal later doesn't take the badge away.
   settings.captain and settings.wasBlocked come from the server: the phone can't work them out. */
export function badgesFor(logs, settings, { reviewed = cloudEnabled, now } = {}) {
  const ok = reviewed ? logs.filter((l) => l.status === "approved") : logs; // no organisers in local-only mode
  const total = Math.round(sum(ok) * 10) / 10;
  const types = TYPES.filter((t) => ok.some((l) => l.type === t.id)).length;
  const streak = goalStreak(logs, settings.goal, now);
  const kept = settings.streakGoal > 0 && goalStreak(logs, settings.streakGoal, now).best >= STREAK_DAYS;
  const clean = cleanRun(logs);
  const state = {
    first: { earned: ok.length > 0, progress: logs.some((l) => l.status === "pending") ? "Waiting for approval" : "No approved pickups yet" },
    streak: { earned: kept || streak.best >= STREAK_DAYS, progress: `${streak.current} of ${STREAK_DAYS} days` },
    heavy: { earned: total >= HEAVY_KG, progress: `${kg(total)} of ${HEAVY_KG} kg approved` },
    sort: { earned: types === TYPES.length, progress: `${types} of ${TYPES.length} categories approved` },
    captain: { earned: Boolean(settings.captain), progress: "No shared approved pickups yet" },
    trusted: { earned: clean.best >= TRUSTED_RUN, progress: `${clean.current} of ${TRUSTED_RUN} in a row` },
  };
  const list = BADGES.map((b) => ({ ...b, ...state[b.id] }));
  return settings.wasBlocked ? [...list, { ...SECRET_BADGE, earned: true, progress: "" }] : list;
}
