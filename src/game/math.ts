import * as THREE from "three";

export const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const UP = new THREE.Vector3(0, 1, 0);
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const sat = (v: number) => clamp(v, 0, 1);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smooth = (t: number) => { t = sat(t); return t * t * (3 - 2 * t); };
export const easeInCubic = (t: number) => { t = sat(t); return t * t * t; };
export const easeOutCubic = (t: number) => { t = sat(t); return 1 - (1 - t) ** 3; };
export const easeInOut = (t: number) => { t = sat(t); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; };
export const range = (t: number, a: number, b: number) => sat((t - a) / (b - a));
export const DEG = Math.PI / 180;
export const angleLerp = (a: number, b: number, t: number) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

/** Seeded PRNG (mulberry32): used for AI imperfection and cosmetic variation only. */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Critically damped spring for secondary motion. */
export class Spring {
  x = 0; v = 0;
  k: number;
  constructor(k = 120) { this.k = k; }
  step(target: number, dt: number) {
    const d = 2 * Math.sqrt(this.k) * 0.7;
    this.v += (this.k * (target - this.x) - d * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

/** Catmull-Rom over keyed vectors (keys sorted by time). */
export function spline(keys: { t: number; v: THREE.Vector3 }[], t: number, out: THREE.Vector3) {
  const n = keys.length;
  if (t <= keys[0].t) return out.copy(keys[0].v);
  if (t >= keys[n - 1].t) return out.copy(keys[n - 1].v);
  let i = 0;
  while (t > keys[i + 1].t) i++;
  const p1 = keys[i], p2 = keys[i + 1];
  const p0 = keys[Math.max(0, i - 1)], p3 = keys[Math.min(n - 1, i + 2)];
  const h = p2.t - p1.t;
  const u = (t - p1.t) / h;
  const u2 = u * u, u3 = u2 * u;
  for (const c of ["x", "y", "z"] as const) {
    const m1 = ((p2.v[c] - p0.v[c]) / Math.max(1e-4, p2.t - p0.t)) * h;
    const m2 = ((p3.v[c] - p1.v[c]) / Math.max(1e-4, p3.t - p1.t)) * h;
    out[c] = (2 * u3 - 3 * u2 + 1) * p1.v[c] + (u3 - 2 * u2 + u) * m1 * 0.8 + (-2 * u3 + 3 * u2) * p2.v[c] + (u3 - u2) * m2 * 0.8;
  }
  return out;
}
