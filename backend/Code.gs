/**
 * TrashTrack backend — Google Apps Script bound to the admin Google Sheet.
 *
 * The phone app POSTs JSON here. This script:
 *   - checks Google sign-in and hands out 30-day sessions
 *   - saves each pickup photo into a Drive folder and adds a row to the "Pickups" sheet
 *   - flags suspicious pickups (duplicate photo, old photo, too heavy, too many per hour)
 *   - serves each user's review status and real event totals (approved pickups only)
 *
 * Admins review in the Sheet: set Status to Approved / Rejected / Broken photo and write a Reason.
 * Setup steps: see SETUP.md next to this file.
 */

// ---------------------------------------------------------------------------
// Settings — edit these
// ---------------------------------------------------------------------------
const CONFIG = {
  // OAuth client ID from Google Cloud Console (SETUP.md step 3)
  CLIENT_ID: '828850197030-jfrkf8jhaeptbh6t5700d3407ffc5k7g.apps.googleusercontent.com',
  PHOTO_FOLDER_NAME: 'TrashTrack Photos',
  MAX_KG: 25,               // flag a single pickup heavier than this
  MAX_PER_HOUR: 10,         // flag when one person logs more than this in an hour
  HARD_LIMIT_PER_HOUR: 20,  // refuse uploads past this many per person per hour (they upload later)
  MAX_PHOTO_AGE_HOURS: 6,   // flag photos taken longer ago than this
  DUP_DISTANCE: 6,          // photo fingerprints this close (0–64) count as the same photo
  SESSION_DAYS: 30,         // how long a sign-in lasts on a phone
  // Per-account limits per hour, sized for a ~60-person event (each limit counts one Google account,
  // so a whole event sharing one Wi-Fi network doesn't share a limit).
  SIGNINS_PER_HOUR: 15,     // sign-ins (each one makes a server session)
  GOOGLE_CHECKS_PER_HOUR: 400, // sign-in checks sent to Google, all accounts together (Google allows 20,000 a day)
  SESSIONS_PER_ACCOUNT: 5,  // phones/browsers signed in at once; the oldest is signed out past this
  EVENTS_PER_HOUR: 5,       // new events created
  JOINS_PER_HOUR: 30,       // join attempts (also slows down guessing event codes)
  CHECKS_PER_HOUR: 180,     // status checks + leaderboard loads (the app uses about 25 an hour)
  DRIVE_PHOTOS_PER_CHECK: 10, // old pickups whose photo is read from Drive in one history restore
};

const TYPES = ['plastic', 'paper', 'glass', 'metal', 'general'];
const STATUSES = ['Pending', 'Approved', 'Rejected', 'Broken photo'];
const BROKEN_REASON = "The photo didn't upload properly. Please log this pickup again.";

// how a Sheet status is reported to the app
function appStatus_(status, reason) {
  const st = String(status || 'Pending');
  if (st === 'Broken photo') return { status: 'broken', reason: String(reason || '') || BROKEN_REASON };
  return { status: st.toLowerCase(), reason: String(reason || '') };
}

const P_HEADERS = ['ID', 'Logged at', 'Email', 'Name', 'Type', 'Weight (kg)', 'Photo', 'Photo link', 'Photo taken',
  'Flags', 'Status', 'Reviewed by', 'Reviewed at', 'Reason', 'Event', 'Photo hash', 'Photo file ID', 'Thumb'];
const U_HEADERS = ['Email', 'Name', 'First seen', 'Blocked'];
const E_HEADERS = ['Code', 'Name', 'Created by', 'Created at'];
const M_HEADERS = ['Event code', 'Email', 'Name', 'Joined at'];

// 1-based column numbers for the Pickups sheet, e.g. P.Status, P.WeightKg, P.PhotoFileID
const P = P_HEADERS.reduce((o, h, i) => {
  const key = h.split(/[^A-Za-z]+/).filter(Boolean).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
  o[key] = i + 1;
  return o;
}, {});
// columns read on every request: everything before the large Thumb column, which is read only when needed
const P_DATA_COLS = P.Thumb - 1;

