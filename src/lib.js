import { useEffect, useRef, useState } from "react";

export const TYPES = [
  { id: "plastic", label: "Plastic", icon: "CupSoda", color: "#0ea5e9" },
  { id: "paper", label: "Paper", icon: "Newspaper", color: "#d97706" },
  { id: "glass", label: "Glass", icon: "Wine", color: "#14b8a6" },
  { id: "metal", label: "Metal", icon: "Cylinder", color: "#64748b" },
  { id: "general", label: "General", icon: "Trash2", color: "#16a34a" },
];
export const typeOf = (id) => TYPES.find((t) => t.id === id) || TYPES[4];

export const DEFAULT_SETTINGS = { name: "Champ", goal: 5 };

export const kg = (n) => {
  const v = Math.round((n || 0) * 10) / 10;
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
};
export const dayKey = (ts) => new Date(ts).toDateString();
export const isToday = (ts) => dayKey(ts) === new Date().toDateString();
export const timeStr = (ts) => new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const dayLabel = (ts) => {
  if (isToday(ts)) return "Today";
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (dayKey(ts) === y.toDateString()) return "Yesterday";
  return new Date(ts).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" });
};
export const sum = (logs) => logs.reduce((a, l) => a + (Number(l.weight) || 0), 0);

// state that survives reloads (kept in this phone's browser)
export function useStored(key, init) {
  const [v, setV] = useState(() => {
    try {
      const s = localStorage.getItem(key);
      return s ? JSON.parse(s) : init;
    } catch {
      return init;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch (e) {
      console.warn("Could not save", key, e);
    }
  }, [key, v]);
  return [v, setV];
}

// shrink camera photos so they fit in phone storage
export function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const img = new Image();
      img.onerror = reject;
      img.onload = () => {
        const max = 480;
        const s = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/jpeg", 0.7));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ---------- haptics ----------
   Android: the Vibration API.
   iPhone: Safari has no Vibration API, but toggling a hidden <input switch>
   (Safari 18+) plays the system haptic tick, so we click one off-screen. */
let iosSwitch = null;
const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function iosTick() {
  if (!iosSwitch) {
    const label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0;pointer-events:none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
    iosSwitch = label;
  }
  iosSwitch.click();
}

// pattern: a number (ms) or an array like [12, 60, 24]
export function haptic(pattern = 10) {
  try {
    if (typeof navigator.vibrate === "function") navigator.vibrate(pattern);
    else if (isIOS()) iosTick();
  } catch {
    /* haptics unavailable */
  }
}

// hold-to-repeat for +/- buttons (handy with gloves)
export function useHold(fn) {
  const timer = useRef(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const stop = () => {
    clearTimeout(timer.current);
    timer.current = null;
  };
  const start = (e) => {
    e.preventDefault();
    fnRef.current();
    let delay = 380;
    const loop = () => {
      fnRef.current();
      haptic(6); // a light tick for every repeated step (the first tap is covered by the click haptic)
      delay = Math.max(60, delay * 0.8);
      timer.current = setTimeout(loop, delay);
    };
    timer.current = setTimeout(loop, delay);
  };
  useEffect(() => stop, []);
  return {
    onPointerDown: start,
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    onContextMenu: (e) => e.preventDefault(),
  };
}

// sample teammates, generated from the code so everyone with the same code sees the same names
export function demoMembers(code) {
  let seed = [...code].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0;
  const rnd = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const names = ["Aisyah", "Ravi", "Mei Ling", "Hafiz", "Priya", "Daniel", "Nurul", "Kumar", "Siti", "Jason"];
  const n = 3 + Math.floor(rnd() * 4);
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({
      name: names[Math.floor(rnd() * names.length)] + " " + "ABCDEFGHJKLMN"[i] + ".",
      kg: Math.round((1 + rnd() * 9) * 10) / 10,
    });
  }
  return out;
}
