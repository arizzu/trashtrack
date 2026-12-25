import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, StatusPill, TypeBadge } from "../components.jsx";
import { kg, typeOf, dayLabel, timeStr } from "../lib.js";
import { api } from "../api.js";

/* Review page for organisers. The server checks that the person is an admin on every request;
   hiding this page from other people is only for tidiness. */

const FILTERS = [["pending", "To review"], ["approved", "Approved"], ["rejected", "Rejected"], ["broken", "Broken"], ["people", "People"]];
const REASONS = ["The photo doesn't show the trash.", "This photo was already used.", "The weight doesn't match the photo."];
const NONE = {
  pending: "Nothing waiting. New pickups appear here.",
  approved: "No approved pickups yet.",
  rejected: "No rejected pickups.",
  broken: "No pickups with a broken photo.",
};
const problem = (err) => (err.code === "network" ? "Couldn't reach the server. Check your connection and try again." : err.message);
const when = (ts) => (ts ? dayLabel(ts) + ", " + timeStr(ts) : "Unknown");
const MATCH = /^Duplicate photo: matches (\S+) \((own|other user)\)$/;

function Photo({ url, alt, className = "" }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) {
    return (
      <div className={"grid place-items-center text-center text-sm font-semibold bg-black/5 text-[color:var(--ink-soft)] " + className}>
        <span className="flex flex-col items-center gap-2"><Icon name="ImageOff" size={28} />{failed ? "Photo couldn't be loaded" : "No photo stored"}</span>
      </div>
    );
  }
  return (
    <a href={url} target="_blank" rel="noreferrer" title="Open photo" className={"block bg-black/80 overflow-hidden " + className}>
      <img src={url} alt={alt} loading="lazy" onError={() => setFailed(true)} className="w-full h-full object-contain" />
    </a>
  );
}

// a duplicate warning, with the other photo one tap away
function Flag({ text }) {
  const m = MATCH.exec(text);
  const [other, setOther] = useState(null); // { item } | { error }
  const [busy, setBusy] = useState(false);
  const show = async () => {
    setBusy(true);
    try { setOther({ item: (await api("adminPickup", { id: m[1] })).item }); } catch (err) { setOther({ error: problem(err) }); }
    setBusy(false);
  };
  return (
    <li className="rounded-2xl bg-amber-500/15 text-amber-900 text-sm font-semibold px-3 py-2">
      {m ? `Same photo as ${m[2] === "own" ? "another of this person's pickups" : "someone else's pickup"}` : text}
      {m && !other && (
        <button className="press block min-h-11 underline font-bold" disabled={busy} onClick={show}>{busy ? "Loading…" : "Compare photos"}</button>
      )}
      {other?.error && <p className="mt-1" role="alert">{other.error}</p>}
      {other && !other.error && (other.item ? (
        <div className="mt-2">
          <Photo url={other.item.photoUrl} alt="The matching pickup's photo" className="h-44 rounded-xl" />
          <p className="mt-1 font-normal">{other.item.name}, {when(other.item.ts)}, {kg(other.item.weight)} kg</p>
        </div>
      ) : <p className="mt-1">That pickup no longer exists.</p>)}
    </li>
  );
}