// ---------------------------------------------------------------------------
// Web app entry points
// ---------------------------------------------------------------------------
// bump when the app needs new script features; the app warns when the deployed script is older
const VERSION = 9;

function doGet() {
  return json_({ ok: true, app: 'TrashTrack', version: VERSION, message: 'Backend is running.' });
}

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return json_({ ok: false, error: 'Bad request' });
  }
  const fn = ACTIONS[body.action];
  if (!fn) return json_({ ok: false, error: 'Unknown action' });
  try {
    return json_(Object.assign({ ok: true, version: VERSION }, fn(body)));
  } catch (err) {
    console.error(body.action, err);
    // only our own messages go back to the phone; anything unexpected stays in the script's log
    if (err.code) return json_({ ok: false, error: err.message, code: err.code });
    return json_({ ok: false, error: 'Something went wrong on the server. Please try again.', code: 'error' });
  }
}

const ACTIONS = {
  signIn: signIn_,
  signOut: signOut_,
  submit: submit_,
  mine: mine_,
  createEvent: createEvent_,
  joinEvent: joinEvent_,
  eventStats: eventStats_,
};

// ---------------------------------------------------------------------------
// Sign-in and sessions
// ---------------------------------------------------------------------------
function signIn_(b) {
  // each Google sign-in can be used once: a replayed one is refused before calling Google,
  // so replays can't fill the session store or use up the daily limit on Google checks
  const cache = CacheService.getScriptCache();
  const credKey = typeof b.credential === 'string' && b.credential.length < 5000
    ? 'cred_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b.credential)) : '';
  if (credKey && cache.get(credKey)) throw err_('This sign-in was already used. Please sign in again.', 'auth');
  const info = verifyGoogleToken_(b.credential);
  cache.put(credKey, '1', 21600); // Google sign-ins expire within an hour
  rateLimit_('signin_' + info.email, CONFIG.SIGNINS_PER_HOUR, 'Too many sign-ins in the last hour. Please try again later.');
  const googleName = safeText_(info.name || info.given_name, 60);
  const user = upsertUser_(info.email, displayName_(googleName, info.email));
  // earlier versions saved the email as the name when Google sent none: replace it with a real one
  if (googleName && String(user.name).indexOf('@') >= 0) {
    sheet_('Users', U_HEADERS).getRange(user.row, 2).setValue(googleName);
    user.name = googleName;
  }
  if (user.blocked) throw err_('This account is blocked. Please contact the organisers.', 'blocked');

  const props = PropertiesService.getScriptProperties();
  pruneSessions_(props, info.email);
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  props.setProperty('s_' + token, JSON.stringify({ email: info.email, exp: Date.now() + CONFIG.SESSION_DAYS * 864e5 }));
  return { session: token, email: info.email, name: user.name, picture: info.picture || '' };
}

