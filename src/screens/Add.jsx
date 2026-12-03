import { useRef, useState } from "react";
import { Header, Icon, Stepper } from "../components.jsx";
import { TYPES } from "../lib.js";
import { processPhoto } from "../photo.js";

const DEFAULT_WEIGHT = 0.5;

export default function Add({ onSave }) {
  const [type, setType] = useState(null);
  const [weight, setWeight] = useState(DEFAULT_WEIGHT);
  const [shot, setShot] = useState(null); // { photo, thumb, hash, takenAt }
  const [photoError, setPhotoError] = useState("");
  const photo = shot && shot.photo;
  const setPhoto = (v) => setShot(v);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);

  const step = (d) => setWeight((w) => Math.max(0, Math.min(500, Math.round(((Number(w) || 0) + d) * 10) / 10)));
  const canSave = type && Number(weight) > 0 && photo && !busy;
  const missing = [!type && "a trash type", !(Number(weight) > 0) && "a weight", !photo && "a photo"].filter(Boolean);
  const missingText = missing.length > 1
    ? missing.slice(0, -1).join(", ") + " and " + missing[missing.length - 1]
    : missing[0];

  async function onPhoto(e) {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    setBusy(true);
    setPhotoError("");
    try {
      setShot(await processPhoto(f));
    } catch (err) {
      console.warn(err);
      setPhotoError("That photo couldn't be opened. Try taking it again.");
    }
    setBusy(false);
    e.target.value = "";
  }

  const label = "font-bold text-sm uppercase tracking-wider text-[color:var(--ink-soft)] mb-3";

  return (
    <div className="screen">
      <Header title="Log pickup" sub="Three taps and you're done." />

      <h2 className={label}>1 · Trash type</h2>
      <div className="grid grid-cols-3 gap-3">
        {TYPES.map((t) => (
          <button key={t.id}
            className={"press type-tile glass rounded-3xl h-28 flex flex-col items-center justify-center gap-2 " + (type === t.id ? "on" : "")}
            aria-pressed={type === t.id} onClick={() => setType(t.id)}>
            <span className="grid place-items-center w-12 h-12 rounded-2xl" style={{ background: t.color + "22", color: t.color }}>
              <Icon name={t.icon} size={28} />
            </span>
            <span className="font-bold">{t.label}</span>
          </button>
        ))}
      </div>

      <h2 className={label + " mt-7"}>2 · Weight</h2>
      <div className="glass rounded-3xl p-3">
        <Stepper step={0.1} label="weight" onStep={step} value={
          <label className="block">
            <input id="weight" type="number" inputMode="decimal" step="0.1" min="0" value={weight}
              onChange={(e) => setWeight(e.target.value)} onBlur={() => step(0)}
              className="w-full bg-transparent text-center font-display font-extrabold tnum text-5xl outline-none"
              aria-label="Weight in kilograms" />
            <span className="block text-sm font-semibold text-[color:var(--ink-soft)]">kg</span>
          </label>
        } />
      </div>

      <h2 className={label + " mt-7"}>3 · Photo</h2>
      <input ref={fileRef} id="photo" type="file" accept="image/*" capture="environment" className="hidden" onChange={onPhoto} />
      {photo ? (
        <div className="relative pop-in">
          <img src={photo} alt="Pickup photo" className="w-full max-h-64 object-cover rounded-3xl" />
          <button className="press absolute top-3 right-3 w-12 h-12 rounded-full glass grid place-items-center"
            aria-label="Remove photo" onClick={() => setPhoto(null)}>
            <Icon name="X" size={24} />
          </button>
        </div>
      ) : (
        <button className="press glass w-full h-20 rounded-full flex items-center justify-center gap-3 font-bold text-lg text-[color:var(--leaf-deep)]"
          onClick={() => fileRef.current && fileRef.current.click()}>
          <Icon name={busy ? "Loader" : "Camera"} size={28} className={busy ? "animate-spin" : ""} />
          {busy ? "Processing…" : "Take photo"}
        </button>
      )}

      {photoError && <p className="text-center text-sm font-semibold text-red-600 mt-3" role="alert">{photoError}</p>}

      <button className="press btn-primary w-full h-20 rounded-full mt-8 font-display font-extrabold text-2xl flex items-center justify-center gap-3"
        disabled={!canSave} onClick={() => onSave({ type, weight: Math.round(Number(weight) * 10) / 10, ...shot })}>
        <Icon name="Check" size={30} stroke={3} /> Save
      </button>
      {missing.length > 0 && !busy && (
        <p className="text-center text-sm text-[color:var(--ink-soft)] mt-3">Add {missingText} to save.</p>
      )}
    </div>
  );
}
