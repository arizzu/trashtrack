import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Nav, Success } from "./components.jsx";
import { useStored, haptic, DEFAULT_SETTINGS } from "./lib.js";
import { cloudEnabled } from "./config.js";
import { badgesFor } from "./badges.js";
import { celebrate } from "./sound.js";
import { useCloud } from "./cloud.js";
import { api } from "./api.js";
import Home from "./screens/Home.jsx";
import History from "./screens/History.jsx";
import Add from "./screens/Add.jsx";
import Event from "./screens/Event.jsx";
import Profile from "./screens/Profile.jsx";
import SignIn from "./screens/SignIn.jsx";

const Admin = lazy(() => import("./screens/Admin.jsx")); // only organisers download this

const TABS = ["home", "history", "add", "event", "profile", "admin"];
const fromHash = () => {
  const h = (location.hash || "").slice(1);
  return TABS.includes(h) ? h : "home";
};
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2, 10));

export default function App() {
  const [tab, setTab] = useState(fromHash);
  const [logs, setLogs] = useStored("tt.logs", []);
  const [settings, setSettings] = useStored("tt.settings", DEFAULT_SETTINGS);
  const [event, setEvent] = useStored("tt.event", null);
  const [saved, setSaved] = useState(null);
  const badges = useMemo(() => badgesFor(logs, settings), [logs, settings]);
  const cloud = useCloud({ logs, setLogs, settings, setSettings });

  // older versions could set the name to the person's email, which then showed on leaderboards
  useEffect(() => {
    if (!String(settings.name).includes("@")) return;
    const fromGoogle = cloud.session?.name && !cloud.session.name.includes("@") ? cloud.session.name : "";
    setSettings((st) => ({ ...st, name: fromGoogle || st.name.split("@")[0] || DEFAULT_SETTINGS.name }));
  }, [settings.name, cloud.session, setSettings]);

  // null: not known yet
  const [isAdmin, setIsAdmin] = useState(null);
  useEffect(() => {
    if (!cloudEnabled || !cloud.session) return setIsAdmin(null);
    let alive = true;
    api("isAdmin").then((r) => alive && setIsAdmin(r.admin), () => alive && setIsAdmin(false));
    return () => { alive = false; };
  }, [cloud.session]);

  const go = (t) => {
    setTab(t);
    try { history.replaceState(null, "", "#" + t); } catch { /* ignore */ }
    window.scrollTo(0, 0);
  };

  // every button tap gives a short haptic tick
  useEffect(() => {
    const onClick = (e) => {
      if (e.target instanceof Element && e.target.closest("button")) haptic(10);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  useEffect(() => {
    const f = () => setTab(fromHash());
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);

  const save = (entry) => {
    celebrate();
    const log = {
      id: newId(), ts: Date.now(), ...entry,
      eventCode: event?.code || "",
      ...(cloudEnabled ? { sync: "queued", status: "pending" } : {}),
    };
    setLogs((l) => [log, ...l]);
    setSaved(log);
    setTimeout(() => haptic([14, 70, 28]), 120); // double "success" buzz after the tap tick
    setTimeout(() => { setSaved(null); go("home"); }, 1500);
    if (cloudEnabled) setTimeout(cloud.upload, 1700); // after the new log is in state
  };

  const signOut = () => {
    if (cloudEnabled) api("signOut").catch(() => {}); // ends the session on the server too (reads the token before it's cleared)
    cloud.setSession(null);
    setLogs([]);
    setEvent(null);
    setSettings(DEFAULT_SETTINGS);
    go("home");
  };

  if (cloudEnabled && !cloud.session) {
    return (
      <>
        <div className="bg-blobs" aria-hidden="true"><span /><span /><span /><span /></div>
        <SignIn error={cloud.sync.code === "blocked" ? cloud.sync.error : ""}
          onSignedIn={(s) => {
            cloud.setSession(s);
            setSettings((st) => ({ ...st, name: s.name || st.name }));
          }} />
      </>
    );
  }

  // local deletes are only for pickups that haven't reached the admins yet
  const onDelete = (id) => setLogs((l) => l.filter((x) => x.id !== id || x.sync === "sent"));

  let screen;
  if (tab === "history") screen = <History logs={logs} go={go} onDelete={onDelete} restoring={cloud.restoring} />;
  else if (tab === "add") screen = <Add onSave={save} />;
  else if (tab === "event") screen = <Event logs={logs} badges={badges} settings={settings} setSettings={setSettings} event={event} setEvent={setEvent} />;
  else if (tab === "admin" && cloudEnabled && isAdmin !== false) screen = isAdmin
    ? <Suspense fallback={null}><Admin me={cloud.session.email} go={go} /></Suspense>
    : null;
  else if (tab === "profile") screen = (
    <Profile isAdmin={isAdmin} go={go} logs={logs} settings={settings} setSettings={setSettings} cloud={cloud} onSignOut={signOut}
      onReset={() => { setLogs([]); setEvent(null); setSettings(DEFAULT_SETTINGS); }} />
  );
  else screen = <Home logs={logs} badges={badges} settings={settings} go={go} cloud={cloud} />;

  return (
    <>
      <div className="bg-blobs" aria-hidden="true"><span /><span /><span /><span /></div>
      <main key={tab}>{screen}</main>
      <Nav tab={tab === "admin" ? "profile" : tab} go={go} />
      {saved && <Success weight={saved.weight} />}
    </>
  );
}
