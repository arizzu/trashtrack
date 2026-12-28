import { useCallback, useEffect, useState } from "react";
import { Header, Icon } from "../components.jsx";
import { BadgeIcons } from "../Badges.jsx";
import { kg, sum, demoMembers, counted } from "../lib.js";
import { cloudEnabled } from "../config.js";
import { api } from "../api.js";

function newCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 6; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}

function JoinForm({ onJoin, onCreate, busy, error }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
  return (
    <div className="screen">
      <Header title="Event" sub="Join a clean-up with your group's code." />
      <section className="glass rounded-[32px] p-5">
        <label htmlFor="joincode" className="font-bold text-sm uppercase tracking-wider text-[color:var(--ink-soft)]">Join code</label>
        <input id="joincode" value={clean} onChange={(e) => setCode(e.target.value)} placeholder="ABC123"
          autoCapitalize="characters" autoComplete="off" spellCheck="false" maxLength={6}
          className="mt-3 w-full h-20 rounded-3xl bg-white/80 border-2 border-[color:var(--leaf-soft)] focus:border-[color:var(--leaf)] text-center font-display font-extrabold text-4xl tracking-[0.3em] outline-none placeholder:text-gray-300" />
        <button className="press btn-primary w-full h-16 rounded-full mt-4 font-bold text-xl flex items-center justify-center gap-2"
          disabled={clean.length < 4 || busy} onClick={() => onJoin(clean)}>
          <Icon name={busy ? "Loader" : "LogIn"} size={26} className={busy ? "animate-spin" : ""} /> Join event
        </button>
        {error && <p className="text-sm font-semibold text-red-600 mt-3 text-center" role="alert">{error}</p>}
      </section>
      <div className="flex items-center gap-3 my-5 text-[color:var(--ink-soft)] text-sm font-semibold">
        <span className="flex-1 h-px bg-[color:var(--ring-track)]" />or<span className="flex-1 h-px bg-[color:var(--ring-track)]" />
      </div>
      {cloudEnabled && (
        <input id="eventname" value={name} onChange={(e) => setName(e.target.value)} maxLength={60}
          placeholder="Event name (optional)"
          className="glass w-full h-14 rounded-full px-5 mb-3 bg-transparent font-semibold outline-none text-center" />
      )}
      <button className="press glass w-full h-16 rounded-full font-bold text-lg text-[color:var(--leaf-deep)] flex items-center justify-center gap-2"
        disabled={busy} onClick={() => onCreate(name)}>
        <Icon name="Sparkles" size={24} /> Start a new event
      </button>
    </div>
  );
}