function verifyGoogleToken_(credential) {
  if (!credential) throw err_('Missing Google sign-in.', 'auth');
  // Cheap checks first, so junk never reaches Google: it must look like a Google sign-in for this app
  // that hasn't expired. (Google's check below still verifies the signature.)
  let claims = null;
  try {
    const parts = String(credential).split('.');
    if (parts.length === 3) claims = JSON.parse(Utilities.newBlob(Utilities.base64DecodeWebSafe(parts[1])).getDataAsString());
  } catch (e) { claims = null; }
  if (!claims || claims.aud !== CONFIG.CLIENT_ID || !/accounts\.google\.com$/.test(String(claims.iss || '')) ||
      !(Number(claims.exp) * 1000 > Date.now())) {
    throw err_('Google sign-in could not be verified. Try again.', 'auth');
  }
  // Overall cap on Google checks, so even well-formed fakes can't use up the daily limit (20,000).
  // Far above what a 60-person event needs.
  rateLimit_('google_checks', CONFIG.GOOGLE_CHECKS_PER_HOUR, 'Sign-in is busy right now. Please try again in a few minutes.');
  const res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(credential),
    { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw err_('Google sign-in could not be verified. Try again.', 'auth');
  const info = JSON.parse(res.getContentText());
  if (info.aud !== CONFIG.CLIENT_ID) throw err_('This sign-in belongs to a different app.', 'auth');
  if (String(info.email_verified) !== 'true') throw err_('Your Google email is not verified.', 'auth');
  if (Number(info.exp) * 1000 < Date.now()) throw err_('Sign-in expired. Try again.', 'auth');
  return info;
}

// ends this phone's session on the server too, so the token can't be reused
function signOut_(b) {
  if (typeof b.session === 'string' && /^[0-9a-f]{64}$/.test(b.session)) {
    PropertiesService.getScriptProperties().deleteProperty('s_' + b.session);
  }
  return {};
}

function requireUser_(b) {
  const props = PropertiesService.getScriptProperties();
  const raw = b.session && props.getProperty('s_' + b.session);
  if (!raw) throw err_('Please sign in again.', 'auth');
  const s = JSON.parse(raw);
  if (s.exp < Date.now()) {
    props.deleteProperty('s_' + b.session);
    throw err_('Please sign in again.', 'auth');
  }
  const user = findUser_(s.email);
  if (user && user.blocked) throw err_('This account is blocked. Please contact the organisers.', 'blocked');
  // b.userName: the name the person set in the app. (Older apps sent it as b.name on submit only;
  // on createEvent b.name is the EVENT name, so it must never be used as the person's name.)
  const given = safeText_(b.userName || (b.action === 'submit' ? b.name : ''), 60);
  return { email: s.email, name: given || safeText_(user && user.name, 60) || displayName_('', s.email) };
}

// removes expired sessions, and this account's oldest ones so a new sign-in stays within SESSIONS_PER_ACCOUNT
function pruneSessions_(props, email) {
  const all = props.getProperties();
  const now = Date.now();
  const mine = [];
  Object.keys(all).forEach((k) => {
    if (k.indexOf('s_') !== 0) return;
    let s;
    try { s = JSON.parse(all[k]); } catch (e) { props.deleteProperty(k); return; }
    if (s.exp < now) props.deleteProperty(k);
    else if (s.email === email) mine.push({ k: k, exp: s.exp });
  });
  mine.sort((a, c) => a.exp - c.exp);
  mine.slice(0, Math.max(0, mine.length - (CONFIG.SESSIONS_PER_ACCOUNT - 1))).forEach((m) => props.deleteProperty(m.k));
}

// counts one use of `key` in the last hour and refuses past `max` (kept in the script cache, so it's best-effort)
function rateLimit_(key, max, message) {
  const cache = CacheService.getScriptCache();
  const hourAgo = Date.now() - 36e5;
  let times = [];
  try { times = JSON.parse(cache.get('rl_' + key) || '[]').filter((t) => t > hourAgo); } catch (e) { times = []; }
  if (times.length >= max) throw err_(message, 'ratelimit');
  times.push(Date.now());
  cache.put('rl_' + key, JSON.stringify(times), 3600);
}

// ---------------------------------------------------------------------------
// Pickups
// ---------------------------------------------------------------------------
function submit_(b) {
  const u = requireUser_(b);
  const p = b.pickup || {};
  if (!p.id || typeof p.id !== 'string' || p.id.length > 64) throw err_('Missing pickup ID.');
  if (TYPES.indexOf(p.type) < 0) throw err_('Unknown trash type.');
  const weight = Math.round(Number(p.weight) * 10) / 10;
  if (!(weight > 0 && weight <= 500)) throw err_('Weight must be between 0.1 and 500 kg.');
  if (typeof p.photo !== 'string' || p.photo.indexOf('data:image/') !== 0) throw err_('A photo is required.');
  if (p.photo.length > 3e6) throw err_('Photo is too large.');
  const loggedAt = Number(p.loggedAt) > 0 ? new Date(Number(p.loggedAt)) : new Date();
  const takenAt = Number(p.takenAt) > 0 ? new Date(Number(p.takenAt)) : null;
  const hash = /^[0-9a-f]{16}$/.test(p.hash || '') ? p.hash : '';
  let eventCode = /^[A-Z0-9]{4,8}$/.test(p.eventCode || '') ? p.eventCode : '';

  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const sh = sheet_('Pickups', P_HEADERS);
    const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, P_DATA_COLS).getValues() : [];

    // same pickup sent twice (e.g. retry after a dropped connection): answer with the existing row
    for (let i = 0; i < rows.length; i++) {
      if (rows[i][P.ID - 1] === p.id) return Object.assign({ id: p.id }, appStatus_(rows[i][P.Status - 1], rows[i][P.Reason - 1]));
    }

    // hard limit, checked before anything is saved: nothing goes to Drive or the Sheet past it.
    // The phone keeps the pickup queued and retries, so honest users only wait.
    const uploads = recentUploads_(u.email);
    if (uploads.length >= CONFIG.HARD_LIMIT_PER_HOUR) {
      throw err_('You\'ve uploaded ' + CONFIG.HARD_LIMIT_PER_HOUR + ' pickups in the last hour. ' +
        'The rest are saved on your phone and will upload automatically later.', 'ratelimit');
    }

    const flags = [];
    if (weight > CONFIG.MAX_KG) flags.push('Heavy: over ' + CONFIG.MAX_KG + ' kg');

    // only members count toward an event: anyone else's pickup is saved without the event
    if (eventCode && !isMember_(eventCode, u.email)) {
      flags.push('Not a member of event ' + eventCode + ' (left out of its totals)');
      eventCode = '';
    }

    const hourAgo = Date.now() - 36e5;
    const recent = rows.filter((r) => r[P.Email - 1] === u.email && new Date(r[P.LoggedAt - 1]).getTime() > hourAgo).length;
    if (recent >= CONFIG.MAX_PER_HOUR) flags.push('Many pickups: ' + (recent + 1) + ' in 1 hour');

    if (!takenAt) flags.push('No photo date');
    else {
      const ageH = (loggedAt.getTime() - takenAt.getTime()) / 36e5;
      if (ageH > CONFIG.MAX_PHOTO_AGE_HOURS) flags.push('Old photo: taken ' + formatAge_(ageH) + ' before logging');
    }

    if (hash) {
      for (let i = rows.length - 1; i >= 0; i--) {
        const other = String(rows[i][P.PhotoHash - 1] || '');
        if (other.length === 16 && hamming_(hash, other) <= CONFIG.DUP_DISTANCE) {
          const who = rows[i][P.Email - 1] === u.email ? 'own' : 'other user';
          flags.push('Duplicate photo: matches ' + rows[i][P.ID - 1] + ' (' + who + ')');
          break;
        }
      }
    }

    // save the photo to Drive
    const tz = Session.getScriptTimeZone();
    const name = Utilities.formatDate(loggedAt, tz, 'yyyy-MM-dd HHmm') + ' ' + p.type + ' ' + weight + 'kg ' + u.email.split('@')[0] + '.jpg';
    const bytes = Utilities.base64Decode(p.photo.split(',')[1]);
    // a real JPEG starts with FF D8, ends with FF D9 and isn't tiny (bytes are signed here: FF = -1)
    const n = bytes.length;
    if (n < 2000 || bytes[0] !== -1 || bytes[1] !== -40 || bytes[n - 2] !== -1 || bytes[n - 1] !== -39) {
      flags.unshift('Photo may be broken (' + Math.round(n / 1024) + ' KB)');
    }
    const file = monthFolder_(loggedAt).createFile(Utilities.newBlob(bytes, 'image/jpeg', name));

    const row = [p.id, loggedAt, u.email, u.name, cap_(p.type), weight, '', '', takenAt || '',
      flags.join('\n'), 'Pending', '', '', '', eventCode, hash, file.getId(), smallThumb_(p.thumb)];
    sh.appendRow(row);
    recordUpload_(u.email, uploads);
    const r = sh.getLastRow();
    sh.getRange(r, P.PhotoLink).setFormula('=HYPERLINK("' + file.getUrl() + '","Open photo")');
    putThumbnail_(sh, r, p.thumb);
    return { id: p.id, status: 'pending', flags: flags };
  } finally {
    lock.releaseLock();
  }
}

