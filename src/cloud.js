import { useCallback, useEffect, useRef, useState } from "react";
import { api, readSession, writeSession } from "./api.js";
import { cloudEnabled } from "./config.js";

/* Keeps this phone in step with the admin Sheet.
   - New pickups are saved locally first (sync: "queued"), then uploaded one by one.
   - Uploads retry when the phone comes back online, every minute, and after each save.
   - Review results (approved / rejected + reason) are pulled down every few minutes. */
export function useCloud({ logs, setLogs, settings }) {
  const [session, setSessionState] = useState(readSession);
  const [sync, setSync] = useState({ busy: false, error: "", code: "" });
  const running = useRef(false);
  const logsRef = useRef(logs);
  logsRef.current = logs;
  const nameRef = useRef(settings.name);
  nameRef.current = settings.name;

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
          name: nameRef.current,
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

  const refreshStatuses = useCallback(async () => {
    if (!cloudEnabled || !readSession()) return;
    try {
      const { items } = await api("mine");
      const byId = new Map(items.map((i) => [i.id, i]));
      setLogs((all) => {
        let changed = false;
        const next = all.map((x) => {
          const s = byId.get(x.id);
          if (!s || (s.status === x.status && s.reason === (x.reason || ""))) return x;
          changed = true;
          return { ...x, sync: "sent", status: s.status, reason: s.reason };
        });
        return changed ? next : all;
      });
    } catch (err) {
      if (err.code === "auth" || err.code === "blocked") handleError(err);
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

  const queued = logs.filter((l) => l.sync === "queued").length;
  return { session, setSession, sync, queued, upload, syncNow };
}
