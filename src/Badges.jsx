import { useState } from "react";
import { BADGES, SECRET_BADGE } from "./badges.js";
import first from "./assets/badges/first-pickup.png";
import streak from "./assets/badges/streak-keeper.png";
import heavy from "./assets/badges/heavy-lifter.png";
import sort from "./assets/badges/sort-master.png";
import captain from "./assets/badges/cleanup-captain.png";
import trusted from "./assets/badges/trusted-spotter.png";
import banned from "./assets/badges/banned.png";

const IMAGES = { first, streak, heavy, sort, captain, trusted, banned };

// Home: all of them, faded until earned (the hidden one only appears once earned, centred below). Tapping one shows how to earn it.
export function BadgeRow({ badges }) {
  const [openId, setOpenId] = useState(null);
  const open = badges.find((b) => b.id === openId);
  return (
    <section className="glass rounded-3xl p-4 mt-3" aria-label="Badges">
      <div className="flex items-baseline justify-between text-xs font-bold text-[color:var(--ink-soft)]">
        <h2 className="uppercase tracking-wider">Badges</h2>
        <span className="tnum">{badges.filter((b) => b.earned).length} of {badges.length}</span>
      </div>
      <div className="grid grid-cols-3 gap-1 mt-2">
        {badges.map((b) => (
          <button key={b.id} className={"press rounded-2xl py-1.5 flex flex-col items-center gap-1 " + (b.id === SECRET_BADGE.id ? "col-start-2 " : "") + (b.id === openId ? "bg-[color:var(--leaf-soft)]" : "")}
            aria-expanded={b.id === openId} aria-label={`${b.name}, ${b.earned ? "earned" : "not earned yet"}`}
            onClick={() => setOpenId(b.id === openId ? null : b.id)}>
            <img src={IMAGES[b.id]} alt="" width="56" height="56" className={"w-14 h-14 " + (b.earned ? "" : "grayscale opacity-35")} />
            <span className={"text-xs font-semibold leading-tight text-center " + (b.earned ? "" : "text-[color:var(--ink-soft)]")}>{b.name}</span>
          </button>
        ))}
      </div>
      {open && (
        <p className="text-sm text-[color:var(--ink-soft)] mt-2" role="status">
          {open.about} <b className="text-[color:var(--leaf-deep)]">{open.earned ? "Earned!" : open.progress + "."}</b>
        </p>
      )}
    </section>
  );
}

// Leaderboard: only the earned ones (never the hidden one, which isn't in BADGES), small, after the name
export function BadgeIcons({ ids }) {
  const earned = BADGES.filter((b) => ids?.includes(b.id));
  if (!earned.length) return null;
  return (
    <span className="flex shrink-0 gap-0.5">
      {earned.map((b) => <img key={b.id} src={IMAGES[b.id]} alt={b.name} title={b.name} width="24" height="24" className="w-6 h-6" />)}
    </span>
  );
}