export default function Event({ logs, badges, settings, setSettings, event, setEvent }) {
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stats, setStats] = useState(null); // cloud mode: { total, pending, members }
  const [loading, setLoading] = useState(false);

  const loadStats = useCallback(async () => {
    if (!cloudEnabled || !event) return;
    setLoading(true);
    try {
      const out = await api("eventStats", { code: event.code });
      setStats(out);
      setError("");
      const mine = out.members.find((m) => m.me)?.badges; // so Home shows Cleanup Captain straight away
      if (mine) setSettings((s) => ({ ...s, captain: mine.includes("captain") }));
      // organisers may rename the event
      if (out.event && out.event.name !== event.name) setEvent((e) => (e ? { ...e, name: out.event.name } : e));
    } catch (err) {
      setError(err.message);
      if (err.code === "notfound" || err.code === "notmember") setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [event, setEvent, setSettings]);

  useEffect(() => { loadStats(); }, [loadStats]);

  const join = async (code) => {
    if (!cloudEnabled) return setEvent({ code, name: "", joinedAt: Date.now() });
    setBusy(true); setError("");
    try {
      const out = await api("joinEvent", { code, userName: settings.name });
      setEvent({ ...out.event, joinedAt: Date.now() });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  const create = async (name) => {
    if (!cloudEnabled) return setEvent({ code: newCode(), name: "", joinedAt: Date.now(), host: true });
    setBusy(true); setError("");
    try {
      const out = await api("createEvent", { name, userName: settings.name });
      setEvent({ ...out.event, joinedAt: Date.now(), host: true });
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  if (!event) return <JoinForm onJoin={join} onCreate={create} busy={busy} error={error} />;

  // members and totals: real (approved pickups) when the cloud is on, sample teammates otherwise
  let members, combined, pending = 0, mine;
  if (cloudEnabled) {
    members = stats ? stats.members : [];
    combined = stats ? stats.total : 0;
    pending = stats ? stats.pending : 0;
    mine = members.find((m) => m.me);
  } else {
    const mineKg = sum(counted(logs).filter((l) => l.ts >= event.joinedAt));
    members = [{ name: (settings.name || "You") + " (you)", kg: mineKg, me: true }, ...demoMembers(event.code)].sort((a, b) => b.kg - a.kg);
    combined = members.reduce((a, m) => a + m.kg, 0);
    mine = members[0] && members.find((m) => m.me);
  }

  const myBadges = badges.filter((b) => b.earned).map((b) => b.id);

  const copy = () => {
    try {
      navigator.clipboard.writeText(event.code).then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }, () => {});
    } catch { /* clipboard not available */ }
  };

  return (
    <div className="screen">
      <header className="mb-5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display font-extrabold text-3xl">Event</h1>
          {event.name && <p className="text-[color:var(--ink-soft)] mt-1 truncate">{event.name}</p>}
        </div>
        {cloudEnabled && (
          <button className="press glass w-12 h-12 rounded-full grid place-items-center text-[color:var(--leaf-deep)] shrink-0"
            aria-label="Refresh totals" disabled={loading} onClick={loadStats}>
            <Icon name="RefreshCw" size={22} className={loading ? "animate-spin" : ""} />
          </button>
        )}
      </header>

      <section className="rounded-[32px] p-6 text-white text-center btn-primary">
        <div className="text-sm font-bold uppercase tracking-wider opacity-90">Group total</div>
        <div className="font-display font-extrabold tnum leading-none mt-2" style={{ fontSize: "clamp(56px, 20vw, 84px)" }}>
          {cloudEnabled && !stats ? "…" : kg(combined)}
        </div>
        <div className="font-bold text-lg">kg verified together</div>
        <div className="mt-2 text-sm opacity-90">
          {members.length} {members.length === 1 ? "person" : "people"} · you added {kg(mine ? mine.kg : 0)} kg
          {pending > 0 && <> · {kg(pending)} kg in review</>}
        </div>
      </section>

      {error && <p className="text-sm font-semibold text-red-600 mt-3 text-center" role="alert">{error}</p>}

      <button className="press glass w-full rounded-3xl p-4 mt-4 flex items-center justify-between" onClick={copy} aria-label="Copy join code">
        <div className="text-left">
          <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Join code</div>
          <div className="font-display font-extrabold text-3xl tracking-[0.25em] select-all">{event.code}</div>
        </div>
        <span className="flex items-center gap-2 font-semibold text-[color:var(--leaf-deep)]">
          <Icon name={copied ? "Check" : "Copy"} size={22} /> {copied ? "Copied" : "Copy"}
        </span>
      </button>

      <h2 className="font-display font-bold text-xl mt-6 mb-3">Leaderboard</h2>
      <ul className="flex flex-col gap-2 list-in">
        {members.map((m, i) => (
          <li key={m.name + i} className={"glass rounded-3xl p-3 flex items-center gap-3 " + (m.me ? "ring-2 ring-[color:var(--leaf)]" : "")}>
            <span className="w-10 h-10 rounded-full grid place-items-center font-bold bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] tnum">{i + 1}</span>
            <span className="flex-1 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="max-w-full font-semibold truncate">{m.name}{cloudEnabled && m.me ? " (you)" : ""}</span>
              <BadgeIcons ids={m.me ? myBadges : m.badges} />
            </span>
            <span className="shrink-0 font-display font-extrabold tnum text-lg">{kg(m.kg)} kg</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-[color:var(--ink-soft)] mt-3 text-center">
        {cloudEnabled
          ? "Only pickups the organisers have verified count toward the group total."
          : "Teammates shown are sample data. Live group syncing needs the shared server."}
      </p>

      <button className="press w-full h-14 rounded-full mt-6 font-bold text-red-600 bg-white/70" onClick={() => { setEvent(null); setStats(null); }}>Leave event</button>
    </div>
  );
}
