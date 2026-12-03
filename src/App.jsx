import { useEffect, useState } from "react";
import { Nav, Success } from "./components.jsx";
import { useStored, DEFAULT_SETTINGS } from "./lib.js";
import Home from "./screens/Home.jsx";
import History from "./screens/History.jsx";
import Add from "./screens/Add.jsx";
import Event from "./screens/Event.jsx";
import Profile from "./screens/Profile.jsx";

const TABS = ["home", "history", "add", "event", "profile"];
const fromHash = () => {
  const h = (location.hash || "").slice(1);
  return TABS.includes(h) ? h : "home";
};

export default function App() {
  const [tab, setTab] = useState(fromHash);
  const [logs, setLogs] = useStored("tt.logs", []);
  const [settings, setSettings] = useStored("tt.settings", DEFAULT_SETTINGS);
  const [event, setEvent] = useStored("tt.event", null);
  const [saved, setSaved] = useState(null);

  const go = (t) => {
    setTab(t);
    try { history.replaceState(null, "", "#" + t); } catch { /* ignore */ }
    window.scrollTo(0, 0);
  };

  useEffect(() => {
    const f = () => setTab(fromHash());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);

  const save = (entry) => {
    const log = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), ts: Date.now(), ...entry };
    setLogs((l) => [log, ...l]);
    setSaved(log);
    try { navigator.vibrate?.(30); } catch { /* ignore */ }
    setTimeout(() => { setSaved(null); go("home"); }, 1500);
  };

  let screen;
  if (tab === "history") screen = <History logs={logs} go={go} onDelete={(id) => setLogs((l) => l.filter((x) => x.id !== id))} />;
  else if (tab === "add") screen = <Add onSave={save} />;
  else if (tab === "event") screen = <Event logs={logs} settings={settings} event={event} setEvent={setEvent} />;
  else if (tab === "profile") screen = (
    <Profile logs={logs} settings={settings} setSettings={setSettings}
      onReset={() => { setLogs([]); setEvent(null); setSettings(DEFAULT_SETTINGS); }} />
  );
  else screen = <Home logs={logs} settings={settings} go={go} />;

  return (
    <>
      <div className="bg-blobs" aria-hidden="true"><span /><span /><span /><span /></div>
      <main key={tab}>{screen}</main>
      <Nav tab={tab} go={go} />
      {saved && <Success weight={saved.weight} />}
    </>
  );
}
