/* The celebration chime after saving a pickup. Made in code: nothing to download, works offline. */

const NOTES = [523.25, 659.25, 783.99, 1046.5]; // C, E, G, high C

// one bell-like note: a quick attack that fades out, with a quieter, shorter overtone for sparkle
function bell(ctx, out, freq, at, length, volume) {
  for (const [ratio, vol, len] of [[1, volume, length], [3, volume * 0.18, length * 0.4]]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq * ratio;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(vol, at + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + len);
    osc.connect(gain).connect(out);
    osc.start(at);
    osc.stop(at + len + 0.02);
  }
}

// the tune: three quick steps up, then the high note rings with the chord under it (1.3 seconds in all)
export function chime(ctx, at) {
  NOTES.slice(0, 3).forEach((f, i) => bell(ctx, ctx.destination, f, at + i * 0.09, 0.35, 0.38));
  const end = at + 0.27;
  bell(ctx, ctx.destination, NOTES[3], end, 1, 0.44);
  bell(ctx, ctx.destination, NOTES[1], end, 0.8, 0.17);
  bell(ctx, ctx.destination, NOTES[2], end, 0.8, 0.17);
}

let ctx = null;

// Call this directly from a tap: phones only allow sound that a tap started.
export async function celebrate() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    // iPhone: follow the silent switch, and don't stop music that is playing
    if (navigator.audioSession) navigator.audioSession.type = "ambient";
    ctx ||= new Ctx();
    const tapped = performance.now();
    if (ctx.state !== "running") await ctx.resume();
    if (performance.now() - tapped > 1000) return; // the moment has passed
    chime(ctx, ctx.currentTime + 0.03);
  } catch { /* no sound available: the confetti and vibration still play */ }
}
