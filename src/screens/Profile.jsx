import { useState } from "react";
import { Header, Icon, Stepper } from "../components.jsx";
import { kg, sum, dayKey } from "../lib.js";

function streakDays(logs) {
  const days = new Set(logs.map((l) => dayKey(l.ts)));
  let streak = 0;
  const d = new Date();
  if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
  while (days.has(d.toDateString())) {
    streak++;
    d.setDate(d.getDate() - 1);
  }
  return streak;
}

export default function Profile({ logs, settings, setSettings, onReset }) {
  const [confirm, setConfirm] = useState(false);
  const step = (d) => setSettings((s) => ({ ...s, goal: Math.max(0.5, Math.min(200, Math.round((s.goal + d) * 2) / 2)) }));

  const streak = streakDays(logs);
  const perDay = new Map();
  logs.forEach((l) => perDay.set(dayKey(l.ts), (perDay.get(dayKey(l.ts)) || 0) + Number(l.weight)));
  const goalDays = [...perDay.values()].filter((v) => v >= settings.goal).length;
  const stats = [
    ["Total", kg(sum(logs)) + " kg"],
    ["Streak", streak + (streak === 1 ? " day" : " days")],
    ["Goals hit", String(goalDays)],
  ];

  return (
    <div className="screen">
      <Header title="Profile" />
      <section className="glass rounded-[32px] p-5 flex items-center gap-4">
        <div className="w-16 h-16 rounded-full btn-primary grid place-items-center font-display font-extrabold text-2xl shrink-0">
          {(settings.name || "?").trim().charAt(0).toUpperCase() || "?"}
        </div>
        <label className="flex-1 min-w-0">
          <span className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Your name</span>
          <input id="name" value={settings.name} onChange={(e) => setSettings((s) => ({ ...s, name: e.target.value }))}
            className="w-full h-12 bg-transparent font-display font-bold text-2xl outline-none border-b-2 border-[color:var(--leaf-soft)] focus:border-[color:var(--leaf)]" />
        </label>
      </section>

      <section className="grid grid-cols-3 gap-3 mt-4">
        {stats.map(([k, v]) => (
          <div key={k} className="glass rounded-3xl p-3 text-center">
            <div className="font-display font-extrabold text-xl tnum">{v}</div>
            <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)] mt-1">{k}</div>
          </div>
        ))}
      </section>

      <h2 className="font-display font-bold text-xl mt-7 mb-3 flex items-center gap-2"><Icon name="Settings" size={22} /> Settings</h2>
      <section className="glass rounded-3xl p-4">
        <div className="font-bold">Daily goal</div>
        <div className="text-sm text-[color:var(--ink-soft)] mb-3">How many kg you aim to collect each day.</div>
        <Stepper size="md" step={0.5} label="goal" onStep={step}
          value={<span className="font-display font-extrabold text-4xl tnum">{kg(settings.goal)}<span className="text-lg"> kg</span></span>} />
      </section>

      <section className="glass rounded-3xl p-4 mt-4 flex gap-3 items-start">
        <span className="text-[color:var(--leaf)] mt-0.5"><Icon name="Smartphone" size={24} /></span>
        <p className="text-sm text-[color:var(--ink-soft)]">
          <b className="text-[color:var(--ink)]">Install the app:</b> in your phone browser, open the menu and choose
          “Add to Home screen”. It works offline once installed.
        </p>
      </section>

      {confirm ? (
        <div className="glass rounded-3xl p-4 mt-6 pop-in">
          <p className="font-bold">Delete all {logs.length} pickups and reset settings?</p>
          <p className="text-sm text-[color:var(--ink-soft)]">This can't be undone.</p>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <button className="press h-14 rounded-full font-bold bg-white/80" onClick={() => setConfirm(false)}>Keep</button>
            <button className="press h-14 rounded-full font-bold bg-red-600 text-white" onClick={() => { onReset(); setConfirm(false); }}>Delete all</button>
          </div>
        </div>
      ) : (
        <button className="press w-full h-14 rounded-full mt-6 font-bold text-red-600 bg-white/70" onClick={() => setConfirm(true)}>Clear all data</button>
      )}
    </div>
  );
}
