import { useEffect, useMemo, useState } from "react";
import {
  Camera, Check, Circle, Copy, CupSoda, Cylinder, History, House, Loader, LogIn, Minus, Newspaper, Plus,
  Settings, Smartphone, Sparkles, Sprout, Trash2, User, Users, Wine, X,
} from "lucide-react";
import { kg, typeOf, dayLabel, timeStr, useHold } from "./lib.js";

const ICONS = {
  Camera, Check, Circle, Copy, CupSoda, Cylinder, History, House, Loader, LogIn, Minus, Newspaper, Plus,
  Settings, Smartphone, Sparkles, Sprout, Trash2, User, Users, Wine, X,
};

export function Icon({ name, size = 24, stroke = 2.2, className = "" }) {
  const C = ICONS[name] || Circle;
  return <C size={size} strokeWidth={stroke} className={className} aria-hidden="true" />;
}

export function Ring({ value, goal }) {
  const r = 84;
  const c = 2 * Math.PI * r;
  const pct = goal > 0 ? Math.min(value / goal, 1) : 0;
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(pct));
    return () => cancelAnimationFrame(id);
  }, [pct]);
  return (
    <div className="relative mx-auto" style={{ width: "min(62vw, 230px)", aspectRatio: "1", maxWidth: "100%" }}>
      <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90" role="img"
        aria-label={`${kg(value)} of ${kg(goal)} kilograms collected today`}>
        <defs>
          <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#16a34a" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
        <circle cx="100" cy="100" r={r} fill="none" stroke="var(--ring-track)" strokeWidth="18" />
        <circle cx="100" cy="100" r={r} fill="none" stroke="url(#ringGrad)" strokeWidth="18"
          strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - shown)} className="ring-arc"
          style={{ opacity: value > 0 ? 1 : 0 }} />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <div className="font-display font-extrabold tnum leading-none" style={{ fontSize: "clamp(34px, 11vw, 46px)" }}>
          {kg(value)}
          <span className="text-[0.45em] font-bold text-[color:var(--ink-soft)]"> / {kg(goal)}</span>
        </div>
        <div className="text-sm font-semibold text-[color:var(--ink-soft)] mt-1">kg today</div>
        <div className="mt-2 px-3 py-1 rounded-full bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] text-sm font-bold tnum">
          {Math.round(pct * 100)}% of goal
        </div>
      </div>
    </div>
  );
}

export function TypeBadge({ type, size = 48 }) {
  const t = typeOf(type);
  return (
    <div className="shrink-0 grid place-items-center rounded-2xl"
      style={{ width: size, height: size, background: t.color + "1f", color: t.color }}>
      <Icon name={t.icon} size={size * 0.5} />
    </div>
  );
}

export function LogRow({ log, onDelete }) {
  const t = typeOf(log.type);
  const [confirm, setConfirm] = useState(false);
  return (
    <li className="glass rounded-3xl p-3 flex items-center gap-3">
      {log.photo
        ? <img src={log.photo} alt={t.label + " pickup photo"} className="w-14 h-14 rounded-2xl object-cover shrink-0" />
        : <TypeBadge type={log.type} size={56} />}
      <div className="min-w-0 flex-1">
        <div className="font-bold text-base">{t.label}</div>
        <div className="text-sm text-[color:var(--ink-soft)]">{dayLabel(log.ts)} · {timeStr(log.ts)}</div>
      </div>
      <div className="font-display font-extrabold text-xl tnum">
        {kg(log.weight)}<span className="text-sm font-semibold"> kg</span>
      </div>
      {onDelete && (confirm
        ? <button className="press h-12 px-3 rounded-2xl bg-red-600 text-white font-bold text-sm" onClick={() => onDelete(log.id)}>Delete</button>
        : <button className="press w-12 h-12 grid place-items-center rounded-2xl text-[color:var(--ink-soft)]"
            aria-label="Delete pickup"
            onClick={() => { setConfirm(true); setTimeout(() => setConfirm(false), 3000); }}>
            <Icon name="X" size={22} />
          </button>)}
    </li>
  );
}