function putThumbnail_(sh, r, thumb) {
  if (typeof thumb !== 'string' || thumb.indexOf('data:image/') !== 0 || thumb.length > 200000) return;
  try {
    const img = SpreadsheetApp.newCellImage().setSourceUrl(thumb).setAltTextTitle('Pickup photo').build();
    sh.getRange(r, P.Photo).setValue(img);
    sh.setRowHeight(r, 84);
  } catch (e) {
    sh.getRange(r, P.Photo).setValue('see link →');
  }
}

// small copy of the photo kept in a hidden column, so a phone can rebuild its history after sign-in
function smallThumb_(thumb) {
  return typeof thumb === 'string' && thumb.indexOf('data:image/') === 0 && thumb.length < 49000 ? thumb : '';
}

// All of this user's pickups. The Sheet is the master copy: the app uses this to show
// In review / Verified / Rejected and to rebuild its history when the phone's copy is gone.
// b.thumbsFor: pickup IDs the phone has no photo for.
function mine_(b) {
  const u = requireUser_(b);
  rateLimit_('check_' + u.email, CONFIG.CHECKS_PER_HOUR, 'Too many refreshes in the last hour. Your pickups are safe; try again later.');
  const sh = sheet_('Pickups', P_HEADERS);
  if (sh.getLastRow() < 2) return { items: [], complete: true };
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, P_DATA_COLS).getValues();
  const want = {};
  (Array.isArray(b.thumbsFor) ? b.thumbsFor.slice(0, 200) : []).forEach((id) => { want[id] = true; });
  // thumbnails only for the rows asked for: nearby rows are read together, distant ones separately
  const wantRows = [];
  rows.forEach((r, i) => { if (want[r[P.ID - 1]] && r[P.Email - 1] === u.email) wantRows.push(i); });
  const thumbs = {};
  for (let k = 0; k < wantRows.length;) {
    let end = k;
    while (end + 1 < wantRows.length && wantRows[end + 1] - wantRows[end] <= 20) end++;
    const first = wantRows[k];
    const col = sh.getRange(first + 2, P.Thumb, wantRows[end] - first + 1, 1).getValues();
    for (let j = k; j <= end; j++) thumbs[wantRows[j]] = String(col[wantRows[j] - first][0] || '');
    k = end + 1;
  }
  let fromDrive = 0;
  const items = [];
  rows.forEach((r, i) => {
    if (r[P.Email - 1] !== u.email || !r[P.ID - 1]) return;
    const logged = r[P.LoggedAt - 1];
    const item = Object.assign({
      id: String(r[P.ID - 1]),
      ts: logged instanceof Date ? logged.getTime() : (new Date(logged).getTime() || 0),
      type: String(r[P.Type - 1] || 'general').toLowerCase(),
      weight: Number(r[P.WeightKg - 1]) || 0,
      eventCode: String(r[P.Event - 1] || ''),
      flags: String(r[P.Flags - 1] || '').split(/\n/).filter(String),
    }, appStatus_(r[P.Status - 1], r[P.Reason - 1]));
    if (want[item.id]) {
      item.thumb = thumbs[i] || '';
      // pickups from before the Thumb column: send the Drive photo (the phone shrinks it), a few per call
      if (!item.thumb && r[P.PhotoFileID - 1] && fromDrive < CONFIG.DRIVE_PHOTOS_PER_CHECK) {
        try {
          const bytes = DriveApp.getFileById(r[P.PhotoFileID - 1]).getBlob().getBytes();
          item.thumb = 'data:image/jpeg;base64,' + Utilities.base64Encode(bytes);
          fromDrive++;
        } catch (e) { /* photo trashed */ }
      }
    }
    items.push(item);
  });
  return { items: items, complete: true };
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
function createEvent_(b) {
  const u = requireUser_(b);
  rateLimit_('event_' + u.email, CONFIG.EVENTS_PER_HOUR, 'You\'ve started ' + CONFIG.EVENTS_PER_HOUR + ' events in the last hour. Please try again later.');
  const sh = sheet_('Events', E_HEADERS);
  const existing = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map((r) => r[0]) : [];
  let code;
  do code = randomCode_(); while (existing.indexOf(code) >= 0);
  const name = safeText_(b.name, 60) || (u.name + "'s clean-up");
  sh.appendRow([code, name, u.email, new Date()]);
  addMember_(code, u);
  return { event: { code: code, name: name } };
}

