// Walk-in routes: least-cost paths over a walking-cost grid (trails < pasture < brush < timber < creek),
// from the best gate to a stand, with an extra cost wherever the walker's scent would drift onto the stand.
import { downwindBearing, bearing, angleDiff, CALM_MPH } from './wind.js';

// code: 0 blocked (off property), 1 trail, 2 open, 3 brushy edge, 4 timber, 5 creek channel, 6 water
const COST = [Infinity, 0.6, 1, 1.8, 3.5, 12, Infinity];
const R = 6378137, MERC = 20037508.342789244;
export const SCENT_REACH_M = 600;   // how far downwind your scent is assumed to carry toward a stand
export const SCENT_HALF_ANGLE = 40; // degrees either side of straight downwind

export function loadGrid(g) {
  if (!g) return null;
  const bin = atob(g.data), data = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) data[i] = bin.charCodeAt(i);
  const [x0, , x1, y1] = g.bbox3857, cell = (x1 - x0) / g.w;
  const latMid = cellToLL({ x0, y1, cell }, g.w / 2, g.h / 2)[0];
  return { w: g.w, h: g.h, data, x0, y1, cell, groundM: cell * Math.cos((latMid * Math.PI) / 180) };
}

export function llToCell(G, lat, lon) {
  const x = (lon * MERC) / 180, y = Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) * R;
  return [Math.floor((x - G.x0) / G.cell), Math.floor((G.y1 - y) / G.cell)];
}
export function cellToLL(G, c, r) {
  const x = G.x0 + (c + 0.5) * G.cell, y = G.y1 - (r + 0.5) * G.cell;
  return [(2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI), (x / MERC) * 180];
}

const passable = (G, i) => COST[G.data[i]] < Infinity;

/** Nearest passable cell to (c, r), searching outward. */
function snap(G, c, r) {
  for (let rad = 0; rad < 40; rad++) {
    let best = null, bd = Infinity;
    for (let dr = -rad; dr <= rad; dr++) for (let dc = -rad; dc <= rad; dc++) {
      if (Math.max(Math.abs(dr), Math.abs(dc)) !== rad) continue;
      const cc = c + dc, rr = r + dr;
      if (cc < 0 || rr < 0 || cc >= G.w || rr >= G.h) continue;
      const i = rr * G.w + cc, d = dc * dc + dr * dr;
      if (passable(G, i) && d < bd) { bd = d; best = i; }
    }
    if (best != null) return best;
  }
  return null;
}

/** Per-cell scent exposure 0..1: how much your scent from here would drift onto the stand. */
function exposureFn(G, stand, windFrom, windMph) {
  if (windFrom == null || (windMph != null && windMph < CALM_MPH)) return () => 0;
  const down = downwindBearing(windFrom);
  return (i) => {
    const c = i % G.w, r = (i - c) / G.w, [lat, lon] = cellToLL(G, c, r);
    const dy = (lat - stand.lat) * 111320, dx = (lon - stand.lon) * 111320 * Math.cos((lat * Math.PI) / 180);
    const d = Math.hypot(dx, dy);
    if (d < 40 || d > SCENT_REACH_M) return 0;
    const toStand = bearing(lat, lon, stand.lat, stand.lon);
    const off = angleDiff(toStand, down);
    if (off > SCENT_HALF_ANGLE) return 0;
    return (1 - d / SCENT_REACH_M) * (1 - off / SCENT_HALF_ANGLE / 2);
  };
}

// Small binary heap keyed by cost.
class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) {
    const k = this.k, v = this.v; let i = k.length; k.push(key); v.push(val);
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, topV = v[0], topK = k[0], lk = k.pop(), lv = v.pop();
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return [topK, topV];
  }
  get size() { return this.k.length; }
}

const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

/** Dijkstra from one source over the whole grid. weight k multiplies the scent penalty. */
function dijkstra(G, src, expo, k) {
  const n = G.w * G.h, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1);
  const pen = new Float32Array(n).fill(-1);
  const cellCost = (i) => { if (pen[i] < 0) pen[i] = k ? expo(i) : 0; return COST[G.data[i]] * (1 + k * pen[i]); };
  const h = new Heap(); dist[src] = 0; h.push(0, src);
  while (h.size) {
    const [d, i] = h.pop(); if (d > dist[i]) continue;
    const c = i % G.w, r = (i - c) / G.w, ci = cellCost(i);
    for (const [dc, dr, len] of NB) {
      const cc = c + dc, rr = r + dr; if (cc < 0 || rr < 0 || cc >= G.w || rr >= G.h) continue;
      const j = rr * G.w + cc; if (!passable(G, j)) continue;
      const nd = d + len * G.groundM * (ci + cellCost(j)) / 2;
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; h.push(nd, j); }
    }
  }
  return { dist, prev };
}

function simplify(pts, tol) { // Douglas-Peucker on [x, y]
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let idx = -1, md = 0;
    const [ax, ay] = pts[a], [bx, by] = pts[b], L = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L; if (d > md) { md = d; idx = i; } }
    if (md > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

function trace(G, prev, from, expo) {
  const cells = []; for (let i = from; i !== -1; i = prev[i]) cells.push(i);
  let lengthM = 0, exposedM = 0, trailM = 0, timberM = 0;
  for (let n = 1; n < cells.length; n++) {
    const a = cells[n - 1], b = cells[n];
    const step = (a % G.w !== b % G.w && Math.floor(a / G.w) !== Math.floor(b / G.w) ? Math.SQRT2 : 1) * G.groundM;
    lengthM += step;
    if (expo(b) > 0.05) exposedM += step;
    if (G.data[b] === 1) trailM += step;
    if (G.data[b] >= 4) timberM += step;
  }
  const xy = simplify(cells.map((i) => [i % G.w, Math.floor(i / G.w)]), 0.9);
  return { coords: xy.map(([c, r]) => cellToLL(G, c, r)), lengthM, exposedM, trailM, timberM };
}

/**
 * Best walk-in routes to a stand for a wind.
 * Returns { shortest, windSmart } (each: gate, coords [[lat,lon]], lengthM, exposedM, ...), or null without a grid.
 * windSmart is null when the shortest route is already clean.
 */
export function walkIn(G, stand, gates, windFrom, windMph) {
  if (!G || !gates?.length) return null;
  const [sc, sr] = llToCell(G, stand.lat, stand.lon), src = snap(G, sc, sr);
  if (src == null) return null;
  const expo = exposureFn(G, stand, windFrom, windMph);
  const gateCells = gates.map((g) => { const [c, r] = llToCell(G, g.lat, g.lon); return { gate: g, i: snap(G, c, r) }; }).filter((g) => g.i != null);
  const best = (k) => {
    const { dist, prev } = dijkstra(G, src, expo, k);
    const g = gateCells.filter((x) => dist[x.i] < Infinity).sort((a, b) => dist[a.i] - dist[b.i])[0];
    return g ? { gate: g.gate, cost: dist[g.i], ...trace(G, prev, g.i, expo) } : null;
  };
  const shortest = best(0);
  if (!shortest) return null;
  let windSmart = null;
  if (shortest.exposedM > 25) {
    const ws = best(8);
    if (ws && ws.exposedM < shortest.exposedM - 25) windSmart = ws;
  }
  return { shortest, windSmart };
}

export const fmtDist = (m) => (m >= 800 ? `${(m / 1609.34).toFixed(1)} mi` : `${Math.round(m * 1.09361 / 10) * 10} yd`);