function PickupCard({ item, me, onDecide }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const t = typeOf(item.type);

  const decide = async (status, why = "") => {
    setBusy(true); setError("");
    try {
      await api("review", { id: item.id, status, reason: why });
      setRejecting(false); setReason("");
      onDecide(item.id, status, why);
    } catch (err) { setError(problem(err)); }
    setBusy(false);
  };

  return (
    <li className="glass rounded-3xl overflow-hidden flex flex-col">
      <Photo url={item.photoUrl} alt={`${t.label} pickup by ${item.name}`} className="h-72" />
      <div className="p-4 flex flex-col gap-3 flex-1">
        <div className="flex items-center gap-3">
          <TypeBadge type={item.type} size={44} />
          <div className="min-w-0 flex-1">
            <div className="font-bold truncate">{item.name}{item.email === me ? " (you)" : ""}</div>
            <div className="text-sm text-[color:var(--ink-soft)] truncate">{item.email}</div>
          </div>
          <div className="text-right">
            <div className="font-display font-extrabold text-2xl tnum">{kg(item.weight)}<span className="text-sm font-semibold"> kg</span></div>
            <div className="text-xs font-semibold text-[color:var(--ink-soft)]">{t.label}</div>
          </div>
        </div>

        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
          <dt className="text-[color:var(--ink-soft)]">Logged</dt><dd className="font-semibold">{when(item.ts)}</dd>
          <dt className="text-[color:var(--ink-soft)]">Photo taken</dt><dd className="font-semibold">{when(item.takenAt)}</dd>
          {item.eventCode && <><dt className="text-[color:var(--ink-soft)]">Event</dt><dd className="font-semibold break-words">{item.eventName || item.eventCode}</dd></>}
        </dl>

        {item.flags.length > 0 && <ul className="flex flex-col gap-2" aria-label="Warnings">{item.flags.map((f, i) => <Flag key={i} text={f} />)}</ul>}

        <div className="mt-auto flex flex-col gap-2">
          {error && <p className="text-sm font-semibold text-red-700" role="alert">{error}</p>}
          {item.status !== "pending" ? (
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0" role="status">
                <StatusPill log={{ sync: "sent", status: item.status }} />
                {item.reason && <p className="text-sm mt-1 break-words">{item.reason}</p>}
              </div>
              <button className="press h-12 px-4 rounded-full bg-white/80 font-bold shrink-0" disabled={busy} onClick={() => decide("pending")}>
                {busy ? "Saving…" : "Undo"}
              </button>
            </div>
          ) : rejecting ? (
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); decide("rejected", reason.trim()); }}>
              <label className="text-sm font-bold" htmlFor={"why-" + item.id}>Reason (shown to {item.name})</label>
              <div className="flex flex-col gap-1.5">
                {REASONS.map((r) => (
                  <button type="button" key={r} aria-pressed={reason === r} onClick={() => setReason(r)}
                    className={"press min-h-11 px-3 rounded-2xl text-left text-sm font-semibold " + (reason === r ? "bg-[color:var(--leaf-soft)] ring-2 ring-[color:var(--leaf)]" : "bg-white/70")}>{r}</button>
                ))}
              </div>
              <input id={"why-" + item.id} value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder="Or write your own"
                className="h-12 rounded-2xl bg-white/80 px-3 border-2 border-[color:var(--leaf-soft)] focus:border-[color:var(--leaf)] outline-none" />
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="press h-12 rounded-full bg-white/80 font-bold" disabled={busy} onClick={() => setRejecting(false)}>Cancel</button>
                <button className="press h-12 rounded-full bg-red-600 text-white font-bold disabled:opacity-40" disabled={busy || !reason.trim()}>{busy ? "Saving…" : "Reject"}</button>
              </div>
            </form>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2">
                <button className="press h-14 rounded-full bg-white/80 text-red-700 font-bold" disabled={busy} onClick={() => setRejecting(true)}>Reject…</button>
                <button className="press h-14 rounded-full btn-primary font-bold" disabled={busy} onClick={() => decide("approved")}>{busy ? "Saving…" : "Approve"}</button>
              </div>
              <button className="press h-11 rounded-full text-sm font-bold text-[color:var(--ink-soft)] underline underline-offset-4" disabled={busy} onClick={() => decide("broken")}>
                Photo is broken, ask them to log it again
              </button>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

function Person({ p, me, onChange }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = async (blocked) => {
    setBusy(true); setError("");
    try { await api("setBlocked", { id: p.id, blocked }); onChange(p.id, blocked); setConfirm(false); } catch (err) { setError(problem(err)); }
    setBusy(false);
  };
  return (
    <li className="glass rounded-3xl p-3 pl-4">
      <div className="flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="font-bold truncate">{p.name}{p.email === me ? " (you)" : ""}</div>
          <div className="text-sm text-[color:var(--ink-soft)] truncate">{p.email}</div>
          <div className="text-sm text-[color:var(--ink-soft)]">{p.pickups} {p.pickups === 1 ? "pickup" : "pickups"}{p.blocked && <b className="text-red-700"> · Blocked</b>}</div>
        </div>
        {p.email !== me && !confirm && (
          <button className={"press h-12 px-4 rounded-full bg-white/80 font-bold " + (p.blocked ? "" : "text-red-700")} disabled={busy}
            aria-label={(p.blocked ? "Unblock " : "Block ") + p.name} onClick={() => (p.blocked ? set(false) : setConfirm(true))}>
            {busy ? "Saving…" : p.blocked ? "Unblock" : "Block"}
          </button>
        )}
      </div>
      {confirm && (
        <div className="mt-3">
          <p className="text-sm">{p.name} will be signed out and can't upload until you unblock them. Their pickups stay.</p>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <button className="press h-12 rounded-full bg-white/80 font-bold" disabled={busy} onClick={() => setConfirm(false)}>Cancel</button>
            <button className="press h-12 rounded-full bg-red-600 text-white font-bold" disabled={busy} onClick={() => set(true)}>{busy ? "Saving…" : "Block"}</button>
          </div>
        </div>
      )}
      {error && <p className="text-sm font-semibold text-red-700 mt-2" role="alert">{error}</p>}
    </li>
  );
}

export default function Admin({ me, go }) {
  const [filter, setFilter] = useState("pending");
  const [items, setItems] = useState(null); // null while loading
  const [more, setMore] = useState(false);
  const [waiting, setWaiting] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const request = useRef(0); // ignores replies for a tab that is no longer open

  const load = useCallback(async (which, offset = 0) => {
    const mine = ++request.current;
    setBusy(true); setError("");
    if (!offset) setItems(null);
    try {
      const [out, count] = await Promise.all([
        which === "people" ? api("adminPeople") : api("adminList", { status: which, offset }), api("adminWaiting")]);
      if (mine !== request.current) return;
      setItems((old) => {
        const have = new Set(offset ? old.map((x) => x.id) : []);
        return [...(offset ? old : []), ...out.items.filter((x) => !have.has(x.id))];
      });
      setMore(Boolean(out.more));
      setWaiting(count.waiting);
    } catch (err) {
      if (mine === request.current) setError(problem(err));
    }
    if (mine === request.current) setBusy(false);
  }, []);
  useEffect(() => { load(filter); }, [filter, load]);

  // a decided pickup stays on screen, with Undo, until the list is reloaded
  const onDecide = (id, status, reason) => {
    const before = items.find((x) => x.id === id).status;
    setItems((l) => l.map((x) => (x.id === id ? { ...x, status, reason } : x)));
    setWaiting((n) => n + (status === "pending") - (before === "pending"));
  };

  const people = useMemo(() => {
    const q = search.trim().toLowerCase();
    return filter === "people" && items ? items.filter((p) => (p.name + " " + p.email).toLowerCase().includes(q)) : [];
  }, [filter, items, search]);

  return (
    <div className="screen" style={{ maxWidth: 1120 }}>
      <header className="mb-4 flex items-center gap-3">
        <button className="press glass w-12 h-12 rounded-full grid place-items-center shrink-0" aria-label="Back to profile" onClick={() => go("profile")}>
          <Icon name="ChevronLeft" size={24} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className="font-display font-extrabold text-3xl">Review</h1>
          <p className="text-[color:var(--ink-soft)]">{waiting === null ? "Loading…" : waiting === 0 ? "All caught up" : `${waiting} waiting`}</p>
        </div>
        <button className="press glass w-12 h-12 rounded-full grid place-items-center text-[color:var(--leaf-deep)] shrink-0" aria-label="Refresh" disabled={busy} onClick={() => load(filter)}>
          <Icon name="RefreshCw" size={22} className={busy ? "animate-spin" : ""} />
        </button>
      </header>

      <div className="flex flex-wrap gap-2 mb-4" role="group" aria-label="Show">
        {FILTERS.map(([id, label]) => (
          <button key={id} aria-pressed={filter === id} onClick={() => { setItems(null); setFilter(id); }}
            className={"press h-11 px-4 rounded-full font-bold text-sm " + (filter === id ? "btn-primary" : "glass")}>{label}</button>
        ))}
      </div>

      {error && (
        <div className="glass rounded-3xl p-4 mb-4 flex items-center gap-3">
          <p className="flex-1 text-sm font-semibold text-red-700" role="alert">{error}</p>
          <button className="press h-11 px-4 rounded-full bg-white/80 font-bold" onClick={() => load(filter)}>Try again</button>
        </div>
      )}
      {!items && !error && <p className="text-center py-12 text-[color:var(--ink-soft)]" role="status">Loading…</p>}

      {items && filter === "people" && (
        <>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name or email" aria-label="Search people"
            className="glass w-full h-14 rounded-full px-5 mb-3 font-semibold outline-none" />
          <ul className="grid gap-3 md:grid-cols-2">
            {people.map((p) => <Person key={p.id} p={p} me={me} onChange={(id, blocked) => setItems((l) => l.map((x) => (x.id === id ? { ...x, blocked } : x)))} />)}
          </ul>
          {!people.length && <p className="text-center py-12 text-[color:var(--ink-soft)]">Nobody matches that search.</p>}
        </>
      )}

      {items && filter !== "people" && (items.length ? (
        <ul className="grid items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((x) => <PickupCard key={x.id} item={x} me={me} onDecide={onDecide} />)}
        </ul>
      ) : <p className="text-center py-12 text-[color:var(--ink-soft)]">{NONE[filter]}</p>)}

      {items && more && (
        <button className="press glass w-full h-14 rounded-full mt-4 font-bold" disabled={busy}
          onClick={() => load(filter, items.filter((x) => x.status === filter).length)}>{busy ? "Loading…" : "Show more"}</button>
      )}
    </div>
  );
}
