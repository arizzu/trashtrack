/* Photo handling for pickups:
   - a review-sized photo (720px) and a small thumbnail (160px) for the admin Sheet
   - a 64-bit "difference hash" fingerprint, so the same photo is spotted even after resizing or re-saving
   - the date the photo was taken, read from the camera's EXIF data (null if the photo has none) */

export async function processPhoto(file) {
  let takenAt = null;
  try { takenAt = await readExifDate(file); } catch { /* no usable EXIF */ }
  const img = await loadImage(file);
  if (!img.naturalWidth || !img.naturalHeight) throw new Error("Photo has no pixels");
  const photo = draw(img, 720, 0.72);
  // a canvas that failed to draw gives a tiny or non-JPEG result: catch it here instead of uploading it
  if (!photo.startsWith("data:image/jpeg") || photo.length < 4000) throw new Error("Photo came out empty");
  return { photo, thumb: draw(img, 160, 0.6), hash: dHash(img), takenAt };
}

// shrink a photo sent back by the server into a small thumbnail for the phone's history
export async function toThumb(dataUrl) {
  if (dataUrl.length < 20000) return dataUrl;
  const img = await new Promise((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });
  return draw(img, 160, 0.6);
}

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
    img.src = url;
  });
}

function draw(img, max, quality) {
  const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(img.naturalWidth * s));
  c.height = Math.max(1, Math.round(img.naturalHeight * s));
  c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

// difference hash: shrink to 9x8 grey pixels, one bit per "is the left pixel brighter than the right"
export function dHash(img) {
  const c = document.createElement("canvas");
  c.width = 9;
  c.height = 8;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 9, 8);
  const d = ctx.getImageData(0, 0, 9, 8).data;
  const grey = (x, y) => { const i = (y * 9 + x) * 4; return d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; };
  let hex = "";
  for (let y = 0; y < 8; y++) {
    let byte = 0;
    for (let x = 0; x < 8; x++) byte = (byte << 1) | (grey(x, y) > grey(x + 1, y) ? 1 : 0);
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

// read DateTimeOriginal (or DateTime) from a JPEG's EXIF block; returns ms since epoch or null
export async function readExifDate(file) {
  const buf = await file.slice(0, 256 * 1024).arrayBuffer();
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return null; // not a JPEG
  let off = 2;
  while (off + 4 <= v.byteLength) {
    const marker = v.getUint16(off);
    if ((marker & 0xff00) !== 0xff00) break;
    const size = v.getUint16(off + 2);
    if (marker === 0xffe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) return parseTiffDate(v, off + 10);
    if (marker === 0xffda) break; // image data starts; no EXIF before it
    off += 2 + size;
  }
  return null;
}

function parseTiffDate(v, t) {
  const le = v.getUint16(t) === 0x4949;
  const u16 = (o) => v.getUint16(t + o, le);
  const u32 = (o) => v.getUint32(t + o, le);
  const readIFD = (o) => {
    const out = {};
    const n = u16(o);
    for (let i = 0; i < n; i++) {
      const e = o + 2 + i * 12;
      out[u16(e)] = { count: u32(e + 4), valOff: e + 8 };
    }
    return out;
  };
  const ascii = (ent) => {
    const at = ent.count > 4 ? u32(ent.valOff) : ent.valOff;
    let s = "";
    for (let i = 0; i < ent.count - 1; i++) s += String.fromCharCode(v.getUint8(t + at + i));
    return s;
  };
  const ifd0 = readIFD(u32(4));
  let text = null;
  if (ifd0[0x8769]) {
    const exif = readIFD(u32(ifd0[0x8769].valOff));
    if (exif[0x9003]) text = ascii(exif[0x9003]);
  }
  if (!text && ifd0[0x0132]) text = ascii(ifd0[0x0132]);
  const m = text && text.match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  // EXIF time has no time zone; it is the phone's local time, which is also how we read it here
  const ms = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime();
  return Number.isFinite(ms) ? ms : null;
}
