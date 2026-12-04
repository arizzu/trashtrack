import { useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck, Camera, ImageOff, Check, Circle, CircleX, Clock, CloudOff, CloudUpload, Copy, CupSoda, Cylinder, History, House,
  Loader, LogIn, LogOut, Minus, Newspaper, Plus, RefreshCw, Settings, ShieldCheck, Smartphone, Sparkles, Sprout,
  Trash2, User, Users, Wine, X,
} from "lucide-react";
import { kg, typeOf, dayLabel, timeStr, useHold, haptic, isRefused } from "./lib.js";

const ICONS = {
  BadgeCheck, Camera, ImageOff, Check, Circle, CircleX, Clock, CloudOff, CloudUpload, Copy, CupSoda, Cylinder, History, House,
  Loader, LogIn, LogOut, Minus, Newspaper, Plus, RefreshCw, Settings, ShieldCheck, Smartphone, Sparkles, Sprout,
  Trash2, User, Users, Wine, X,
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

// review state of a pickup that goes to the admins (absent in local-only mode)
const STATUS = {
  queued: { label: "Waiting to upload", icon: "CloudOff", cls: "bg-slate-500/10 text-slate-600" },
  pending: { label: "In review", icon: "Clock", cls: "bg-amber-500/15 text-amber-700" },
  approved: { label: "Verified", icon: "BadgeCheck", cls: "bg-green-600/15 text-green-800" },
  rejected: { label: "Rejected", icon: "CircleX", cls: "bg-red-600/12 text-red-700" },
  broken: { label: "Photo broken", icon: "ImageOff", cls: "bg-red-600/12 text-red-700" },
};

export function StatusPill({ log }) {
  if (!log.sync) return null;
  const s = STATUS[log.sync === "queued" ? "queued" : log.status] || STATUS.pending;
  return (
    <span className={"inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold " + s.cls}>
      <Icon name={s.icon} size={13} stroke={2.6} /> {s.label}
    </span>
  );
}

export function LogRow({ log, onDelete }) {
  const t = typeOf(log.type);
  const [confirm, setConfirm] = useState(false);
  const canDelete = onDelete && log.sync !== "sent";
  return (
    <li className={"glass rounded-3xl p-3 flex items-center gap-3 " + (isRefused(log) ? "opacity-70" : "")}>
      {log.photo
        ? <img src={log.photo} alt={t.label + " pickup photo"} className="w-14 h-14 rounded-2xl object-cover shrink-0" />
        : <TypeBadge type={log.type} size={56} />}
      <div className="min-w-0 flex-1">
        <div className="font-bold text-base">{t.label}</div>
        <div className="text-sm text-[color:var(--ink-soft)]">{dayLabel(log.ts)} · {timeStr(log.ts)}</div>
        {log.sync && <div className="mt-1"><StatusPill log={log} /></div>}
        {isRefused(log) && log.reason && (
          <div className="text-xs text-red-700 mt-1">{log.reason}</div>
        )}
      </div>
      <div className={"font-display font-extrabold text-xl tnum " + (isRefused(log) ? "line-through" : "")}>
        {kg(log.weight)}<span className="text-sm font-semibold"> kg</span>
      </div>
      {canDelete && (confirm
        ? <button className="press h-12 px-3 rounded-2xl bg-red-600 text-white font-bold text-sm" onClick={() => onDelete(log.id)}>Delete</button>
        : <button className="press w-12 h-12 grid place-items-center rounded-2xl text-[color:var(--ink-soft)]"
            aria-label="Delete pickup"
            onClick={() => { setConfirm(true); setTimeout(() => setConfirm(false), 3000); }}>
            <Icon name="X" size={22} />
          </button>)}
    </li>
  );
}

// shown on Home when pickups are waiting to upload or the connection failed
export function SyncBanner({ cloud }) {
  if (cloud?.outdated && !cloud.queued && !cloud.sync.error) return (
    <section className="glass rounded-3xl p-3 mb-4 flex items-center gap-3">
      <span className="w-11 h-11 rounded-2xl grid place-items-center bg-amber-500/15 text-amber-700 shrink-0">
        <Icon name="CloudOff" size={22} />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-bold">History can't be restored yet</div>
        <div className="text-[color:var(--ink-soft)]">The organisers' Google script is an old version. Uploads still work.</div>
      </div>
    </section>
  );
  if (!cloud || (!cloud.queued && !cloud.sync.error)) return null;
  const offline = cloud.sync.code === "network";
  return (
    <section className="glass rounded-3xl p-3 mb-4 flex items-center gap-3">
      <span className="w-11 h-11 rounded-2xl grid place-items-center bg-amber-500/15 text-amber-700 shrink-0">
        <Icon name={cloud.sync.busy ? "CloudUpload" : offline ? "CloudOff" : "Clock"} size={22} />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <div className="font-bold">
          {cloud.sync.busy ? "Uploading…" : cloud.queued === 1 ? "1 pickup waiting to upload" : `${cloud.queued} pickups waiting to upload`}
        </div>
        <div className="text-[color:var(--ink-soft)]">
          {cloud.sync.error || "Saved on this phone. It uploads automatically when you have signal."}
        </div>
      </div>
      <button className="press w-12 h-12 rounded-full grid place-items-center text-[color:var(--leaf-deep)] shrink-0"
        aria-label="Try uploading now" disabled={cloud.sync.busy} onClick={cloud.syncNow}>
        <Icon name="RefreshCw" size={22} className={cloud.sync.busy ? "animate-spin" : ""} />
      </button>
    </section>
  );
}

export function Empty({ onAdd, loading }) {
  if (loading) return (
    <div className="glass rounded-3xl p-8 text-center pop-in">
      <div className="mx-auto w-20 h-20 rounded-full grid place-items-center bg-[color:var(--leaf-soft)] text-[color:var(--leaf)]">
        <Icon name="Loader" size={36} className="animate-spin" />
      </div>
      <p className="font-display font-bold text-xl mt-4">Getting your pickups…</p>
      <p className="text-[color:var(--ink-soft)] mt-1">Loading your history from the organisers.</p>
    </div>
  );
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

const BAR_PAD = 5; // matches .tabbar padding
const LENS_SLACK = 4; // how far (px) the lens may grow into the bar's padding; it never crosses the bar's edge
const DRAG_START = 6; // px of sideways movement before a press becomes a drag

/* Drag the glass lens left and right across the tabs like iOS 26:
   it lifts into a magnifying bubble, stretches with your speed, magnifies the
   icon under it, ticks a haptic as it crosses each tab, and snaps on release.
   On the Log pickup screen the bar goes compact (icons only) and the + grows;
   tapping + again, or any tab, brings the labels back. */
export function Nav({ tab, go }) {
  const barRef = useRef(null);
  const g = useRef(null); // live gesture data (no re-render needed)
  const [pressing, setPressing] = useState(false);
  const [drag, setDrag] = useState(null); // { x, stretch } while dragging
  const [compact, setCompact] = useState(tab === "add");
  const idx = TABS.findIndex((t) => t.id === tab);

  useEffect(() => { setCompact(tab === "add"); }, [tab]);
  const onFab = () => (tab === "add" ? setCompact((c) => !c) : go("add"));

  const geometry = () => {
    const r = barRef.current.getBoundingClientRect();
    const lensW = (r.width - BAR_PAD * 2) / TABS.length;
    return { left: r.left + BAR_PAD, lensW, maxX: lensW * (TABS.length - 1) };
  };
  const nearest = (x, lensW) => Math.max(0, Math.min(TABS.length - 1, Math.round(x / lensW)));

  const onPointerDown = (e) => {
    if (e.button > 0) return;
    setPressing(true);
    g.current = { id: e.pointerId, startX: e.clientX, lastX: e.clientX, lastT: performance.now(), dragging: false, hover: idx };
  };

  const onPointerMove = (e) => {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    if (!s.dragging) {
      if (Math.abs(e.clientX - s.startX) < DRAG_START) return;
      s.dragging = true;
      barRef.current.setPointerCapture(e.pointerId); // keep the drag even if the finger leaves the bar
    }
    const { left, lensW, maxX } = geometry();
    const now = performance.now();
    const v = (e.clientX - s.lastX) / Math.max(1, now - s.lastT); // px per ms
    s.lastX = e.clientX;
    s.lastT = now;
    const stretch = Math.min(0.18, Math.abs(v) * 0.14); // faster drag = more liquid stretch
    // the wider the lens stretches, the further it stays from the ends, so it never pokes out of the bar
    const grow = Math.max(0, (lensW * (1.04 + stretch - 1)) / 2 - LENS_SLACK);
    const x = Math.max(grow, Math.min(maxX - grow, e.clientX - left - lensW / 2));
    s.x = x;
    const hover = nearest(x, lensW);
    if (hover !== s.hover) {
      s.hover = hover;
      haptic(8); // tick as the lens crosses into another tab
    }
    setDrag({ x, stretch });
  };

  const onPointerUp = (e) => {
    const s = g.current;
    g.current = null;
    setPressing(false);
    if (!s || !s.dragging) return; // a plain tap: the tab's own onClick handles it
    const { lensW } = geometry();
    const target = TABS[nearest(s.x ?? 0, lensW)].id;
    setDrag(null);
    // pointer capture makes the release land on the bar, so no extra button click fires
    e.preventDefault();
    if (target !== tab) go(target);
  };

  const cancel = () => {
    g.current = null;
    setPressing(false);
    setDrag(null);
  };

  // where the lens is (in px from the left), for magnifying the icons under it
  let lensStyle;
  let lensCenter = null;
  let lensW = 0;
  if (barRef.current) lensW = geometry().lensW;
  if (drag) {
    const sx = 1.04 + drag.stretch;
    const sy = 1.04 - drag.stretch * 0.4;
    lensStyle = { transform: `translateX(${drag.x}px) scale(${sx}, ${sy})`, opacity: 1 };
    lensCenter = drag.x + lensW / 2;
  } else {
    lensStyle = {
      transform: `translateX(${Math.max(idx, 0) * 100}%) scale(${idx < 0 ? 0.6 : pressing ? 1.04 : 1})`,
      opacity: idx < 0 ? 0 : 1,
    };
  }

  return (
    <nav className="tabbar-wrap" aria-label="Main">
      <div className="tabbar-row">
        <div ref={barRef}
          className={"lg-bar tabbar" + (pressing ? " pressing" : "") + (drag ? " dragging" : "") + (compact ? " compact" : "")}
          onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp}
          onPointerCancel={cancel}
          onPointerLeave={() => !g.current?.dragging && setPressing(false)}>
          <span className="tab-lens" aria-hidden="true" style={lensStyle} />
          {TABS.map((t, i) => {
            // icons swell as the lens passes over them, like looking through a drop of water
            let mag = 1;
            let lit = tab === t.id;
            if (lensCenter !== null) {
              const d = Math.abs(lensCenter - (i * lensW + lensW / 2)) / lensW;
              mag = 1 + 0.22 * Math.max(0, 1 - d);
              lit = d < 0.5;
            }
            return (
              <button key={t.id} className={"tab" + (lit ? " active" : "")}
                aria-current={tab === t.id ? "page" : undefined} aria-label={t.label} onClick={() => { setCompact(false); go(t.id); }}>
                <span className="tab-mag" style={lensCenter !== null ? { transform: `scale(${mag})` } : undefined}>
                  <Icon name={t.icon} size={25} stroke={lit ? 2.4 : 2} />
                  <span className="tab-label">{t.label}</span>
                </span>
              </button>
            );
          })}
        </div>
        <button className={"tab-fab " + (tab === "add" ? "btn-primary active" : "lg-bar") + (compact ? " big" : "")}
          aria-label={tab === "add" ? (compact ? "Show tab labels" : "Hide tab labels") : "Log pickup"}
          aria-current={tab === "add" ? "page" : undefined} onClick={onFab}>
          <Icon name="Plus" size={compact ? 38 : 32} stroke={2.6} />
        </button>
      </div>
    </nav>
  );
}