function joinEvent_(b) {
  const u = requireUser_(b);
  rateLimit_('join_' + u.email, CONFIG.JOINS_PER_HOUR, 'Too many join attempts in the last hour. Please try again later.');
  const code = String(b.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const ev = findEvent_(code);
  if (!ev) throw err_('No event with code ' + code + '. Check the code and try again.', 'notfound');
  addMember_(code, u);
  return { event: ev };
}

function eventStats_(b) {
  const u = requireUser_(b);
  rateLimit_('check_' + u.email, CONFIG.CHECKS_PER_HOUR, 'Too many refreshes in the last hour. Please try again later.');
  const code = String(b.code || '').toUpperCase();
  const ev = findEvent_(code);
  if (!ev) throw err_('This event no longer exists.', 'notfound');
  // only members see who's in an event and how much they collected
  if (!isMember_(code, u.email)) throw err_('You\'re not in this event any more. Join it again with its code.', 'notmember');

  const msh = sheet_('Members', M_HEADERS);
  const members = {};
  if (msh.getLastRow() > 1) {
    msh.getRange(2, 1, msh.getLastRow() - 1, M_HEADERS.length).getValues().forEach((r) => {
      if (r[0] === code) members[r[1]] = { name: r[2], kg: 0, pendingKg: 0 };
    });
  }
  const psh = sheet_('Pickups', P_HEADERS);
  if (psh.getLastRow() > 1) {
    psh.getRange(2, 1, psh.getLastRow() - 1, P_DATA_COLS).getValues().forEach((r) => {
      if (r[P.Event - 1] !== code) return;
      const m = members[r[P.Email - 1]];
      if (!m) return; // not a member (or removed from Members by an admin): not counted
      if (r[P.Name - 1]) m.name = r[P.Name - 1]; // the name on their latest pickup is the most current
      const st = r[P.Status - 1];
      if (st === 'Approved') m.kg += Number(r[P.WeightKg - 1]) || 0;
      else if (st === 'Pending' || st === '') m.pendingKg += Number(r[P.WeightKg - 1]) || 0;
    });
  }
  let total = 0, pending = 0;
  const list = Object.keys(members).map((email) => {
    const m = members[email];
    total += m.kg; pending += m.pendingKg;
    return { name: displayName_(m.name, email), kg: round1_(m.kg), pendingKg: round1_(m.pendingKg), me: email === u.email };
  }).sort((a, b2) => b2.kg - a.kg);
  return { event: ev, total: round1_(total), pending: round1_(pending), members: list };
}

function addMember_(code, u) {
  const sh = sheet_('Members', M_HEADERS);
  const rows = sh.getLastRow() > 1 ? sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues() : [];
  const i = rows.findIndex((r) => r[0] === code && r[1] === u.email);
  if (i < 0) sh.appendRow([code, u.email, u.name, new Date()]);
  else if (rows[i][2] !== u.name) sh.getRange(i + 2, 3).setValue(u.name); // rejoining updates the name
}

function findEvent_(code) {
  const sh = sheet_('Events', E_HEADERS);
  if (sh.getLastRow() < 2) return null;
  const r = sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().find((x) => x[0] === code);
  return r ? { code: r[0], name: r[1] } : null;
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
function findUser_(email) {
  const sh = sheet_('Users', U_HEADERS);
  if (sh.getLastRow() < 2) return null;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, U_HEADERS.length).getValues();
  for (let i = 0; i < rows.length; i++) {
    if (rows[i][0] === email) return { row: i + 2, name: rows[i][1], blocked: rows[i][3] === true };
  }
  return null;
}

function upsertUser_(email, name) {
  const found = findUser_(email);
  if (found) return found;
  const sh = sheet_('Users', U_HEADERS);
  name = safeText_(name, 60) || displayName_('', email);
  // not appendRow: the Blocked checkboxes fill the whole column, so appendRow would land below row 1000
  const row = firstFreeRow_(sh);
  if (row > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
  sh.getRange(row, 1, 1, 4).setValues([[email, name, new Date(), false]]);
  sh.getRange(row, 4).insertCheckboxes();
  return { row: row, name: name, blocked: false };
}

// the row after the last one with an email in column A
function firstFreeRow_(sh) {
  if (sh.getLastRow() < 2) return 2;
  const col = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = col.length - 1; i >= 0; i--) if (col[i][0] !== '') return i + 3;
  return 2;
}

// moves users that were added far down the sheet (below the empty checkbox rows) back to the top
function tidyUsers_(sh) {
  if (sh.getLastRow() < 2) return;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, 4).getValues();
  const users = rows.filter((r) => r[0] !== '').map((r) => [r[0], r[1], r[2], r[3] === true]);
  sh.getRange(2, 1, rows.length, 3).clearContent();
  sh.getRange(2, 4, rows.length, 1).setValues(rows.map(() => [false]));
  if (users.length) sh.getRange(2, 1, users.length, 4).setValues(users);
}

