import { Icon, Ring, LogRow, Empty } from "../components.jsx";
import { kg, sum, isToday } from "../lib.js";

export default function Home({ logs, settings, go }) {
  const todayKg = sum(logs.filter((l) => isToday(l.ts)));
  const totalKg = sum(logs);
  const first = (settings.name || "Champ").split(" ")[0];

  return (
    <div className="screen">
      <header className="flex items-center justify-between mb-5">
        <div>
          <p className="text-[color:var(--ink-soft)] font-medium">
            {new Date().toLocaleDateString([], { weekday: "long", day: "numeric", month: "long" })}
          </p>
          <h1 className="font-display font-extrabold text-2xl">Hi, {first}</h1>
        </div>
        <button className="press w-14 h-14 rounded-full glass grid place-items-center text-[color:var(--leaf-deep)]"
          aria-label="Open profile" onClick={() => go("profile")}>
          <Icon name="User" size={26} />
        </button>
      </header>

      <section className="glass rounded-[32px] p-6 text-center">
        <Ring value={todayKg} goal={settings.goal} />
        <h2 className="font-display font-extrabold text-2xl mt-5">You collected {kg(todayKg)} kg trash today.</h2>
        <p className="text-[color:var(--leaf-deep)] font-semibold mt-1">
          {todayKg > 0 ? "Way to go champ!" : "Ready when you are, champ!"}
        </p>
      </section>

      <section className="grid grid-cols-2 gap-3 mt-4">
        <div className="glass rounded-3xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Total collected</div>
          <div className="font-display font-extrabold tnum text-4xl mt-1 leading-none">
            {kg(totalKg)}<span className="text-lg"> kg</span>
          </div>
        </div>
        <div className="glass rounded-3xl p-4">
          <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)]">Pickups</div>
          <div className="font-display font-extrabold tnum text-4xl mt-1 leading-none">{logs.length}</div>
        </div>
      </section>

      <button className="press btn-primary w-full h-20 rounded-full mt-5 font-display font-extrabold text-2xl flex items-center justify-center gap-3"
        onClick={() => go("add")}>
        <Icon name="Plus" size={32} stroke={3} /> Log pickup
      </button>

      <div className="flex items-center justify-between mt-7 mb-3">
        <h2 className="font-display font-bold text-xl">Recent</h2>
        {logs.length > 0 && (
          <button className="press h-11 px-4 rounded-full font-semibold text-[color:var(--leaf-deep)]" onClick={() => go("history")}>
            See all
          </button>
        )}
      </div>
      {logs.length === 0
        ? <Empty />
        : <ul className="flex flex-col gap-3 list-in">{logs.slice(0, 5).map((l) => <LogRow key={l.id} log={l} />)}</ul>}
    </div>
  );
}
