import { useMemo } from "react";
import { Header, LogRow, Empty } from "../components.jsx";
import { TYPES, kg, sum, dayKey, dayLabel, counted } from "../lib.js";

export default function History({ logs, onDelete, go, restoring }) {
  const groups = useMemo(() => {
    const m = new Map();
    logs.forEach((l) => {
      const k = dayKey(l.ts);
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(l);
    });
    return [...m.values()];
  }, [logs]);
  const valid = counted(logs);
  const total = sum(valid);
  const byType = TYPES.map((t) => ({ ...t, kg: sum(valid.filter((l) => l.type === t.id)) })).filter((t) => t.kg > 0);

  return (
    <div className="screen">
      <Header title="History" sub={logs.length ? `${logs.length} pickups · ${kg(total)} kg in total` : null} />
      {logs.length === 0 ? <Empty loading={restoring} onAdd={() => go("add")} /> : (
        <>
          <section className="glass rounded-3xl p-4 mb-5">
            <div className="text-xs font-bold uppercase tracking-wider text-[color:var(--ink-soft)] mb-3">By type</div>
            <div className="flex h-4 rounded-full overflow-hidden bg-[color:var(--ring-track)]">
              {total > 0 && byType.map((t) => <div key={t.id} style={{ width: (t.kg / total) * 100 + "%", background: t.color }} />)}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-2 mt-3">
              {byType.map((t) => (
                <div key={t.id} className="flex items-center gap-2 text-sm font-semibold">
                  <span className="w-3 h-3 rounded-full" style={{ background: t.color }} />
                  {t.label} <span className="tnum text-[color:var(--ink-soft)]">{kg(t.kg)} kg</span>
                </div>
              ))}
            </div>
          </section>
          {groups.map((g) => (
            <section key={dayKey(g[0].ts)} className="mb-5">
              <div className="flex justify-between items-baseline mb-2 px-1">
                <h2 className="font-display font-bold text-lg">{dayLabel(g[0].ts)}</h2>
                <span className="font-bold tnum text-[color:var(--leaf-deep)]">{kg(sum(counted(g)))} kg</span>
              </div>
              <ul className="flex flex-col gap-3">
                {g.map((l) => <LogRow key={l.id} log={l} onDelete={onDelete} />)}
              </ul>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