// ---------------------------------------------------------------------------
// Admin menu and review helpers (used inside the Sheet)
// ---------------------------------------------------------------------------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('TrashTrack')
    .addItem('Set up sheets', 'setup')
    .addItem('Trash photos of rejected / broken pickups', 'trashRejectedPhotos')
    .addToUi();
}

// stamp who reviewed a pickup when its Status changes
function onEdit(e) {
  const sh = e.range.getSheet();
  if (sh.getName() !== 'Pickups' || e.range.getRow() < 2 || e.range.getColumn() !== P.Status || e.range.getNumRows() > 1) return;
  const who = (e.user && e.user.getEmail && e.user.getEmail()) || 'admin';
  sh.getRange(e.range.getRow(), P.ReviewedBy, 1, 2).setValues([[who, new Date()]]);
}

function setup() {
  const ss = SpreadsheetApp.getActive();
  const p = sheet_('Pickups', P_HEADERS);
  const u = sheet_('Users', U_HEADERS);
  sheet_('Events', E_HEADERS);
  sheet_('Members', M_HEADERS);

  // Status dropdown
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).setAllowInvalid(false).build();
  p.getRange(2, P.Status, p.getMaxRows() - 1, 1).setDataValidation(rule);

  // colours: flagged rows orange, approved green, rejected grey
  const body = p.getRange(2, 1, p.getMaxRows() - 1, P_HEADERS.length);
  const col = (n) => String.fromCharCode(64 + n);
  p.setConditionalFormatRules([
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=OR($' + col(P.Status) + '2="Rejected",$' + col(P.Status) + '2="Broken photo")')
      .setBackground('#eeeeee').setFontColor('#888888').setRanges([body]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=$' + col(P.Status) + '2="Approved"')
      .setBackground('#dcfce7').setRanges([body]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenFormulaSatisfied('=AND($' + col(P.Status) + '2="Pending",$' + col(P.Flags) + '2<>"")')
      .setBackground('#ffedd5').setRanges([body]).build(),
  ]);

  p.setColumnWidth(P.Photo, 110);
  p.setColumnWidth(P.Flags, 260);
  p.setColumnWidth(P.Reason, 200);
  p.getRange(2, P.Flags, p.getMaxRows() - 1, 1).setWrap(true);
  p.getRange(2, P.LoggedAt, p.getMaxRows() - 1, 1).setNumberFormat('d mmm yyyy, h:mm am/pm');
  p.getRange(2, P.PhotoTaken, p.getMaxRows() - 1, 1).setNumberFormat('d mmm yyyy, h:mm am/pm');
  p.hideColumns(P.PhotoHash, 3); // Photo hash, Photo file ID, Thumb
  u.getRange(2, 4, u.getMaxRows() - 1, 1).insertCheckboxes();
  tidyUsers_(u);

  photoFolder_();
  const sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1 && sheet1.getLastRow() === 0 && ss.getSheets().length > 1) ss.deleteSheet(sheet1);
  ss.setActiveSheet(p);
  SpreadsheetApp.getUi().alert('TrashTrack is set up.\n\nPhotos will be saved in the Drive folder "' + CONFIG.PHOTO_FOLDER_NAME +
    '".\nNext: Deploy → New deployment → Web app (see SETUP.md).');
}

