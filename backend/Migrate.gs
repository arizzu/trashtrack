/**
 * TEMPORARY: copies the TrashTrack Sheet and Drive photos to Supabase.
 * Steps are in supabase/MIGRATE.md. It only READS the Sheet and Drive, and it can be run again safely.
 *
 * Add this as a second file (Migrate.gs) in the Sheet's Apps Script project, next to Code.gs.
 *   1. importToken     shows the token to save in Supabase
 *   2. copyToSupabase  copies everything (run again if it says there is more to do), then compares both sides
 *   3. finishCopy      forgets the token
 */
const IMPORT_URL = 'https://abuafvsywphuguthomff.supabase.co/functions/v1/import-sheet';
const IMPORT_KEY = 'sb_publishable_mnIZIsJan5Qp7nBXFJRy6w_4Fiw-RAo'; // public key, safe to share
const IMPORT_MINUTES = 4.5; // Google stops a script after 6 minutes

function importToken() {
  // kept in your own user storage, which other editors of the Sheet can't read
  const props = PropertiesService.getUserProperties();
  let t = props.getProperty('importToken');
  if (!t) {
    t = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '');
    props.setProperty('importToken', t);
  }
  console.log('In Supabase, add an Edge Function secret named IMPORT_TOKEN with this value:\n' + t);
}

function finishCopy() {
  PropertiesService.getUserProperties().deleteProperty('importToken');
  console.log('Token forgotten. Now delete the import-sheet function and the IMPORT_TOKEN secret in Supabase, and this file.');
}

function copyToSupabase() {
  const stopAt = Date.now() + IMPORT_MINUTES * 60000;
  const problems = [];
  const send = (body) => {
    const out = importCall_(body);
    (out.errors || []).forEach((e) => problems.push(e));
    return out;
  };

  const users = importRows_('Users'), events = importRows_('Events'), members = importRows_('Members');
  const pickups = importRows_('Pickups').map(importPickup_).filter((p) => {
    if (p.id && p.email && p.loggedAt) return true;
    problems.push('Pickups row ' + p.row + ': no ID, email or date, so it was skipped');
    return false;
  });

  // 1. People: everyone mentioned anywhere. The latest name wins, as on the old leaderboards.
  const people = {};
  const person = (email, name, more) => {
    const key = importText_(email).toLowerCase();
    if (!key) return;
    const p = people[key] = people[key] || { email: key, name: '' };
    if (importText_(name)) p.name = importText_(name);
    Object.assign(p, more || {});
  };
  users.forEach((u) => person(u.Email, u.Name, { blocked: u.Blocked === true, firstSeen: importDate_(u['First seen']) }));
  events.forEach((e) => person(e['Created by'], ''));
  members.forEach((m) => person(m.Email, m.Name));
  pickups.forEach((p) => person(p.email, p.name));
  const all = Object.keys(people).map((k) => people[k]);
  let created = 0;
  for (let i = 0; i < all.length; i += 25) created += send({ action: 'people', people: all.slice(i, i + 25) }).created || 0;
  console.log(all.length + ' people (' + created + ' new in Supabase)');

  // 2. Events and who joined them
  send({
    action: 'events',
    events: events.filter((e) => e.Code).map((e) => ({ code: importText_(e.Code), name: importText_(e.Name) || 'Clean-up',
      createdBy: importText_(e['Created by']) || null, createdAt: importDate_(e['Created at']) })),
    members: members.filter((m) => m.Email).map((m) => ({ code: importText_(m['Event code']), email: importText_(m.Email), joinedAt: importDate_(m['Joined at']) })),
  });
  console.log(events.length + ' events, ' + members.length + ' memberships');

  // 3. Pickups with photos, a few at a time, skipping the ones that are already complete
  const there = importStatus_();
  const todo = pickups.filter((p) => {
    const t = there[p.id];
    return !t || (p.fileId && !t.photo) || (t.status === 'pending' && p.status !== 'pending');
  });
  let sent = 0, batch = [], size = 0;
  const flush = () => { if (batch.length) send({ action: 'pickups', pickups: batch }); sent += batch.length; batch = []; size = 0; };
  for (let i = 0; i < todo.length && Date.now() < stopAt; i++) {
    const p = Object.assign({}, todo[i]);
    if (p.fileId && !(there[p.id] && there[p.id].photo)) {
      try {
        p.photo = Utilities.base64Encode(DriveApp.getFileById(p.fileId).getBlob().getBytes());
      } catch (e) {
        problems.push('Pickup ' + p.id + ' (row ' + p.row + '): photo could not be read from Drive, copied without it');
      }
    }
    if (!p.photo) p.thumb = '';
    batch.push(p);
    size += (p.photo || '').length + (p.thumb || '').length;
    if (batch.length >= 8 || size > 2e6) flush();
  }
  flush();
  console.log(sent + ' of ' + todo.length + ' waiting pickups sent');

  if (problems.length) console.warn(problems.length + ' problem(s):\n' + problems.slice(0, 50).join('\n'));
  if (sent < todo.length) {
    console.warn('NOT FINISHED: run copyToSupabase again to continue.');
    return;
  }
  importCompare_(pickups);
}

