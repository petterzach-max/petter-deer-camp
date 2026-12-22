// Christmas-morning opening, played once per phone: old camp photos with slow pans, a title card,
// then a fly-in from above the county down to the property. Tap Skip to jump straight to the map.
import { esc } from '../ui.js';

const PHOTO_MS = 3400;   // each photo on screen
const TITLE_MS = 4200;   // title card hold

export async function playIntro(ctx, mapView) {
  const ov = document.getElementById('overlay');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const ac = new AbortController();
  const sig = ac.signal;
  const sleep = (ms) => new Promise((res) => {
    if (sig.aborted) return res();
    const t = setTimeout(res, ms);
    sig.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true });
  });
  const cfg = window.CAMP_CONFIG;
  const stands = ctx.camp.stands.filter((s) => s.kind === 'stand').length;
  const acres = boundaryAcres(ctx.camp.boundary);

  ov.className = 'overlay film'; ov.hidden = false;
  ov.innerHTML = `
    <div class="film-photos"></div>
    <div class="film-vig"></div>
    <div class="film-grain"></div>
    <div class="film-kicker">Colorado County, Texas</div>
    <div class="film-title">
      <div class="t-script">Petter</div>
      <div class="t-caps">Deer Camp</div>
      <div class="t-rule"></div>
      <div class="t-sub">Merry Christmas, ${esc(cfg.hunterGreeting)}</div>
    </div>
    <div class="film-lower">
      <div class="l1">${esc(cfg.campName)}</div>
      <div class="l2">${acres ? `${acres} acres · ` : ''}${stands} stands</div>
    </div>
    <div class="film-bar top"></div><div class="film-bar bot"></div>
    <button class="film-skip" type="button">Skip</button>`;
  const $ = (s) => ov.querySelector(s);
  $('.film-skip').addEventListener('click', () => ac.abort(), { once: true });

  // Behind the black screen: park the map on the property so the sharp imagery loads,
  // and warm the tiles along the flight path so the fly-in never shows blank squares.
  mapView.introPrepare();
  const warm = mapView.introPreload();
  const photosP = loadPhotos(ctx, 4, 4500);

  if (!reduce) {
    await sleep(500);
    $('.film-kicker').classList.add('on');
    await sleep(2200);
    $('.film-kicker').classList.remove('on');
    await sleep(900);
  }
  const photos = sig.aborted ? [] : await Promise.race([photosP, sleep(4500).then(() => [])]);

  // Photos, then the title over the last one.
  const box = $('.film-photos');
  let last = null;
  for (let i = 0; i < photos.length && !sig.aborted && !reduce; i++) {
    const f = document.createElement('div');
    const img = photos[i];
    // Wide trail-cam shots would lose the deer to a phone-shaped crop: show them whole over a soft blurred copy.
    const wide = img.naturalWidth > img.naturalHeight * 1.15 && innerHeight > innerWidth;
    f.className = `film-frame kb${i % 4}${wide ? ' wide' : ''}`;
    if (wide) { const bg = img.cloneNode(); bg.className = 'bg'; f.appendChild(bg); }
    f.appendChild(img);
    box.appendChild(f);
    f.getBoundingClientRect(); // commit the hidden state so the fade runs
    f.classList.add('on');
    if (last) { const old = last; setTimeout(() => old.remove(), 2000); }
    last = f;
    await sleep(i < photos.length - 1 ? PHOTO_MS : 1800); // the last one plays a moment before the title
  }
  if (!sig.aborted) {
    if (last) last.classList.add('dim');
    await sleep(reduce ? 0 : 500);
    $('.film-title').classList.add('on');
    await sleep(reduce ? 2500 : TITLE_MS);
    $('.film-title').classList.add('out');
    if (last) last.classList.remove('on');
    await sleep(reduce ? 300 : 1100);
  }
  await Promise.race([warm, sleep(3000)]);

  if (!sig.aborted && !reduce) {
    // Lift the black curtain onto the map high above the county, then glide down to the land.
    box.innerHTML = '';
    const fly = mapView.introFly({ duration: 7, signal: sig });
    ov.classList.add('clear');
    await fly;
  }
  if (sig.aborted || reduce) mapView.introSkip();

  // Arrival: the app's own bars slide back in, the property line draws itself, then the stands.
  ov.classList.add('open');
  $('.film-skip').hidden = true;
  const reveal = mapView.introReveal({ fast: sig.aborted || reduce });
  if (!sig.aborted && !reduce) {
    await sleep(1200);
    $('.film-lower').classList.add('on');
  }
  await reveal;
  await sleep(1600);
  $('.film-lower').classList.remove('on');
  $('.film-skip').hidden = true;
  await sleep(sig.aborted ? 0 : 700);
  ov.className = 'overlay transparent'; ov.innerHTML = '';
}

/** Up to n old camp photos (daylight first), each already decoded so it never pops in half-drawn. */
async function loadPhotos(ctx, n, timeoutMs) {
  try {
    let list = (ctx.camp.settings?.demoPhotos || []).map((p) => ({ path: p.path, caption: p.caption }));
    if (!list.length) {
      const rows = await ctx.data.listPhotos(60).catch(() => []);
      list = rows.filter((p) => p.species_source === 'demo').map((p) => ({ path: p.storage_path, caption: p.raw?.caption || '' }));
    }
    if (!list.length && ctx.data.mode() === 'local') {
      list = await fetch('../private/demo-photos/index.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
    }
    const night = (p) => /dark|night/i.test(p.caption || p.path || '');
    list = [...list.filter((p) => !night(p)), ...list.filter(night)].slice(0, n);
    const loaded = await Promise.all(list.map(async (p) => {
      try {
        const url = await ctx.data.photoUrl(p.path);
        const img = new Image();
        img.alt = '';
        await new Promise((res, rej) => {
          img.onload = res; img.onerror = rej; setTimeout(rej, timeoutMs);
          img.src = url;
        });
        // Decode ahead so it never paints half-drawn; some browsers hold this off, so don't wait long.
        await Promise.race([img.decode().catch(() => {}), new Promise((r) => setTimeout(r, 800))]);
        return img;
      } catch { return null; }
    }));
    return loaded.filter(Boolean);
  } catch { return []; }
}

/** Rough acreage of the county parcel outline (good enough for a title card). */
function boundaryAcres(gj) {
  if (!gj) return 0;
  const polys = [];
  const walk = (g) => {
    if (!g) return;
    if (g.type === 'FeatureCollection') g.features.forEach((f) => walk(f.geometry));
    else if (g.type === 'Feature') walk(g.geometry);
    else if (g.type === 'Polygon') polys.push(g.coordinates);
    else if (g.type === 'MultiPolygon') g.coordinates.forEach((p) => polys.push(p));
  };
  walk(gj);
  let m2 = 0;
  for (const rings of polys) {
    rings.forEach((ring, k) => {
      const lat0 = ring[0][1] * Math.PI / 180;
      const kx = 111320 * Math.cos(lat0), ky = 110540;
      let a = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        a += (ring[j][0] * kx) * (ring[i][1] * ky) - (ring[i][0] * kx) * (ring[j][1] * ky);
      }
      m2 += (k === 0 ? 1 : -1) * Math.abs(a / 2);
    });
  }
  const acres = m2 / 4046.86;
  return acres > 5 ? Math.round(acres / 10) * 10 : 0;
}