function trashRejectedPhotos() {
  const sh = sheet_('Pickups', P_HEADERS);
  if (sh.getLastRow() < 2) return;
  const rows = sh.getRange(2, 1, sh.getLastRow() - 1, P_DATA_COLS).getValues();
  let n = 0;
  rows.forEach((r, i) => {
    const id = r[P.PhotoFileID - 1];
    if ((r[P.Status - 1] !== 'Rejected' && r[P.Status - 1] !== 'Broken photo') || !id) return;
    try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { /* already gone */ }
    sh.getRange(i + 2, P.PhotoLink).setValue('Photo trashed');
    sh.getRange(i + 2, P.PhotoFileID).setValue('');
    n++;
  });
  SpreadsheetApp.getUi().alert(n + ' photo(s) moved to Drive trash. They can be restored from Drive trash for 30 days.');
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function sheet_(name, headers) {
  const ss = SpreadsheetApp.getActive();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight('bold').setBackground('#16a34a').setFontColor('#ffffff');
    sh.setFrozenRows(1);
  } else if (sh.getLastColumn() < headers.length) {
    // a newer version added columns: add their headers on the right
    const from = sh.getLastColumn() + 1;
    const n = headers.length - from + 1;
    if (sh.getMaxColumns() < headers.length) sh.insertColumnsAfter(sh.getMaxColumns(), headers.length - sh.getMaxColumns());
    sh.getRange(1, from, 1, n).setValues([headers.slice(from - 1)])
      .setFontWeight('bold').setBackground('#16a34a').setFontColor('#ffffff');
    if (name === 'Pickups') sh.hideColumns(from, n);
  }
  return sh;
}

