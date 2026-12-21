// Data layer. Two backends behind one interface:
//  - 'supabase': the real thing (shared camp account, RLS-protected tables)
//  - 'local':    development only, reads ../private/camp.geojson and keeps edits in localStorage
// Everything the app loads is cached locally so the app still opens with no signal at camp.

const cfg = window.CAMP_CONFIG;
const LS = {
  camp: 'camp.cache.v1', edits: 'camp.local.edits.v1', settings: 'camp.local.settings.v1',
  sits: 'camp.local.sits.v1', queue: 'camp.outbox.v1', checkins: 'camp.local.checkins.v1',
};
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let sb = null;
// ?local=1 on localhost runs against the private dev files instead of Supabase (development only).
const devLocal = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('local');
export const mode = () => (!devLocal && cfg.supabaseUrl && cfg.supabaseAnonKey ? 'supabase' : 'local');

export async function init() {
  if (mode() === 'supabase') {
    sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'camp.auth' },
    });
  }
}

export async function isSignedIn() {
  if (mode() === 'local') return true;
  const { data } = await sb.auth.getSession();
  return !!data.session;
}

export async function signIn(passcode) {
  const { error } = await sb.auth.signInWithPassword({ email: cfg.campEmail, password: passcode });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'That passcode didn’t work.' : error.message);
}

// ---------- camp (stands, gates, boundary, settings) ----------

function fromGeojson(fc) {
  const stands = [], gates = [];
  let boundary = null, boundaryHand = null, trails = null, creeks = null;
  for (const f of fc.features) {
    const p = f.properties, g = f.geometry;
    if (p.kind === 'stand' || p.kind === 'camp' || p.kind === 'poi') {
      stands.push({ id: p.number, number: p.number, name: p.name, kind: p.kind, lat: g.coordinates[1], lon: g.coordinates[0], good: p.good || [], bad: p.bad || [] });
    } else if (p.kind === 'gate') {
      gates.push({ id: gates.length + 1, name: p.name, lat: g.coordinates[1], lon: g.coordinates[0] });
    } else if (p.kind === 'boundary_parcel') boundary = f;
    else if (p.kind === 'boundary_hand') boundaryHand = f;
    else if (p.kind === 'trails') trails = f;
    else if (p.kind === 'creeks') creeks = f;
  }
  return { stands: stands.sort((a, b) => a.number - b.number), gates, boundary, boundaryHand, trails, creeks };
}

export async function loadCamp() {
  try {
    let camp;
    if (mode() === 'local') {
      const r = await fetch(cfg.devDataUrl, { cache: 'no-store' });
      if (!r.ok) throw new Error(`dev data ${r.status}`);
      camp = fromGeojson(await r.json());
      const edits = read(LS.edits, {});
      camp.stands = camp.stands.map((s) => ({ ...s, ...(edits[s.id] || {}) }));
      camp.settings = read(LS.settings, {});
      try { const g = await fetch(cfg.devGridUrl, { cache: 'no-store' }); camp.costGrid = g.ok ? await g.json() : null; } catch { camp.costGrid = null; }
    } else {
      const [st, gt, pr] = await Promise.all([
        sb.from('stands').select('*').order('number'),
        sb.from('gates').select('*').order('name'),
        sb.from('property').select('*').eq('id', 1).single(),
      ]);
      for (const r of [st, gt, pr]) if (r.error) throw r.error;
      camp = {
        stands: st.data.map((s) => ({ id: s.id, number: s.number, name: s.name, kind: s.kind, lat: s.lat, lon: s.lon,
          good: s.good_wind_sectors || [], bad: s.bad_wind_sectors || [], notes: s.notes, active: s.active })),
        gates: gt.data, boundary: pr.data.boundary_geojson, boundaryHand: pr.data.boundary_hand_geojson,
        trails: pr.data.trails_geojson, creeks: pr.data.creeks_geojson, costGrid: pr.data.cost_grid || null, settings: pr.data.settings || {},
      };
    }
    write(LS.camp, camp);
    return camp;
  } catch (e) {
    const cached = read(LS.camp, null);
    if (cached) return { ...cached, offline: true };
    throw e;
  }
}