// compares every pickup in the Sheet with what Supabase now has
function importCompare_(pickups) {
  const there = importStatus_();
  const diff = [];
  let photos = 0;
  const inSheet = {};
  pickups.forEach((p) => {
    inSheet[p.id] = true;
    const t = there[p.id];
    if (!t) { diff.push(p.id + ' (row ' + p.row + '): missing'); return; }
    if (t.photo) photos++;
    if (t.email.toLowerCase() !== p.email.toLowerCase()) diff.push(p.id + ' (row ' + p.row + '): different owner');
    if (Math.abs(t.weight - p.weight) > 0.051) diff.push(p.id + ' (row ' + p.row + '): weight ' + p.weight + ' here, ' + t.weight + ' in Supabase');
    if (t.status !== p.status) diff.push(p.id + ' (row ' + p.row + '): ' + p.status + ' here, ' + t.status + ' in Supabase');
    if (p.fileId && !t.photo) diff.push(p.id + ' (row ' + p.row + '): photo missing');
  });
  const kg = (rows) => Math.round(rows.filter((r) => r.status === 'approved').reduce((a, r) => a + r.weight, 0) * 10) / 10;
  const copied = pickups.map((p) => there[p.id]).filter(Boolean);
  console.log('Sheet:    ' + pickups.length + ' pickups, ' + kg(pickups) + ' kg approved\n' +
    'Supabase: ' + copied.length + ' of them, ' + kg(copied) + ' kg approved, ' + photos + ' with photos');
  const extra = Object.keys(there).filter((id) => !inSheet[id]);
  if (extra.length) {
    console.log(extra.length + ' pickup(s) are only in Supabase, such as your tests:\n' +
      extra.slice(0, 50).map((id) => id + '  ' + there[id].email + '  ' + there[id].weight + ' kg').join('\n'));
  }
  if (diff.length) console.warn('DIFFERENCES (' + diff.length + '):\n' + diff.slice(0, 50).join('\n'));
  else console.log('DONE: everything in the Sheet is in Supabase.');
}

function importCall_(body) {
  const token = PropertiesService.getUserProperties().getProperty('importToken');
  if (!token) throw new Error('Run importToken first and save the token in Supabase.');
  const res = UrlFetchApp.fetch(IMPORT_URL, {
    method: 'post', contentType: 'application/json', payload: JSON.stringify(body), muteHttpExceptions: true,
    headers: { apikey: IMPORT_KEY, 'x-import-token': token },
  });
  let out = null;
  try { out = JSON.parse(res.getContentText()); } catch (e) { /* reported below */ }
  if (!out || !out.ok) throw new Error('Supabase said (' + res.getResponseCode() + '): ' + ((out && (out.error || out.message)) || 'no answer'));
  return out;
}

function importStatus_() {
  const map = {};
  importCall_({ action: 'status' }).pickups.forEach((p) => { map[p.id] = p; });
  return map;
}

// a tab as a list of { header: value }
function importRows_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh || sh.getLastRow() < 2) return [];
  const v = sh.getDataRange().getValues();
  return v.slice(1).map((r, i) => {
    const o = { row: i + 2 };
    v[0].forEach((h, c) => { o[h] = r[c]; });
    return o;
  }).filter((o) => Object.keys(o).some((k) => k !== 'row' && o[k] !== '' && o[k] !== false));
}

function importPickup_(r) {
  const s = importText_(r.Status) || 'Pending';
  const hash = importText_(r['Photo hash']);
  return {
    row: r.row, id: importText_(r.ID), email: importText_(r.Email), name: importText_(r.Name),
    type: importText_(r.Type).toLowerCase(), weight: Number(r['Weight (kg)']),
    loggedAt: importDate_(r['Logged at']), takenAt: importDate_(r['Photo taken']),
    hash: /^[0-9a-f]{16}$/.test(hash) ? hash : '',
    flags: importText_(r.Flags).split('\n').filter(String),
    status: s === 'Broken photo' ? 'broken' : s.toLowerCase(), reason: importText_(r.Reason).slice(0, 500),
    reviewedBy: importText_(r['Reviewed by']), reviewedAt: importDate_(r['Reviewed at']),
    event: importText_(r.Event), fileId: importText_(r['Photo file ID']), thumb: importText_(r.Thumb),
  };
}

function importText_(v) { return String(v == null ? '' : v).trim(); }
function importDate_(v) {
  if (v === '' || v == null) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