function photoFolder_() {
  const props = PropertiesService.getScriptProperties();
  const id = props.getProperty('folderId');
  if (id) {
    try { return DriveApp.getFolderById(id); } catch (e) { /* folder deleted: make a new one */ }
  }
  const folder = DriveApp.createFolder(CONFIG.PHOTO_FOLDER_NAME);
  props.setProperty('folderId', folder.getId());
  return folder;
}

function monthFolder_(date) {
  const root = photoFolder_();
  const name = Utilities.formatDate(date, Session.getScriptTimeZone(), 'yyyy-MM');
  const it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}

function hamming_(a, b) {
  let d = 0;
  for (let i = 0; i < 16; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x) { d += x & 1; x >>= 1; }
  }
  return d;
}

function randomCode_() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let c = '';
  for (let i = 0; i < 6; i++) c += abc[Math.floor(Math.random() * abc.length)];
  return c;
}

// a name that is safe to show other people: never a full email address
function displayName_(name, email) {
  const n = safeText_(name, 60);
  if (n && n.indexOf('@') < 0) return n;
  const local = safeText_(String(n || email || '').split('@')[0], 60);
  return local || 'Member';
}

// Text from users (names, event names) that goes into the Sheet. A cell starting with = + - or @
// would run as a formula (e.g. a fake HYPERLINK), so those characters are removed from the start,
// along with control characters such as tabs and line breaks.
function safeText_(s, max) {
  return String(s == null ? '' : s)
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .trim()
    .replace(/^[=+\-@\s]+/, '')
    .slice(0, max || 60)
    .trim();
}

// per-person upload counter kept by the server (the phone's own timestamps can't be trusted)
function recentUploads_(email) {
  const raw = CacheService.getScriptCache().get('rate_' + email);
  const hourAgo = Date.now() - 36e5;
  try { return (raw ? JSON.parse(raw) : []).filter((t) => t > hourAgo); } catch (e) { return []; }
}
function recordUpload_(email, recent) {
  recent.push(Date.now());
  CacheService.getScriptCache().put('rate_' + email, JSON.stringify(recent), 3600);
}

function isMember_(code, email) {
  const sh = sheet_('Members', M_HEADERS);
  if (sh.getLastRow() < 2) return false;
  return sh.getRange(2, 1, sh.getLastRow() - 1, 2).getValues().some((r) => r[0] === code && r[1] === email);
}

function formatAge_(h) { return h < 48 ? Math.round(h) + ' h' : Math.round(h / 24) + ' days'; }
function cap_(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function round1_(n) { return Math.round(n * 10) / 10; }
function err_(message, code) { const e = new Error(message); e.code = code || 'error'; return e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
