/* TrashTrack — React (UMD) + htm templates + Lucide icons. No build step needed. */
(function () {
  const { useState, useEffect, useRef, useMemo } = React;
  const html = htm.bind(React.createElement);
  const Lucide = window.LucideReact || {};

  function Icon({ name, size = 24, stroke = 2.2, className = "" }) {
    const C = Lucide[name] || Lucide.Circle;
    return C ? html`<${C} size=${size} strokeWidth=${stroke} className=${className} aria-hidden="true" />` : null;
  }

  /* ---------- data ---------- */
  const TYPES = [
    { id: "plastic", label: "Plastic", icon: "CupSoda", color: "#0ea5e9" },
    { id: "paper", label: "Paper", icon: "Newspaper", color: "#d97706" },
    { id: "glass", label: "Glass", icon: "Wine", color: "#14b8a6" },
    { id: "metal", label: "Metal", icon: "Cylinder", color: "#64748b" },
    { id: "general", label: "General", icon: "Trash2", color: "#16a34a" },
  ];
  const typeOf = (id) => TYPES.find((t) => t.id === id) || TYPES[4];

  const kg = (n) => {
    const v = Math.round((n || 0) * 10) / 10;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  };
  const dayKey = (ts) => new Date(ts).toDateString();
  const isToday = (ts) => dayKey(ts) === new Date().toDateString();
  const timeStr = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const dayLabel = (ts) => {
    if (isToday(ts)) return "Today";
    const y = new Date(); y.setDate(y.getDate() - 1);
    if (dayKey(ts) === y.toDateString()) return "Yesterday";
    return new Date(ts).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
  };
  const sum = (logs) => logs.reduce((a, l) => a + (Number(l.weight) || 0), 0);

  function useStored(key, init) {
    const [v, setV] = useState(() => {
      try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : init; } catch (e) { return init; }
    });
    useEffect(() => {
      try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { console.warn("Could not save", key, e); }
    }, [key, v]);
    return [v, setV];
  }

  // shrink camera photos so they fit in phone storage
  function compressPhoto(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const max = 480, s = Math.min(1, max / Math.max(img.width, img.height));
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          resolve(c.toDataURL("image/jpeg", 0.7));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // hold-to-repeat for +/- buttons (handy with gloves)
  function useHold(fn) {
    const t = useRef(null), fnRef = useRef(fn);
    fnRef.current = fn;
    const stop = () => { clearTimeout(t.current); t.current = null; };
    const start = (e) => {
      e.preventDefault();
      fnRef.current();
      let delay = 380;
      const loop = () => { fnRef.current(); delay = Math.max(60, delay * 0.8); t.current = setTimeout(loop, delay); };
      t.current = setTimeout(loop, delay);
    };
    useEffect(() => stop, []);
    return { onPointerDown: start, onPointerUp: stop, onPointerLeave: stop, onPointerCancel: stop, onContextMenu: (e) => e.preventDefault() };
  }

  /* ---------- shared bits ---------- */
  function Ring({ value, goal }) {
    const r = 84, c = 2 * Math.PI * r;
    const pct = goal > 0 ? Math.min(value / goal, 1) : 0;
    const [shown, setShown] = useState(0);
    useEffect(() => { const id = requestAnimationFrame(() => setShown(pct)); return () => cancelAnimationFrame(id); }, [pct]);
    return html`
      <div className="relative mx-auto" style=${{ width: "min(62vw, 230px)", aspectRatio: "1", maxWidth: "100%" }}>
        <svg viewBox="0 0 200 200" className="w-full h-full -rotate-90" role="img"
          aria-label=${`${kg(value)} of ${kg(goal)} kilograms collected today`}>
          <defs>
            <linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#16a34a" />
              <stop offset="100%" stopColor="#34d399" />
            </linearGradient>
          </defs>
          <circle cx="100" cy="100" r=${r} fill="none" stroke="var(--ring-track)" strokeWidth="18" />
          <circle cx="100" cy="100" r=${r} fill="none" stroke="url(#ringGrad)" strokeWidth="18"
            strokeLinecap="round" strokeDasharray=${c} strokeDashoffset=${c * (1 - shown)} className="ring-arc"
            style=${{ opacity: value > 0 ? 1 : 0 }} />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <div className="font-display font-extrabold tnum leading-none" style=${{ fontSize: "clamp(34px, 11vw, 46px)" }}>
            ${kg(value)}<span className="text-[0.45em] font-bold text-[color:var(--ink-soft)]"> / ${kg(goal)}</span>
          </div>
          <div className="text-sm font-semibold text-[color:var(--ink-soft)] mt-1">kg today</div>
          <div className="mt-2 px-3 py-1 rounded-full bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] text-sm font-bold tnum">
            ${Math.round(pct * 100)}% of goal
          </div>
        </div>
      </div>`;
  }

  function TypeBadge({ type, size = 48 }) {
    const t = typeOf(type);
    return html`
      <div className="shrink-0 grid place-items-center rounded-2xl"
        style=${{ width: size, height: size, background: t.color + "1f", color: t.color }}>
        <${Icon} name=${t.icon} size=${size * 0.5} />
      </div>`;
  }

  function LogRow({ log, onDelete }) {
    const t = typeOf(log.type);
    const [confirm, setConfirm] = useState(false);
    return html`
      <li className="glass rounded-3xl p-3 flex items-center gap-3">
        ${log.photo
          ? html`<img src=${log.photo} alt=${t.label + " pickup photo"} className="w-14 h-14 rounded-2xl object-cover shrink-0" />`
          : html`<${TypeBadge} type=${log.type} size=${56} />`}
        <div className="min-w-0 flex-1">
          <div className="font-bold text-base">${t.label}</div>
          <div className="text-sm text-[color:var(--ink-soft)]">${dayLabel(log.ts)} · ${timeStr(log.ts)}</div>
        </div>
        <div className="font-display font-extrabold text-xl tnum">${kg(log.weight)}<span className="text-sm font-semibold"> kg</span></div>
        ${onDelete && (confirm
          ? html`<button className="press h-12 px-3 rounded-2xl bg-red-600 text-white font-bold text-sm" onClick=${() => onDelete(log.id)}>Delete</button>`
          : html`<button className="press w-12 h-12 grid place-items-center rounded-2xl text-[color:var(--ink-soft)]"
              aria-label="Delete pickup" onClick=${() => { setConfirm(true); setTimeout(() => setConfirm(false), 3000); }}>
              <${Icon} name="X" size=${22} />
            </button>`)}
      </li>`;
  }

  function Empty({ onAdd }) {
    return html`
      <div className="glass rounded-3xl p-8 text-center pop-in">
        <div className="mx-auto w-20 h-20 rounded-full grid place-items-center bg-[color:var(--leaf-soft)] text-[color:var(--leaf)]">
          <${Icon} name="Sprout" size=${40} />
        </div>
        <p className="font-display font-bold text-xl mt-4">No pickups yet, start cleaning!</p>
        <p className="text-[color:var(--ink-soft)] mt-1">Your first bag of trash will show up here.</p>
        ${onAdd && html`<button className="press btn-primary mt-5 h-14 px-6 rounded-full font-bold text-lg inline-flex items-center gap-2" onClick=${onAdd}>
          <${Icon} name="Plus" size=${24} stroke=${3} /> Log pickup</button>`}
      </div>`;
  }

  function Header({ title, sub }) {
    return html`
      <header className="mb-5">
        <h1 className="font-display font-extrabold text-3xl">${title}</h1>
        ${sub && html`<p className="text-[color:var(--ink-soft)] mt-1">${sub}</p>`}
      </header>`;
  }

  /* ---------- screens ---------- */
  function Home({ logs, settings, go }) {
    const today = logs.filter((l) => isToday(l.ts));
    const todayKg = sum(today), totalKg = sum(logs);
    const first = (settings.name || "Champ").split(" ")[0];
    return html`
      <div className="screen">
        <header className="flex items-center justify-between mb-5">
          <div>
            <p className="text-[color:var(--ink-soft)] font-medium">${new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}</p>
            <h1 className="font-display font-extrabold text-2xl">Hi, ${first}</h1>
          </div>
          <button className="press w-14 h-14 rounded-full glass grid place-items-center text-[color:var(--leaf-deep)]" aria-label="Open profile" onClick=${() => go("profile")}>
            <${Icon} name="User" size=${26} />
          </button>
        </header>

        <section className="glass rounded-[32px] p-6 text-center">
          <${Ring} value=${todayKg} goal=${settings.goal} />
          <h2 className="font-display font-extrabold text-2xl mt-5">You collected ${kg(todayKg)} kg trash today.</h2>
          <p className="text-[color:var(--leaf-deep)] font-semibold mt-1">${todayKg > 0 ? "Way to go champ!" : "Ready when you are, champ!"}</p>
        </section>

        <section className="grid grid-cols-2 gap-3 mt-4">
          <div className="glass rounded-3xl p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Total collected</div>
            <div className="font-display font-extrabold tnum text-4xl mt-1 leading-none">${kg(totalKg)}<span className="text-lg"> kg</span></div>
          </div>
          <div className="glass rounded-3xl p-4">
            <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Pickups</div>
            <div className="font-display font-extrabold tnum text-4xl mt-1 leading-none">${logs.length}</div>
          </div>
        </section>

        <button className="press btn-primary w-full h-20 rounded-full mt-5 font-display font-extrabold text-2xl flex items-center justify-center gap-3"
          onClick=${() => go("add")}>
          <${Icon} name="Plus" size=${32} stroke=${3} /> Log pickup
        </button>

        <div className="flex items-center justify-between mt-7 mb-3">
          <h2 className="font-display font-bold text-xl">Recent</h2>
          ${logs.length > 0 && html`<button className="press h-11 px-4 rounded-full font-semibold text-[color:var(--leaf-deep)]" onClick=${() => go("history")}>See all</button>`}
        </div>
        ${logs.length === 0
          ? html`<${Empty} />`
          : html`<ul className="flex flex-col gap-3 list-in">${logs.slice(0, 5).map((l) => html`<${LogRow} key=${l.id} log=${l} />`)}</ul>`}
      </div>`;
  }

  function History({ logs, onDelete, go }) {
    const groups = useMemo(() => {
      const m = new Map();
      logs.forEach((l) => { const k = dayKey(l.ts); if (!m.has(k)) m.set(k, []); m.get(k).push(l); });
      return [...m.values()];
    }, [logs]);
    const total = sum(logs);
    const byType = TYPES.map((t) => ({ ...t, kg: sum(logs.filter((l) => l.type === t.id)) })).filter((t) => t.kg > 0);
    return html`
      <div className="screen">
        <${Header} title="History" sub=${logs.length ? `${logs.length} pickups · ${kg(total)} kg in total` : null} />
        ${logs.length === 0 ? html`<${Empty} onAdd=${() => go("add")} />` : html`
          <section className="glass rounded-3xl p-4 mb-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)] mb-3">By type</div>
            <div className="flex h-4 rounded-full overflow-hidden bg-[color:var(--ring-track)]">
              ${byType.map((t) => html`<div key=${t.id} style=${{ width: (t.kg / total) * 100 + "%", background: t.color }} />`)}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2 mt-3">
              ${byType.map((t) => html`<div key=${t.id} className="flex items-center gap-2 text-sm font-semibold">
                <span className="w-3 h-3 rounded-full" style=${{ background: t.color }}></span>${t.label} <span className="tnum text-[color:var(--ink-soft)]">${kg(t.kg)} kg</span></div>`)}
            </div>
          </section>
          ${groups.map((g) => html`
            <section key=${dayKey(g[0].ts)} className="mb-5">
              <div className="flex justify-between items-baseline mb-2 px-1">
                <h2 className="font-display font-bold text-lg">${dayLabel(g[0].ts)}</h2>
                <span className="font-bold tnum text-[color:var(--leaf-deep)]">${kg(sum(g))} kg</span>
              </div>
              <ul className="flex flex-col gap-3">${g.map((l) => html`<${LogRow} key=${l.id} log=${l} onDelete=${onDelete} />`)}</ul>
            </section>`)}
        `}
      </div>`;
  }

  function Add({ onSave }) {
    const [type, setType] = useState(null);
    const [weight, setWeight] = useState(0.5);
    const [photo, setPhoto] = useState(null);
    const [busy, setBusy] = useState(false);
    const fileRef = useRef(null);
    const step = (d) => setWeight((w) => Math.max(0, Math.min(500, Math.round(((Number(w) || 0) + d) * 10) / 10)));
    const minus = useHold(() => step(-0.1));
    const plus = useHold(() => step(0.1));
    const canSave = type && Number(weight) > 0 && photo && !busy;
    const missing = [!type && "a trash type", !(Number(weight) > 0) && "a weight", !photo && "a photo"].filter(Boolean);

    async function onPhoto(e) {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      setBusy(true);
      try { setPhoto(await compressPhoto(f)); } catch (err) { console.warn(err); }
      setBusy(false);
      e.target.value = "";
    }

    return html`
      <div className="screen">
        <${Header} title="Log pickup" sub="Three taps and you're done." />

        <h2 className="font-bold text-sm uppercase tracking-wider text-[color:var(--ink-soft)] mb-3">1 · Trash type</h2>
        <div className="grid grid-cols-3 gap-3">
          ${TYPES.map((t) => html`
            <button key=${t.id} className=${"press type-tile glass rounded-3xl h-28 flex flex-col items-center justify-center gap-2 " + (type === t.id ? "on" : "")}
              aria-pressed=${type === t.id} onClick=${() => setType(t.id)}>
              <span className="grid place-items-center w-12 h-12 rounded-2xl" style=${{ background: t.color + "22", color: t.color }}>
                <${Icon} name=${t.icon} size=${28} />
              </span>
              <span className="font-bold">${t.label}</span>
            </button>`)}
        </div>

        <h2 className="font-bold text-sm uppercase tracking-wider text-[color:var(--ink-soft)] mt-7 mb-3">2 · Weight</h2>
        <div className="glass rounded-3xl p-3 flex items-center gap-3">
          <button className="press w-20 h-20 shrink-0 rounded-full bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] grid place-items-center select-none" aria-label="Less weight" ...${minus}>
            <${Icon} name="Minus" size=${34} stroke=${3} />
          </button>
          <label className="flex-1 min-w-0 text-center">
            <input id="weight" type="number" inputMode="decimal" step="0.1" min="0" value=${weight}
              onChange=${(e) => setWeight(e.target.value)} onBlur=${() => step(0)}
              className="w-full bg-transparent text-center font-display font-extrabold tnum text-5xl outline-none" aria-label="Weight in kilograms" />
            <span className="block text-sm font-semibold text-[color:var(--ink-soft)]">kg</span>
          </label>
          <button className="press w-20 h-20 shrink-0 rounded-full bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] grid place-items-center select-none" aria-label="More weight" ...${plus}>
            <${Icon} name="Plus" size=${34} stroke=${3} />
          </button>
        </div>

        <h2 className="font-bold text-sm uppercase tracking-wider text-[color:var(--ink-soft)] mt-7 mb-3">3 · Photo</h2>
        <input ref=${fileRef} id="photo" type="file" accept="image/*" capture="environment" className="hidden" onChange=${onPhoto} />
        ${photo
          ? html`<div className="relative pop-in">
              <img src=${photo} alt="Pickup photo" className="w-full max-h-64 object-cover rounded-3xl" />
              <button className="press absolute top-3 right-3 w-12 h-12 rounded-full glass grid place-items-center" aria-label="Remove photo" onClick=${() => setPhoto(null)}>
                <${Icon} name="X" size=${24} />
              </button>
            </div>`
          : html`<button className="press glass w-full h-20 rounded-full flex items-center justify-center gap-3 font-bold text-lg text-[color:var(--leaf-deep)]"
              onClick=${() => fileRef.current && fileRef.current.click()}>
              <${Icon} name=${busy ? "Loader" : "Camera"} size=${28} className=${busy ? "animate-spin" : ""} /> ${busy ? "Processing…" : "Take photo"}
            </button>`}

        <button className="press btn-primary w-full h-20 rounded-full mt-8 font-display font-extrabold text-2xl flex items-center justify-center gap-3"
          disabled=${!canSave} onClick=${() => onSave({ type, weight: Math.round(Number(weight) * 10) / 10, photo })}>
          <${Icon} name="Check" size=${30} stroke=${3} /> Save
        </button>
        ${missing.length > 0 && !busy && html`<p className="text-center text-sm text-[color:var(--ink-soft)] mt-3">
          Add ${missing.length > 1 ? missing.slice(0, -1).join(", ") + " and " + missing[missing.length - 1] : missing[0]} to save.</p>`}
      </div>`;
  }

  // demo teammates, generated from the code so everyone with the same code sees the same names
  function demoMembers(code) {
    let seed = [...code].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const names = ["Aisyah", "Ravi", "Mei Ling", "Hafiz", "Priya", "Daniel", "Nurul", "Kumar", "Siti", "Jason"];
    const n = 3 + Math.floor(rnd() * 4);
    const out = [];
    for (let i = 0; i < n; i++) out.push({ name: names[Math.floor(rnd() * names.length)] + " " + "ABCDEFGHJKLMN"[i] + ".", kg: Math.round((1 + rnd() * 9) * 10) / 10 });
    return out;
  }

  function Event({ logs, settings, event, setEvent }) {
    const [code, setCode] = useState("");
    const [copied, setCopied] = useState(false);
    const clean = code.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);

    if (!event) {
      return html`
        <div className="screen">
          <${Header} title="Event" sub="Join a clean-up with your group's code." />
          <section className="glass rounded-[32px] p-5">
            <label htmlFor="joincode" className="font-bold text-sm uppercase tracking-wider text-[color:var(--ink-soft)]">Join code</label>
            <input id="joincode" value=${clean} onChange=${(e) => setCode(e.target.value)} placeholder="ABC123"
              autoCapitalize="characters" autoComplete="off" spellCheck="false" maxLength="6"
              className="mt-3 w-full h-20 rounded-3xl bg-white/80 border-2 border-[color:var(--leaf-soft)] focus:border-[color:var(--leaf)] text-center font-display font-extrabold text-4xl tracking-[0.3em] outline-none placeholder:text-gray-300" />
            <button className="press btn-primary w-full h-16 rounded-full mt-4 font-bold text-xl flex items-center justify-center gap-2"
              disabled=${clean.length < 4} onClick=${() => setEvent({ code: clean, joinedAt: Date.now() })}>
              <${Icon} name="LogIn" size=${26} /> Join event
            </button>
          </section>
          <div className="flex items-center gap-3 my-5 text-[color:var(--ink-soft)] text-sm font-semibold">
            <span className="flex-1 h-px bg-[color:var(--ring-track)]"></span>or<span className="flex-1 h-px bg-[color:var(--ring-track)]"></span>
          </div>
          <button className="press glass w-full h-16 rounded-full font-bold text-lg text-[color:var(--leaf-deep)] flex items-center justify-center gap-2"
            onClick=${() => {
              const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
              let c = ""; for (let i = 0; i < 6; i++) c += abc[Math.floor(Math.random() * abc.length)];
              setEvent({ code: c, joinedAt: Date.now(), host: true });
            }}>
            <${Icon} name="Sparkles" size=${24} /> Start a new event
          </button>
        </div>`;
    }

    const mine = sum(logs.filter((l) => l.ts >= event.joinedAt));
    const members = [{ name: (settings.name || "You") + " (you)", kg: mine, me: true }, ...demoMembers(event.code)].sort((a, b) => b.kg - a.kg);
    const combined = sum(members.map((m) => ({ weight: m.kg })));
    const copy = () => {
      const done = () => { setCopied(true); setTimeout(() => setCopied(false), 1500); };
      try { navigator.clipboard.writeText(event.code).then(done, () => {}); } catch (e) {}
    };

    return html`
      <div className="screen">
        <${Header} title="Event" />
        <section className="rounded-[32px] p-6 text-white text-center btn-primary">
          <div className="text-sm font-bold uppercase tracking-wider opacity-90">Group total</div>
          <div className="font-display font-extrabold tnum leading-none mt-2" style=${{ fontSize: "clamp(56px, 20vw, 84px)" }}>${kg(combined)}</div>
          <div className="font-bold text-lg">kg collected together</div>
          <div className="mt-2 text-sm opacity-90">${members.length} people · you added ${kg(mine)} kg</div>
        </section>

        <button className="press glass w-full rounded-3xl p-4 mt-4 flex items-center justify-between" onClick=${copy} aria-label="Copy join code">
          <div className="text-left">
            <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Join code</div>
            <div className="font-display font-extrabold text-3xl tracking-[0.25em] select-all">${event.code}</div>
          </div>
          <span className="flex items-center gap-2 font-semibold text-[color:var(--leaf-deep)]">
            <${Icon} name=${copied ? "Check" : "Copy"} size=${22} /> ${copied ? "Copied" : "Copy"}
          </span>
        </button>

        <h2 className="font-display font-bold text-xl mt-6 mb-3">Leaderboard</h2>
        <ul className="flex flex-col gap-2 list-in">
          ${members.map((m, i) => html`
            <li key=${m.name} className=${"glass rounded-3xl p-3 flex items-center gap-3 " + (m.me ? "ring-2 ring-[color:var(--leaf)]" : "")}>
              <span className="w-10 h-10 rounded-full grid place-items-center font-bold bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] tnum">${i + 1}</span>
              <span className="flex-1 min-w-0 font-semibold truncate">${m.name}</span>
              <span className="font-display font-extrabold tnum text-lg">${kg(m.kg)} kg</span>
            </li>`)}
        </ul>
        <p className="text-xs text-[color:var(--ink-soft)] mt-3 text-center">Teammates shown are sample data. Live group syncing needs a shared server.</p>

        <button className="press w-full h-14 rounded-full mt-6 font-bold text-red-600 bg-white/70" onClick=${() => setEvent(null)}>Leave event</button>
      </div>`;
  }

  function Profile({ logs, settings, setSettings, onReset }) {
    const [confirm, setConfirm] = useState(false);
    const step = (d) => setSettings((s) => ({ ...s, goal: Math.max(0.5, Math.min(200, Math.round((s.goal + d) * 2) / 2)) }));
    const minus = useHold(() => step(-0.5));
    const plus = useHold(() => step(0.5));
    const days = new Set(logs.map((l) => dayKey(l.ts)));
    let streak = 0; const d = new Date();
    if (!days.has(d.toDateString())) d.setDate(d.getDate() - 1);
    while (days.has(d.toDateString())) { streak++; d.setDate(d.getDate() - 1); }
    const goalDays = [...days].filter((k) => sum(logs.filter((l) => dayKey(l.ts) === k)) >= settings.goal).length;

    return html`
      <div className="screen">
        <${Header} title="Profile" />
        <section className="glass rounded-[32px] p-5 flex items-center gap-4">
          <div className="w-16 h-16 rounded-full btn-primary grid place-items-center font-display font-extrabold text-2xl shrink-0">
            ${(settings.name || "?").trim().charAt(0).toUpperCase() || "?"}
          </div>
          <label className="flex-1 min-w-0">
            <span className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Your name</span>
            <input id="name" value=${settings.name} onChange=${(e) => setSettings((s) => ({ ...s, name: e.target.value }))}
              className="w-full h-12 bg-transparent font-display font-bold text-2xl outline-none border-b-2 border-[color:var(--leaf-soft)] focus:border-[color:var(--leaf)]" />
          </label>
        </section>

        <section className="grid grid-cols-3 gap-3 mt-4">
          ${[["Total", kg(sum(logs)) + " kg"], ["Streak", streak + (streak === 1 ? " day" : " days")], ["Goals hit", String(goalDays)]].map(([k, v]) => html`
            <div key=${k} className="glass rounded-3xl p-3 text-center">
              <div className="font-display font-extrabold text-xl tnum">${v}</div>
              <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)] mt-1">${k}</div>
            </div>`)}
        </section>

        <h2 className="font-display font-bold text-xl mt-7 mb-3 flex items-center gap-2"><${Icon} name="Settings" size=${22} /> Settings</h2>
        <section className="glass rounded-3xl p-4">
          <div className="font-bold">Daily goal</div>
          <div className="text-sm text-[color:var(--ink-soft)]">How many kg you aim to collect each day.</div>
          <div className="flex items-center gap-3 mt-3">
            <button className="press w-16 h-16 shrink-0 rounded-full bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] grid place-items-center select-none" aria-label="Lower goal" ...${minus}>
              <${Icon} name="Minus" size=${30} stroke=${3} />
            </button>
            <div className="flex-1 text-center font-display font-extrabold text-4xl tnum">${kg(settings.goal)}<span className="text-lg"> kg</span></div>
            <button className="press w-16 h-16 shrink-0 rounded-full bg-[color:var(--leaf-soft)] text-[color:var(--leaf-deep)] grid place-items-center select-none" aria-label="Raise goal" ...${plus}>
              <${Icon} name="Plus" size=${30} stroke=${3} />
            </button>
          </div>
        </section>

        <section className="glass rounded-3xl p-4 mt-4 flex gap-3 items-start">
          <span className="text-[color:var(--leaf)] mt-0.5"><${Icon} name="Smartphone" size=${24} /></span>
          <p className="text-sm text-[color:var(--ink-soft)]"><b className="text-[color:var(--ink)]">Install the app:</b> in your phone browser, open the menu and choose “Add to Home screen”. It works offline once installed.</p>
        </section>

        ${confirm
          ? html`<div className="glass rounded-3xl p-4 mt-6 pop-in">
              <p className="font-bold">Delete all ${logs.length} pickups and reset settings?</p>
              <p className="text-sm text-[color:var(--ink-soft)]">This can't be undone.</p>
              <div className="grid grid-cols-2 gap-3 mt-3">
                <button className="press h-14 rounded-full font-bold bg-white/80" onClick=${() => setConfirm(false)}>Keep</button>
                <button className="press h-14 rounded-full font-bold bg-red-600 text-white" onClick=${() => { onReset(); setConfirm(false); }}>Delete all</button>
              </div>
            </div>`
          : html`<button className="press w-full h-14 rounded-full mt-6 font-bold text-red-600 bg-white/70" onClick=${() => setConfirm(true)}>Clear all data</button>`}
      </div>`;
  }

  function Success({ weight }) {
    const colors = ["#16a34a", "#34d399", "#facc15", "#0ea5e9", "#f97316", "#a3e635"];
    const bits = useMemo(() => Array.from({ length: 36 }, (_, i) => {
      const a = (i / 36) * Math.PI * 2 + Math.random() * 0.4, d = 120 + Math.random() * 120;
      return { dx: Math.cos(a) * d + "px", dy: Math.sin(a) * d + "px", rot: Math.random() * 720 - 360 + "deg", c: colors[i % colors.length], delay: Math.random() * 0.15 };
    }), []);
    return html`
      <div className="overlay" role="status" aria-live="polite">
        <div className="relative flex flex-col items-center">
          ${bits.map((b, i) => html`<span key=${i} className="confetti" style=${{ "--dx": b.dx, "--dy": b.dy, "--rot": b.rot, background: b.c, animationDelay: b.delay + "s" }}></span>`)}
          <div className="check-badge btn-primary">
            <svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <path className="check-path" d="M5 12.5l4.5 4.5L19 7.5" />
            </svg>
          </div>
          <p className="font-display font-extrabold text-3xl mt-5 pop-in">+${kg(weight)} kg saved!</p>
        </div>
      </div>`;
  }

  function Nav({ tab, go }) {
    const items = [
      { id: "home", label: "Home", icon: "House" },
      { id: "history", label: "History", icon: "History" },
      { id: "add", label: "Add", icon: "Plus" },
      { id: "event", label: "Event", icon: "Users" },
      { id: "profile", label: "Profile", icon: "User" },
    ];
    return html`
      <nav className="nav" aria-label="Main">
        <div className="nav-inner">
          ${items.map((it) => it.id === "add"
            ? html`<button key=${it.id} className="nav-item press" aria-label="Add pickup" aria-current=${tab === "add" ? "page" : undefined} onClick=${() => go("add")}>
                <span className="nav-add btn-primary"><${Icon} name="Plus" size=${32} stroke=${3} /></span>
                <span className=${tab === "add" ? "text-[color:var(--leaf-deep)]" : ""}>Add</span>
              </button>`
            : html`<button key=${it.id} className=${"nav-item press " + (tab === it.id ? "active" : "")} aria-current=${tab === it.id ? "page" : undefined} onClick=${() => go(it.id)}>
                <span className="pill"><${Icon} name=${it.icon} size=${26} /></span>${it.label}
              </button>`)}
        </div>
      </nav>`;
  }

  const TABS = ["home", "history", "add", "event", "profile"];
  const fromHash = () => { const h = (location.hash || "").slice(1); return TABS.includes(h) ? h : "home"; };

  function App() {
    const [tab, setTab] = useState(fromHash);
    const [logs, setLogs] = useStored("tt.logs", []);
    const [settings, setSettings] = useStored("tt.settings", { name: "Champ", goal: 5 });
    const [event, setEvent] = useStored("tt.event", null);
    const [saved, setSaved] = useState(null);

    const go = (t) => {
      setTab(t);
      try { history.replaceState(null, "", "#" + t); } catch (e) {}
      window.scrollTo(0, 0);
    };
    useEffect(() => { const f = () => setTab(fromHash()); window.addEventListener("hashchange", f); return () => window.removeEventListener("hashchange", f); }, []);

    const save = (entry) => {
      const log = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), ...entry };
      setLogs((l) => [log, ...l]);
      setSaved(log);
      if (navigator.vibrate) try { navigator.vibrate(30); } catch (e) {}
      setTimeout(() => { setSaved(null); go("home"); }, 1500);
    };

    let screen;
    if (tab === "history") screen = html`<${History} logs=${logs} go=${go} onDelete=${(id) => setLogs((l) => l.filter((x) => x.id !== id))} />`;
    else if (tab === "add") screen = html`<${Add} onSave=${save} />`;
    else if (tab === "event") screen = html`<${Event} logs=${logs} settings=${settings} event=${event} setEvent=${setEvent} />`;
    else if (tab === "profile") screen = html`<${Profile} logs=${logs} settings=${settings} setSettings=${setSettings}
        onReset=${() => { setLogs([]); setEvent(null); setSettings({ name: "Champ", goal: 5 }); }} />`;
    else screen = html`<${Home} logs=${logs} settings=${settings} go=${go} />`;

    return html`
      <${React.Fragment}>
        <div className="bg-blobs" aria-hidden="true"><span></span><span></span><span></span></div>
        <main key=${tab}>${screen}</main>
        <${Nav} tab=${tab} go=${go} />
        ${saved && html`<${Success} weight=${saved.weight} />`}
      <//>`;
  }

  ReactDOM.createRoot(document.getElementById("root")).render(html`<${App} />`);

  // offline caching (works when hosted on https or localhost; skipped where service workers aren't allowed)
  if ("serviceWorker" in navigator && /^(https:|http:\/\/localhost|http:\/\/127\.)/.test(location.href)) {
    window.addEventListener("load", () => {
      try { navigator.serviceWorker.register("./sw.js").catch(() => {}); } catch (e) {}
    });
  }
})();
