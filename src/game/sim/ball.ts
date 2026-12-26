/** Ball flight (gravity, drag, swing/drift, seam, spin, wear), delivery solver and swept bat-blade collision. */
import * as THREE from "three";
import { V, clamp } from "../math";
import { BALL_R } from "../world/props";
import { PITCH_INFO, type Pitch } from "../world/ground";
import type { PitchType, Zone } from "../types";

export const STEP = 1 / 240;
const GRAV = 9.81, DRAG = 0.0047;

export interface BallState {
  p: THREE.Vector3; v: THREE.Vector3;
  swing: number; // lateral m/s^2 in the air before bounce (+x)
  late: number; // swing onset (z)
  dip: number; // extra downward accel (top-spin / dipper)
  turn: number; // lateral m/s gained on pitching
  seam: number;
  kick: number; // top-spin extra bounce
  bounces: number;
  hit: boolean;
}
export const newBall = (): BallState => ({ p: V(), v: V(), swing: 0, late: -20, dip: 0, turn: 0, seam: 0, kick: 0, bounces: 0, hit: false });
export const cloneBall = (b: BallState): BallState => ({ ...b, p: b.p.clone(), v: b.v.clone() });

export interface Surface { type: PitchType; pitch: Pitch | null }

/** Advance one step; returns the impact speed if it bounced. */
export function stepBall(b: BallState, dt: number, s: Surface): number {
  const sp = b.v.length();
  b.v.y -= (GRAV + (b.bounces === 0 ? b.dip : 0)) * dt;
  b.v.addScaledVector(b.v, -DRAG * sp * dt);
  if (b.bounces === 0 && !b.hit && b.p.z > b.late) b.v.x += b.swing * Math.min(1.4, (sp * sp) / 1100) * dt;
  b.p.addScaledVector(b.v, dt);
  if (b.p.y < BALL_R && b.v.y < 0) {
    const speed = -b.v.y;
    b.p.y = BALL_R;
    const onPitch = Math.abs(b.p.x) < 1.53 && Math.abs(b.p.z) < 11.5;
    const info = PITCH_INFO[s.type];
    const rough = onPitch && s.pitch ? s.pitch.roughnessAt(b.p.x, b.p.z) : 0;
    // deterministic unevenness: the same spot always behaves the same way
    const h = Math.sin(b.p.x * 91.7) * Math.cos(b.p.z * 57.3);
    if (onPitch) {
      const rest = info.rest * (1 + h * info.var * 0.22) - rough * 0.022;
      const fr = info.fric - rough * 0.02;
      b.v.y = speed * clamp(rest + (b.bounces === 0 ? b.kick : 0), 0.2, 0.82);
      b.v.x *= fr; b.v.z *= fr;
      if (b.bounces === 0 && !b.hit) {
        b.v.x += b.turn * info.turn * (1 + rough * 0.22);
        b.v.x += b.seam * info.seam * (1 + rough * 0.1);
      }
    } else {
      b.v.y = speed > 1.3 ? speed * 0.36 : 0;
      const f = speed > 1.3 ? 0.66 : 1;
      b.v.x *= f; b.v.z *= f;
    }
    b.bounces++;
    return speed;
  }
  if (b.p.y <= BALL_R + 0.002 && Math.abs(b.v.y) < 0.4) {
    // rolling friction
    const h = Math.hypot(b.v.x, b.v.z);
    if (h > 0) {
      const k = Math.max(0, h - (3.2 + h * 0.22) * dt) / h;
      b.v.x *= k; b.v.z *= k;
    }
    b.v.y = 0;
    b.p.y = BALL_R;
  }
  return 0;
}

export interface Sample { t: number; p: THREE.Vector3; v: THREE.Vector3; bounces: number }
export function predict(b: BallState, s: Surface, maxT: number, stop?: (b: BallState) => boolean, every = 4): Sample[] {
  const c = cloneBall(b);
  const out: Sample[] = [{ t: 0, p: c.p.clone(), v: c.v.clone(), bounces: c.bounces }];
  let t = 0, i = 0;
  while (t < maxT) {
    stepBall(c, STEP, s);
    t += STEP;
    const done = stop?.(c);
    if (++i % every === 0 || done) out.push({ t, p: c.p.clone(), v: c.v.clone(), bounces: c.bounces });
    if (done) break;
  }
  return out;
}

/** Shooting method: find the launch velocity that pitches the ball on (x,z) (or passes it, for full tosses). */
export function solveDelivery(from: THREE.Vector3, x: number, z: number, speed: number, proto: BallState, s: Surface, fullTossHeight = 0): BallState {
  const b = cloneBall(proto);
  b.p.copy(from);
  let vx = ((x - from.x) / (z - from.z)) * speed;
  let vy = -1;
  const land = (): { x: number; e: number } => {
    const c = cloneBall(b);
    c.v.set(vx, vy, speed);
    for (let i = 0; i < 700; i++) {
      stepBall(c, STEP, s);
      if (fullTossHeight) {
        if (c.p.z >= z) return { x: c.p.x, e: fullTossHeight - c.p.y };
        if (c.bounces) return { x: c.p.x, e: (z - c.p.z) * 0.3 + fullTossHeight };
      } else if (c.bounces) return { x: c.p.x, e: z - c.p.z };
    }
    return { x: c.p.x, e: -3 };
  };
  for (let it = 0; it < 14; it++) {
    const a = land();
    if (Math.abs(a.e) < 0.02 && Math.abs(a.x - x) < 0.01) break;
    vy += 0.25;
    const d = land();
    vy -= 0.25;
    const slope = (a.e - d.e) / 0.25;
    if (Math.abs(slope) > 0.02) vy += clamp(a.e / slope, -3, 3);
    else vy += a.e > 0 ? 1 : -1;
    const flight = (z - from.z) / (speed * 0.93);
    vx += ((x - a.x) / flight) * 0.85;
  }
  b.v.set(vx, vy, speed);
  return b;
}

