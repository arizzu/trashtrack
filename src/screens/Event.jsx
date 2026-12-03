import { useState } from "react";
import { Header, Icon } from "../components.jsx";
import { kg, sum, demoMembers } from "../lib.js";

function newCode() {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let c = "";
  for (let i = 0; i < 6; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}

function JoinForm({ setEvent }) {
  const [code, setCode] = useState("");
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
          disabled={clean.length < 4} onClick={() => setEvent({ code: clean, joinedAt: Date.now() })}>
          <Icon name="LogIn" size={26} /> Join event
        </button>
      </section>
      <div className="flex items-center gap-3 my-5 text-[color:var(--ink-soft)] text-sm font-semibold">
        <span className="flex-1 h-px bg-[color:var(--ring-track)]" />or<span className="flex-1 h-px bg-[color:var(--ring-track)]" />
      </div>
      <button className="press glass w-full h-16 rounded-full font-bold text-lg text-[color:var(--leaf-deep)] flex items-center justify-center gap-2"
        onClick={() => setEvent({ code: newCode(), joinedAt: Date.now(), host: true })}>
        <Icon name="Sparkles" size={24} /> Start a new event
      </button>
    </div>
  );
}

export default function Event({ logs, settings, event, setEvent }) {
  const [copied, setCopied] = useState(false);
  if (!event) return <JoinForm setEvent={setEvent} />;

  const mine = sum(logs.filter((l) => l.ts >= event.joinedAt));
  const members = [{ name: (settings.name || "You") + " (you)", kg: mine, me: true }, ...demoMembers(event.code)]
    .sort((a, b) => b.kg - a.kg);
  const combined = members.reduce((a, m) => a + m.kg, 0);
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
      <Header title="Event" />
      <section className="rounded-[32px] p-6 text-white text-center btn-primary">
        <div className="text-sm font-bold uppercase tracking-wider opacity-90">Group total</div>
        <div className="font-display font-extrabold tnum leading-none mt-2" style={{ fontSize: "clamp(56px, 20vw, 84px)" }}>{kg(combined)}</div>
        <div className="font-bold text-lg">kg collected together</div>
        <div className="mt-2 text-sm opacity-90">{members.length} people · you added {kg(mine)} kg</div>
      </section>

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
          <li key={m.name} className={"glass rounded-3xl p-3 flex items-center gap-3 " + (m.me ? "ring-2 ring-[color:var(--leaf)]" : "")}>
            <span className="w-10 h-10 rounded-full grid place-items-center font-bold bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] tnum">{i + 1}</span>
            <span className="flex-1 min-w-0 font-semibold truncate">{m.name}</span>
            <span className="font-display font-extrabold tnum text-lg">{kg(m.kg)} kg</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-[color:var(--ink-soft)] mt-3 text-center">Teammates shown are sample data. Live group syncing needs a shared server.</p>

      <button className="press w-full h-14 rounded-full mt-6 font-bold text-red-600 bg-white/70" onClick={() => setEvent(null)}>Leave event</button>
    </div>
  );
}