export async function saveStand(stand) {
  const patch = { lat: stand.lat, lon: stand.lon, good: stand.good, bad: stand.bad, notes: stand.notes ?? null };
  const cache = read(LS.camp, null);
  if (cache) { cache.stands = cache.stands.map((s) => (s.id === stand.id ? { ...s, ...patch } : s)); write(LS.camp, cache); }
  if (mode() === 'local') {
    const edits = read(LS.edits, {}); edits[stand.id] = { ...(edits[stand.id] || {}), ...patch }; write(LS.edits, edits);
    return;
  }
  await queueOrRun({ op: 'stand', id: stand.id, row: { lat: stand.lat, lon: stand.lon, good_wind_sectors: stand.good, bad_wind_sectors: stand.bad, notes: stand.notes ?? null } });
}

export async function saveSettings(patch) {
  const cache = read(LS.camp, null);
  const merged = { ...(cache?.settings || {}), ...patch };
  if (cache) { cache.settings = merged; write(LS.camp, cache); }
  if (mode() === 'local') { write(LS.settings, { ...read(LS.settings, {}), ...patch }); return merged; }
  await queueOrRun({ op: 'settings', row: merged });
  return merged;
}

// ---------- sits ----------

export async function addSit(sit) {
  const row = { ...sit, client_id: sit.client_id || crypto.randomUUID() };
  const local = read(LS.sits, []); local.unshift(row); write(LS.sits, local.slice(0, 500)); // always keep a local copy
  if (mode() === 'supabase') await queueOrRun({ op: 'sit', row });
  return row;
}

export async function listSits(limit = 200) {
  if (mode() === 'local') return read(LS.sits, []).slice(0, limit);
  try {
    const { data, error } = await sb.from('sits').select('*').order('started_at', { ascending: false }).limit(limit);
    if (error) throw error;
    const pending = read(LS.queue, []).filter((q) => q.op === 'sit').map((q) => ({ ...q.row, pending: true }));
    return [...pending, ...data];
  } catch {
    return read(LS.sits, []).slice(0, limit);
  }
}

// ---------- check-ins: who's sitting where ----------

const CHECKIN_MAX_H = 14; // a check-in older than this is treated as forgotten

export async function listCheckins() {
  const since = Date.now() - CHECKIN_MAX_H * 3600e3;
  const fresh = (c) => !c.ended_at && Date.parse(c.started_at) > since;
  if (mode() === 'local') return read(LS.checkins, []).filter(fresh);
  try {
    const { data, error } = await sb.from('checkins').select('*').is('ended_at', null)
      .gt('started_at', new Date(since).toISOString()).order('started_at');
    if (error) throw error;
    write(LS.checkins, data);
    return data;
  } catch { return read(LS.checkins, []).filter(fresh); }
}

export async function checkIn(hunter, standId) {
  const row = { client_id: crypto.randomUUID(), hunter, stand_id: standId, started_at: new Date().toISOString() };
  const all = read(LS.checkins, []).filter((c) => !(c.hunter === hunter && !c.ended_at)); // one stand per hunter
  all.push(row); write(LS.checkins, all);
  if (mode() === 'supabase') {
    await queueOrRun({ op: 'checkout-hunter', hunter, at: row.started_at });
    await queueOrRun({ op: 'checkin', row });
  }
  return row;
}

export async function checkOut(clientId) {
  const at = new Date().toISOString();
  write(LS.checkins, read(LS.checkins, []).map((c) => (c.client_id === clientId ? { ...c, ended_at: at } : c)));
  if (mode() === 'supabase') await queueOrRun({ op: 'checkout', client_id: clientId, at });
}

// ---------- shared lists: camp board, deer sign, blood trails ----------
// Each row has a client_id made on the phone, so saves work offline and sync later without duplicates.

const TABLES = { board: 'board_items', sign: 'sign_marks', tracks: 'tracks', cameras: 'cameras', placements: 'camera_placements' };
const lsKey = (kind) => `camp.local.${kind}.v1`;

export async function listItems(kind, limit = 300) {
  const local = read(lsKey(kind), []);
  if (mode() === 'local') return local;
  try {
    const { data, error } = await sb.from(TABLES[kind]).select('*').order('created_at', { ascending: false }).limit(limit);
    if (error) throw error;
    // keep rows that only exist on this phone (not synced yet) on top
    const pendingIds = new Set(read(LS.queue, []).filter((q) => q.table === TABLES[kind] && q.op === 'upsert').map((q) => q.row.client_id));
    const pending = local.filter((r) => pendingIds.has(r.client_id));
    const merged = [...pending, ...data.filter((r) => !pendingIds.has(r.client_id))];
    write(lsKey(kind), merged);
    return merged;
  } catch { return local; }
}

