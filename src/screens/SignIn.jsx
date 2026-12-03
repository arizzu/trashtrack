import { useEffect, useRef, useState } from "react";
import { Icon } from "../components.jsx";
import { api, renderGoogleButton } from "../api.js";

export default function SignIn({ onSignedIn, error: initialError }) {
  const btnRef = useRef(null);
  const [error, setError] = useState(initialError || "");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const doneRef = useRef(onSignedIn);
  doneRef.current = onSignedIn;

  useEffect(() => {
    let alive = true;
    renderGoogleButton(btnRef.current, async (credential) => {
      setBusy(true);
      setError("");
      try {
        const out = await api("signIn", { credential });
        doneRef.current({ token: out.session, email: out.email, name: out.name, picture: out.picture });
      } catch (err) {
        if (alive) setError(err.message);
      } finally {
        if (alive) setBusy(false);
      }
    }).then(() => alive && setReady(true), (err) => alive && setError(err.message));
    return () => { alive = false; };
  }, []);

  return (
    <div className="screen flex flex-col justify-center min-h-full" style={{ paddingBottom: "calc(env(safe-area-inset-bottom, 0px) + 24px)" }}>
      <section className="glass rounded-[36px] px-6 py-8 text-center">
        <div className="mx-auto w-20 h-20 rounded-[26px] btn-primary grid place-items-center">
          <Icon name="Trash2" size={40} stroke={2.4} />
        </div>
        <h1 className="font-display font-extrabold text-3xl mt-5">TrashTrack</h1>
        <p className="text-[color:var(--ink-soft)] mt-2">
          Log your litter pickups and team up at clean-up events.
        </p>

        <div className="mt-7 min-h-[48px] flex justify-center">
          <div ref={btnRef} className={busy ? "opacity-40 pointer-events-none" : ""} style={{ width: "100%", maxWidth: 320, display: "flex", justifyContent: "center" }} />
          {!ready && !error && <span className="text-sm text-[color:var(--ink-soft)] self-center">Loading Google sign-in…</span>}
        </div>
        {busy && <p className="text-sm text-[color:var(--ink-soft)] mt-3">Signing you in…</p>}
        {error && <p className="text-sm font-semibold text-red-600 mt-3" role="alert">{error}</p>}
      </section>

      <section className="glass rounded-3xl p-4 mt-4 flex gap-3 items-start text-left">
        <span className="text-[color:var(--leaf)] mt-0.5"><Icon name="ShieldCheck" size={22} /></span>
        <p className="text-sm text-[color:var(--ink-soft)]">
          <b className="text-[color:var(--ink)]">How your data is used.</b> Your name, email, pickup photos and weights are
          sent to the TrashTrack organisers so they can check entries and count event totals. Photos may show places or
          people, so please avoid photographing faces. Ask the organisers to delete your data at any time.
        </p>
      </section>
    </div>
  );
}