export function Empty({ onAdd }) {
  return (
    <div className="glass rounded-3xl p-8 text-center pop-in">
      <div className="mx-auto w-20 h-20 rounded-full grid place-items-center bg-[color:var(--leaf-soft)] text-[color:var(--leaf)]">
        <Icon name="Sprout" size={40} />
      </div>
      <p className="font-display font-bold text-xl mt-4">No pickups yet, start cleaning!</p>
      <p className="text-[color:var(--ink-soft)] mt-1">Your first bag of trash will show up here.</p>
      {onAdd && (
        <button className="press btn-primary mt-5 h-14 px-6 rounded-full font-bold text-lg inline-flex items-center gap-2" onClick={onAdd}>
          <Icon name="Plus" size={24} stroke={3} /> Log pickup
        </button>
      )}
    </div>
  );
}

export function Header({ title, sub }) {
  return (
    <header className="mb-5">
      <h1 className="font-display font-extrabold text-3xl">{title}</h1>
      {sub && <p className="text-[color:var(--ink-soft)] mt-1">{sub}</p>}
    </header>
  );
}

export function Stepper({ value, unit, onStep, step, label, size = "lg" }) {
  const minus = useHold(() => onStep(-step));
  const plus = useHold(() => onStep(step));
  const btn = size === "lg" ? "w-20 h-20" : "w-16 h-16";
  const cls = `press ${btn} shrink-0 rounded-full bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] grid place-items-center select-none`;
  return (
    <div className="flex items-center gap-3">
      <button className={cls} aria-label={`Less ${label}`} {...minus}><Icon name="Minus" size={size === "lg" ? 34 : 30} stroke={3} /></button>
      <div className="flex-1 min-w-0 text-center">{value}{unit}</div>
      <button className={cls} aria-label={`More ${label}`} {...plus}><Icon name="Plus" size={size === "lg" ? 34 : 30} stroke={3} /></button>
    </div>
  );
}

export function Success({ weight }) {
  const colors = ["#16a34a", "#34d399", "#facc15", "#0ea5e9", "#f97316", "#a3e635"];
  const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => {
    const a = (i / 36) * Math.PI * 2 + Math.random() * 0.4;
    const d = 120 + Math.random() * 120;
    return {
      dx: Math.cos(a) * d + "px", dy: Math.sin(a) * d + "px",
      rot: Math.random() * 720 - 360 + "deg", c: colors[i % colors.length], delay: Math.random() * 0.15,
    };
  }), []);
  return (
    <div className="overlay" role="status" aria-live="polite">
      <div className="relative flex flex-col items-center">
        {bits.map((b, i) => (
          <span key={i} className="confetti"
            style={{ "--dx": b.dx, "--dy": b.dy, "--rot": b.rot, background: b.c, animationDelay: b.delay + "s" }} />
        ))}
        <div className="check-badge btn-primary">
          <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
            <path className="check-path" d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        </div>
        <p className="font-display font-extrabold text-3xl mt-5 pop-in">+{kg(weight)} kg saved!</p>
      </div>
    </div>
  );
}

// iOS 26 layout: four tabs in a floating glass capsule, Add as its own round glass button
const TABS = [
  { id: "home", label: "Home", icon: "House" },
  { id: "history", label: "History", icon: "History" },
  { id: "event", label: "Event", icon: "Users" },
  { id: "profile", label: "Profile", icon: "User" },
];

export function Nav({ tab, go }) {
  const [pressing, setPressing] = useState(false);
  const idx = TABS.findIndex((t) => t.id === tab);
  const release = () => setPressing(false);
  return (
    <nav className="tabbar-wrap" aria-label="Main">
      <div className="tabbar-row">
        <div className={"lg-bar tabbar" + (pressing ? " pressing" : "")}
          onPointerDown={() => setPressing(true)} onPointerUp={release} onPointerLeave={release} onPointerCancel={release}>
          <span className="tab-lens" aria-hidden="true" style={{
            transform: `translateX(${Math.max(idx, 0) * 100}%) scale(${idx < 0 ? 0.6 : pressing ? 1.1 : 1})`,
            opacity: idx < 0 ? 0 : 1,
          }} />
          {TABS.map((t) => (
            <button key={t.id} className={"tab" + (tab === t.id ? " active" : "")}
              aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>
              <Icon name={t.icon} size={25} stroke={tab === t.id ? 2.4 : 2} />
              {t.label}
            </button>
          ))}
        </div>
        <button className={"tab-fab " + (tab === "add" ? "btn-primary active" : "lg-bar")}
          aria-label="Log pickup" aria-current={tab === "add" ? "page" : undefined} onClick={() => go("add")}>
          <Icon name="Plus" size={32} stroke={2.6} />
        </button>
      </div>
    </nav>
  );
}