export async function saveItem(kind, row) {
  const full = { created_at: new Date().toISOString(), ...row, client_id: row.client_id || crypto.randomUUID() };
  const local = read(lsKey(kind), []).filter((r) => r.client_id !== full.client_id);
  write(lsKey(kind), [full, ...local]);
  if (mode() === 'supabase') {
    const { id, ...clean } = full; // let the database own the numeric id
    await queueOrRun({ op: 'upsert', table: TABLES[kind], row: clean });
  }
  return full;
}

export async function deleteItem(kind, clientId) {
  write(lsKey(kind), read(lsKey(kind), []).filter((r) => r.client_id !== clientId));
  if (mode() === 'supabase') await queueOrRun({ op: 'delete', table: TABLES[kind], client_id: clientId });
}

// ---------- private map tiles (leaf-off imagery rendered into storage) ----------
// Fetched with the signed-in session (no public URL), so the app can cache them for offline use.

export async function privateTileManifest() {
  const cached = read('camp.leafoff.manifest.v1', null);
  try {
    const r = mode() === 'local' ? await fetch('../private/leafoff/manifest.json', { cache: 'no-store' }) : await authedStorageFetch('tiles/leafoff/manifest.json');
    if (!r?.ok) return cached;
    const m = await r.json(); write('camp.leafoff.manifest.v1', m); return m;
  } catch { return cached; }
}

async function authedStorageFetch(path) {
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token; if (!token) return null;
  return fetch(`${cfg.supabaseUrl}/storage/v1/object/authenticated/${BUCKET}/${path}`, { headers: { Authorization: `Bearer ${token}`, apikey: cfg.supabaseAnonKey } });
}

/** Object URL for one private tile ('z/x/y.webp'), or null if it isn't there. */
export async function privateTile(path) {
  const r = mode() === 'local' ? await fetch(`../private/leafoff/tiles/${path}`) : await authedStorageFetch(`tiles/leafoff/${path}`);
  if (!r?.ok) return null;
  return URL.createObjectURL(await r.blob());
}

// ---------- photos (private storage bucket) ----------

const BUCKET = 'camp-private';

/** Upload a JPEG blob; returns its storage path. Local mode keeps a small data URL instead. */
export async function uploadPhoto(blob, path) {
  if (mode() === 'local') {
    return await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
  }
  const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: true });
  if (error) throw error;
  return path;
}

/** Short-lived URL for a private photo path (or the data URL itself in local mode). */
export async function photoUrl(path) {
  if (!path) return null;
  if (path.startsWith('data:') || path.startsWith('http') || path.startsWith('/') || path.startsWith('.')) return path;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error) throw error;
  return data.signedUrl;
}

/** Demo / camera photos listed in the photos table (camera tab). */
export async function listPhotos(limit = 60) {
  if (mode() === 'local') return [];
  const { data, error } = await sb.from('photos').select('*').order('captured_at', { ascending: false }).limit(limit);
  if (error) throw error;
  return data;
}

// ---------- offline outbox (weak signal at camp) ----------

async function run(item) {
  let r;
  if (item.op === 'sit') r = await sb.from('sits').upsert(item.row, { onConflict: 'client_id', ignoreDuplicates: true });
  else if (item.op === 'stand') r = await sb.from('stands').update(item.row).eq('id', item.id);
  else if (item.op === 'settings') r = await sb.from('property').update({ settings: item.row }).eq('id', 1);
  else if (item.op === 'upsert') r = await sb.from(item.table).upsert(item.row, { onConflict: 'client_id' });
  else if (item.op === 'delete') r = await sb.from(item.table).delete().eq('client_id', item.client_id);
  else if (item.op === 'checkin') r = await sb.from('checkins').upsert(item.row, { onConflict: 'client_id', ignoreDuplicates: true });
  else if (item.op === 'checkout') r = await sb.from('checkins').update({ ended_at: item.at }).eq('client_id', item.client_id);
  else if (item.op === 'checkout-hunter') r = await sb.from('checkins').update({ ended_at: item.at }).eq('hunter', item.hunter).is('ended_at', null);
  if (r?.error) throw r.error;
}

async function queueOrRun(item) {
  try { await run(item); } catch (e) {
    console.warn('queued for later', e);
    const q = read(LS.queue, []); q.push(item); write(LS.queue, q);
  }
}

export async function flushOutbox() {
  if (mode() !== 'supabase') return 0;
  const q = read(LS.queue, []); const left = [];
  for (const item of q) { try { await run(item); } catch { left.push(item); } }
  write(LS.queue, left);
  return q.length - left.length;
}

export const pendingCount = () => read(LS.queue, []).length;
