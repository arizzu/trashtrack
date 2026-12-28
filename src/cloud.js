import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, readSession, writeSession } from "./api.js";
import { cloudEnabled } from "./config.js";
import { goalStreak, STREAK_DAYS } from "./badges.js";
import { toThumb } from "./photo.js";

/* Keeps this phone in step with the database (Supabase).
   - New pickups are saved locally first (sync: "queued"), then uploaded one by one.
   - Uploads retry when the phone comes back online, every minute, and after each save.
   - Review results (approved / rejected + reason) are pulled down every few minutes. */
export function useCloud({ logs, setLogs, settings, setSettings }) {
  const [session, setSessionState] = useState(readSession);
  const [sync, setSync] = useState({ busy: false, error: "", code: "" });
  const [restoring, setRestoring] = useState(false);
  const running = useRef(false);
  const pulling = useRef(false);
  const noPhoto = useRef(new Set()); // restored pickups whose photo is gone, so we stop asking
  const logsRef = useRef(logs);
  logsRef.current = logs;

  const setSession = useCallback((s) => { writeSession(s); setSessionState(s); }, []);

  const handleError = useCallback((err) => {
    if (err.code === "auth" || err.code === "blocked") setSession(null);
    setSync({ busy: false, error: err.message, code: err.code || "" });
  }, [setSession]);

  const upload = useCallback(async () => {
    if (!cloudEnabled || !readSession() || running.current) return;
    running.current = true;
    setSync((s) => ({ ...s, busy: true }));
    try {
      // oldest first, one at a time, so a dropped connection never loses order
      const queue = logsRef.current.filter((l) => l.sync === "queued").sort((a, b) => a.ts - b.ts);
      for (const l of queue) {
        const out = await api("submit", {
          pickup: { id: l.id, type: l.type, weight: l.weight, photo: l.photo, thumb: l.thumb, hash: l.hash,
            takenAt: l.takenAt, loggedAt: l.ts, eventCode: l.eventCode },
        });
        // once uploaded, keep only the small thumbnail on the phone to save space
        setLogs((all) => all.map((x) => x.id === l.id
          ? { ...x, sync: "sent", status: out.status || "pending", flags: out.flags || [], photo: x.thumb || x.photo }
          : x));
      }
      setSync({ busy: false, error: "", code: "" });
    } catch (err) {
      handleError(err);
    } finally {
      running.current = false;
    }
  }, [setLogs, handleError]);

  // The database is the master copy. Pull this user's pickups: update review results, add pickups this
  // phone doesn't have (cleared storage, signed in again, another phone), drop ones the admins deleted.
  const refreshStatuses = useCallback(async () => {
    if (!cloudEnabled || !readSession() || pulling.current) return;
    pulling.current = true;
    setRestoring(logsRef.current.length === 0);
    try {
      const { items } = await api("mine");
      const byId = new Map(items.map((i) => [i.id, i]));
      setLogs((all) => {
        let changed = false;
        const next = [];
        for (const x of all) {
          const s = byId.get(x.id);
          if (!s) {
            if (x.sync === "sent") { changed = true; continue; } // deleted by the organisers
            next.push(x);
          } else if (s.status === x.status && (s.reason || "") === (x.reason || "")) {
            next.push(x);
          } else {
            changed = true;
            next.push({ ...x, sync: "sent", status: s.status, reason: s.reason });
          }
        }
        const have = new Set(all.map((x) => x.id));
        for (const s of items) {
          if (have.has(s.id)) continue;
          changed = true;
          next.push({ id: s.id, ts: s.ts, type: s.type, weight: s.weight, eventCode: s.eventCode || "",
            flags: s.flags || [], status: s.status, reason: s.reason, sync: "sent", photo: "" });
        }
        return changed ? next.sort((a, b) => b.ts - a.ts) : all;
      });

      // photos for restored pickups, fetched separately so the status check above stays quick
      const missing = items.filter((s) => !noPhoto.current.has(s.id)
        && !logsRef.current.some((x) => x.id === s.id && x.photo)).map((s) => s.id).slice(-100); // newest first
      if (missing.length) {
        const res = await api("thumbs", { ids: missing });
        const thumbs = new Map();
        for (const s of res.items) {
          if (s.thumb === undefined) continue; // no connection: try again next time
          if (!s.thumb) { noPhoto.current.add(s.id); continue; }
          try { thumbs.set(s.id, await toThumb(s.thumb)); } catch { noPhoto.current.add(s.id); }
        }
        if (thumbs.size) setLogs((all) => all.map((x) => (thumbs.has(x.id) && !x.photo ? { ...x, photo: thumbs.get(x.id) } : x)));
      }
    } catch (err) {
      if (err.code === "auth" || err.code === "blocked") handleError(err);
      else console.warn("Could not load pickups:", err.message);
    } finally {
      pulling.current = false;
      setRestoring(false);
    }
  }, [setLogs, handleError]);

  const syncNow = useCallback(async () => { await upload(); await refreshStatuses(); }, [upload, refreshStatuses]);

  useEffect(() => {
    if (!cloudEnabled || !session) return;
    syncNow();
    const onOnline = () => syncNow();
    window.addEventListener("online", onOnline);
    const up = setInterval(upload, 60 * 1000);
    const st = setInterval(refreshStatuses, 3 * 60 * 1000);
    return () => { window.removeEventListener("online", onOnline); clearInterval(up); clearInterval(st); };
  }, [session, syncNow, upload, refreshStatuses]);

  // a changed name is sent once typing stops, so leaderboards show it
  useEffect(() => {
    if (!cloudEnabled || !session) return;
    const t = setTimeout(() => api("setName", { name: settings.name }).catch(() => {}), 1500);
    return () => clearTimeout(t);
  }, [session, settings.name]);

  const queued = logs.filter((l) => l.sync === "queued").length;

  // Two badges need the server. Streak Keeper depends on the daily goal, which only the phone knows. Once every pickup is uploaded, the
  // server checks the streak and remembers the goal it was earned with: for the leaderboard and for new phones.
  // Cleanup Captain depends on teammates' pickups, which only the server can see.
  const hasStreak = useMemo(() => goalStreak(logs, settings.goal).best >= STREAK_DAYS, [logs, settings.goal]);
  const approved = logs.filter((l) => l.status === "approved").length;
  useEffect(() => {
    if (!cloudEnabled || !session || queued) return;
    const t = setTimeout(() => api("keepStreak", { goal: settings.goal }).then(
      ({ streakGoal, badges, wasBlocked }) => setSettings((s) => ({ ...s, streakGoal, wasBlocked: Boolean(wasBlocked),
        captain: badges ? badges.includes("captain") : s.captain })), () => {}), 2000);
    return () => clearTimeout(t);
  }, [session, queued, hasStreak, approved, settings.goal, setSettings]);

  return { session, setSession, sync, queued, upload, syncNow, restoring };
}