export interface BatFrame { pos: THREE.Vector3; dir: THREE.Vector3; face: THREE.Vector3 }
export interface BatHit { x: number; y: number; zone: Zone; t: number; point: THREE.Vector3 }

const _r = V(), _w = V();
function toBat(p: THREE.Vector3, f: BatFrame, out: THREE.Vector3) {
  _r.subVectors(p, f.pos);
  _w.crossVectors(f.dir, f.face);
  return out.set(_r.dot(_w), _r.dot(f.dir), _r.dot(f.face));
}
const la = V(), lb = V();

/** Swept sphere vs blade box, in the moving bat's frame. */
export function sweepBat(p0: THREE.Vector3, p1: THREE.Vector3, bat0: BatFrame, bat1: BatFrame, offSign: number): BatHit | null {
  toBat(p0, bat0, la);
  toBat(p1, bat1, lb);
  const R = BALL_R;
  const min = [-0.054 - R, 0.2, -0.032 - R], max = [0.054 + R, 0.862 + R, 0.022 + R];
  let t0 = 0, t1 = 1;
  const a = [la.x, la.y, la.z], d = [lb.x - la.x, lb.y - la.y, lb.z - la.z];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (a[i] < min[i] || a[i] > max[i]) return null;
    } else {
      let u = (min[i] - a[i]) / d[i], v = (max[i] - a[i]) / d[i];
      if (u > v) [u, v] = [v, u];
      t0 = Math.max(t0, u);
      t1 = Math.min(t1, v);
      if (t0 > t1) return null;
    }
  }
  // closest approach to the blade centre line decides the contact zone
  const mid = (t0 + t1) / 2;
  const x = a[0] + d[0] * mid, y = a[1] + d[1] * mid;
  let zone: Zone;
  if (y < 0.36) zone = "splice";
  else if (Math.abs(x) > 0.052) zone = x * offSign > 0 ? "outside-edge" : "inside-edge";
  else if (y < 0.46) zone = "shoulder";
  else if (y > 0.8) zone = "toe";
  else if (Math.abs(x) < 0.032 && y > 0.55 && y < 0.77) zone = "sweet";
  else zone = "middle";
  return { x, y, zone, t: t0, point: p0.clone().lerp(p1, t0) };
}

export const ZONE_EFF: Record<Zone, number> = { sweet: 1, middle: 0.8, toe: 0.42, shoulder: 0.4, splice: 0.28, "inside-edge": 0.35, "outside-edge": 0.4, pad: 0, miss: 0 };

/** Exit velocity off a blade with outward normal n. P = speed the swinging blade adds along its face. */
export function rebound(vin: THREE.Vector3, n: THREE.Vector3, P: number, out = V()) {
  const vn = vin.dot(n);
  out.copy(vin).addScaledVector(n, -vn).multiplyScalar(0.28); // tangential grip
  out.addScaledVector(n, Math.abs(vn) * 0.26 + P);
  return out;
}

/** Face normal that sends a ball arriving with vin along dir (fixed-point solve). */
export function faceFor(vin: THREE.Vector3, dir: THREE.Vector3, P: number) {
  const n = dir.clone().sub(vin.clone().normalize()).normalize();
  const o = V();
  for (let i = 0; i < 24; i++) {
    rebound(vin, n, P, o).normalize();
    n.addScaledVector(o.sub(dir), -0.6).normalize();
  }
  return n;
}

export function edgeRebound(vin: THREE.Vector3, hit: BatHit, bat: BatFrame, n: THREE.Vector3) {
  const side = V().crossVectors(bat.dir, bat.face).multiplyScalar(Math.sign(hit.x) || 1);
  const over = clamp((Math.abs(hit.x) - 0.045) / 0.045, 0.15, 1);
  const en = n.clone().multiplyScalar(1 - over * 0.8).addScaledVector(side, over * 0.7).normalize();
  // a thin nick barely changes the line of the ball; a thick edge flies squarer
  const out = vin.clone().lerp(vin.clone().reflect(en), 0.2 + over * 0.45).multiplyScalar(0.62 - over * 0.1);
  out.y += 1.5 + over * 2;
  return out;
}

/** Sphere vs capsule (pads, body). */
export function hitCapsule(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number) {
  const ab = _w.subVectors(b, a);
  const t = clamp(_r.subVectors(p, a).dot(ab) / ab.lengthSq(), 0, 1);
  return _r.copy(a).addScaledVector(ab, t).distanceToSquared(p) < (r + BALL_R) ** 2;
}

export const paceFactor = (t: PitchType) => PITCH_INFO[t].pace;
