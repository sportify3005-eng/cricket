/**
 * Batter biomechanics. Batter coordinates: w = toward bowler, y = up, f = toward off side.
 * Character-local = (s*w, y, f) where s = +1 for right-handers.
 */
import * as THREE from "three";
import { V, clamp, lerp, smooth, range, easeInOut, spline } from "../math";
import type { Pose } from "../players/rig";
import type { ShotId } from "../types";

export type Family = "defence" | "vertical" | "punch" | "pull" | "cut" | "sweep" | "reverse" | "scoop" | "heli" | "flick" | "leave" | "duck";
export interface Shot { name: string; az: number; el: number; power: number; foot: "front" | "back"; fam: Family; low: number; high: number }
const S = (name: string, az: number, el: number, power: number, foot: "front" | "back", fam: Family, low: number, high: number): Shot => ({ name, az, el, power, foot, fam, low, high });

export const SHOTS: Record<ShotId, Shot> = {
  fdef: S("Forward Defence", 6, -28, 0.1, "front", "defence", 0.1, 0.95),
  sdrive: S("Straight Drive", -2, 3, 0.86, "front", "vertical", 0.05, 0.85),
  offdrive: S("Off Drive", 20, 3, 0.86, "front", "vertical", 0.05, 0.85),
  coverdrive: S("Cover Drive", 45, 2, 0.9, "front", "vertical", 0.05, 0.85),
  xcover: S("Extra Cover Drive", 61, 2, 0.88, "front", "vertical", 0.05, 0.85),
  ondrive: S("On Drive", -22, 3, 0.84, "front", "vertical", 0.05, 0.85),
  flick: S("Flick", -58, 4, 0.8, "front", "flick", 0.1, 1.0),
  glance: S("Leg Glance", -138, -4, 0.45, "front", "flick", 0.2, 1.0),
  bdef: S("Back-Foot Defence", 8, -24, 0.1, "back", "defence", 0.5, 1.35),
  punch: S("Back-Foot Punch", 34, 1, 0.68, "back", "punch", 0.5, 1.2),
  cut: S("Square Cut", 86, -3, 0.9, "back", "cut", 0.55, 1.45),
  latecut: S("Late Cut", 130, -8, 0.5, "back", "cut", 0.4, 1.3),
  uppercut: S("Upper Cut", 128, 30, 0.75, "back", "cut", 1.1, 1.9),
  pull: S("Pull Shot", -76, 5, 0.96, "back", "pull", 0.7, 1.45),
  hook: S("Hook", -108, 24, 0.94, "back", "pull", 1.2, 1.9),
  bglance: S("Back-Foot Glance", -148, -4, 0.45, "back", "flick", 0.5, 1.3),
  loft: S("Lofted Drive", 6, 33, 1.08, "front", "vertical", 0.05, 0.9),
  insideout: S("Inside-Out Loft", 54, 33, 1.02, "front", "vertical", 0.05, 0.9),
  sweep: S("Sweep", -82, -3, 0.78, "front", "sweep", 0.0, 0.8),
  paddle: S("Paddle Sweep", -150, 6, 0.42, "front", "sweep", 0.0, 0.8),
  slogsweep: S("Slog Sweep", -58, 35, 1.06, "front", "sweep", 0.0, 0.75),
  reverse: S("Reverse Sweep", 112, 1, 0.72, "front", "reverse", 0.0, 0.8),
  switch: S("Switch Hit", 100, 28, 0.98, "front", "reverse", 0.1, 0.9),
  scoop: S("Dilscoop", 176, 40, 0.62, "front", "scoop", 0.0, 0.9),
  ramp: S("Ramp", 148, 34, 0.66, "back", "scoop", 0.4, 1.5),
  heli: S("Helicopter Flick", -34, 36, 1.1, "front", "heli", 0.0, 0.55),
  leave: S("Leave", 0, 0, 0, "back", "leave", 0, 3),
  duck: S("Duck", 0, 0, 0, "back", "duck", 0, 3),
  soft: S("Soft Hands", 44, -30, 0.2, "front", "defence", 0.1, 1.0),
};

type T3 = [number, number, number];
interface Key {
  g: T3; d: T3; // grip & bat direction (handle -> toe)
  hip: T3; hy: number; cy: number; lean: number; tilt: number;
  ff: [number, number]; bf: [number, number]; // feet (w,f)
  fy: number; by: number; fh: number; bh: number; // foot yaw toward bowler, heel lift
}
const K = (k: Partial<Key> & Pick<Key, "g" | "d">, base: Key): Key => ({ ...base, ...k });

export const STANCE: Key = {
  g: [-0.03, 0.91, 0.34], d: [-0.3, -0.93, 0.17],
  hip: [0, 0.87, -0.02], hy: 0.04, cy: 0.1, lean: 0.27, tilt: 0.02,
  ff: [0.235, 0.0], bf: [-0.235, 0.0], fy: 0.3, by: 0.02, fh: 0, bh: 0,
};
export const BACKLIFT: Key = K({ g: [-0.16, 1.1, 0.34], d: [-0.55, 0.66, 0.52], hip: [-0.02, 0.855, -0.02], cy: -0.05, lean: 0.25, ff: [0.27, 0.04], bf: [-0.24, 0.03] }, STANCE);

interface SwingKeys { load: Key; lag: Key; contact: Key; follow: Key; finish: Key; D: number }

function keysFor(shot: Shot, lofted: boolean): SwingKeys {
  const B = BACKLIFT;
  const up = lofted ? 0.12 : 0;
  switch (shot.fam) {
    case "defence": {
      const back = shot.foot === "back";
      const load = K({ g: [-0.1, 1.16, 0.26], d: [-0.5, 0.82, 0.18], hip: back ? [-0.16, 0.9, -0.04] : [0.05, 0.86, 0], ff: back ? [0.1, 0.02] : [0.45, 0.06], bf: back ? [-0.46, 0.04] : [-0.24, 0.02] }, B);
      const contact = K({ g: back ? [-0.02, 1.16, 0.33] : [0.44, 0.92, 0.3], d: [-0.2, -0.98, 0.02], hip: back ? [-0.18, 0.92, -0.02] : [0.22, 0.8, 0.04], hy: back ? 0.1 : 0.22, cy: back ? 0.12 : 0.22, lean: back ? 0.22 : 0.42, tilt: back ? 0 : 0.1, ff: back ? [0.02, 0.0] : [0.68, 0.1], bf: back ? [-0.5, 0.05] : [-0.24, 0], fh: 0, bh: back ? 0 : 0.35 }, load);
      const lag = K({ g: [contact.g[0] - 0.14, contact.g[1] + 0.12, 0.3], d: [-0.85, -0.45, 0.06] }, contact);
      const follow = K({ g: [contact.g[0] + 0.04, contact.g[1] - 0.02, 0.31], d: [-0.12, -0.99, 0.02] }, contact);
      return { load, lag, contact, follow, finish: follow, D: 0.22 };
    }
    case "punch": {
      const load = K({ g: [-0.24, 1.24, 0.22], d: [-0.5, 0.85, 0.2], hip: [-0.16, 0.89, -0.03], cy: -0.18, ff: [0.08, 0.02], bf: [-0.48, 0.05] }, B);
      const contact = K({ g: [0.1, 1.08, 0.34], d: [-0.12, -0.99, 0.1], hip: [-0.12, 0.9, 0], hy: 0.3, cy: 0.34, lean: 0.24, ff: [0.06, -0.02], bf: [-0.48, 0.06], bh: 0.1 }, load);
      const lag = K({ g: [-0.1, 1.18, 0.3], d: [-0.95, -0.2, 0.1] }, contact);
      const follow = K({ g: [0.36, 1.18, 0.34], d: [0.62, -0.72, 0.28], cy: 0.44 }, contact);
      const finish = K({ g: [0.38, 1.3, 0.3], d: [0.95, -0.15, 0.22], cy: 0.5 }, follow);
      return { load, lag, contact, follow, finish, D: 0.22 };
    }
    case "pull": {
      const load = K({ g: [-0.22, 1.38, 0.18], d: [-0.6, 0.78, 0.14], hip: [-0.2, 0.9, -0.08], hy: -0.05, cy: -0.25, lean: 0.14, ff: [0.02, -0.08], bf: [-0.42, -0.04] }, B);
      const contact = K({ g: [0.2, 1.22, 0.4], d: [0.34, 0.04, 0.94], hip: [-0.18, 0.89, -0.04], hy: 0.7, cy: 0.72, lean: 0.18, tilt: -0.06, ff: [0.0, -0.3], bf: [-0.42, -0.02], fy: 1.1, by: 0.75, bh: 0.28, fh: 0 }, load);
      const lag = K({ g: [-0.08, 1.34, 0.36], d: [-0.82, 0.12, 0.56], hy: 0.4, cy: 0.2 }, contact);
      const follow = K({ g: [0.24, 1.34, 0.18], d: [0.82, 0.14, -0.55], hy: 1.05, cy: 1.2, bh: 0.6 }, contact);
      const finish = K({ g: [0.02, 1.47, 0.1], d: [-0.72, 0.42, -0.55], hy: 1.2, cy: 1.35, lean: 0.08 }, follow);
      return { load, lag, contact, follow, finish, D: 0.23 };
    }
    case "cut": {
      const load = K({ g: [-0.25, 1.4, 0.2], d: [-0.35, 0.93, 0.08], hip: [-0.2, 0.9, 0], cy: -0.35, hy: -0.15, ff: [0.02, 0.1], bf: [-0.42, 0.16], by: -0.2 }, B);
      const late = shot.az > 100;
      const contact = K({ g: late ? [-0.34, 1.0, 0.36] : [-0.14, 1.04, 0.44], d: late ? [-0.75, -0.4, 0.52] : [-0.28, -0.24, 0.93], hip: [-0.24, 0.84, 0.08], hy: -0.18, cy: -0.14, lean: 0.34, tilt: -0.05, ff: [0.02, 0.1], bf: [-0.46, 0.24], by: -0.3, fy: 0.25, fh: 0.3 }, load);
      const lag = K({ g: [-0.26, 1.24, 0.34], d: [-0.9, 0.3, 0.3] }, contact);
      const follow = K({ g: [0.02, 0.9, 0.42], d: [0.4, -0.55, 0.74], cy: 0.1 }, contact);
      const finish = K({ g: [0.14, 1.02, 0.32], d: [0.86, -0.1, 0.5], cy: 0.25, lean: 0.24 }, follow);
      return { load, lag, contact, follow, finish, D: 0.22 };
    }
    case "sweep": {
      const load = K({ g: [-0.12, 1.02, 0.22], d: [-0.6, 0.78, 0.2], hip: [0.08, 0.68, 0], lean: 0.36, ff: [0.62, -0.02], bf: [-0.34, 0], bh: 0.7 }, B);
      const contact = K({ g: [0.4, 0.66, 0.36], d: [0.34, -0.22, 0.91], hip: [0.14, 0.5, 0], hy: 0.38, cy: 0.42, lean: 0.52, tilt: 0.04, ff: [0.7, -0.08], bf: [-0.3, 0.02], bh: 1.25, fy: 0.75, by: 0.55 }, load);
      const lag = K({ g: [0.16, 0.8, 0.38], d: [-0.8, 0.1, 0.6] }, contact);
      const follow = K({ g: [0.36, 0.82, 0.14], d: [0.86, 0.12, -0.5], hy: 0.75, cy: 0.9 }, contact);
      const finish = K({ g: [0.12, 1.1, 0.02], d: [-0.45, 0.66, -0.6], hy: 0.85, cy: 1.05, lean: 0.32, hip: [0.14, 0.54, 0] }, follow);
      return { load, lag, contact, follow, finish, D: 0.27 };
    }
    case "reverse": {
      const load = K({ g: [0.0, 1.0, 0.24], d: [-0.3, 0.85, -0.42], hip: [0.08, 0.68, 0], lean: 0.38, ff: [0.6, -0.04], bf: [-0.34, 0], bh: 0.7 }, B);
      const contact = K({ g: [0.44, 0.68, 0.24], d: [0.36, -0.24, -0.9], hip: [0.14, 0.52, 0], hy: 0.15, cy: 0.1, lean: 0.52, ff: [0.68, -0.08], bf: [-0.3, 0.02], bh: 1.2, fy: 0.55, by: 0.3 }, load);
      const lag = K({ g: [0.2, 0.84, 0.22], d: [-0.7, 0.2, -0.68] }, contact);
      const follow = K({ g: [0.4, 0.8, 0.34], d: [0.8, 0.1, 0.6], cy: -0.15 }, contact);
      const finish = K({ g: [0.2, 1.04, 0.36], d: [-0.2, 0.75, 0.62], cy: -0.3 }, follow);
      if (shot.name === "Switch Hit") {
        // full stance pivot: hips and feet swing round to face the other way
        const pivot = { hy: -0.85, cy: -0.9, fy: -1.1, by: -1.2, bh: 0.2, fh: 0, lean: 0.4, hip: [0.02, 0.62, -0.2] as T3, ff: [0.02, -0.4] as [number, number], bf: [0.5, -0.34] as [number, number] };
        return { load: { ...load, hy: -0.5, cy: -0.5 }, lag: { ...lag, ...pivot }, contact: { ...contact, ...pivot }, follow: { ...follow, ...pivot, cy: -0.4 }, finish: { ...finish, ...pivot, cy: -0.1 }, D: 0.3 };
      }
      return { load, lag, contact, follow, finish, D: 0.28 };
    }
    case "scoop": {
      const load = K({ g: [0.08, 0.98, 0.3], d: [0.25, -0.94, 0.2], hip: [0.02, 0.76, 0], hy: 0.55, cy: 0.6, lean: 0.4, ff: [0.3, -0.12], bf: [-0.3, 0.02], fy: 0.9 }, B);
      const contact = K({ g: [0.62, 0.6, 0.26], d: [0.6, -0.5, 0.6], hip: [0.02, 0.52, -0.2], hy: 0.9, cy: 1.0, lean: 0.7, ff: [0.3, -0.42], bf: [-0.4, -0.2], fy: 1.2, by: 0.7, bh: 1.2 }, load);
      const lag = K({ g: [0.3, 0.84, 0.3], d: [0.3, -0.94, 0.12] }, contact);
      const follow = K({ g: [0.3, 1.2, 0.22], d: [0.7, 0.68, 0.0], lean: 0.3 }, contact);
      const finish = K({ g: [0.02, 1.52, 0.1], d: [-0.72, 0.68, -0.1], lean: 0.12, hip: [0.08, 0.7, 0] }, follow);
      return { load, lag, contact, follow, finish, D: 0.24 };
    }
    case "leave": {
      const load = K({ g: [-0.1, 1.3, 0.2], d: [-0.35, 0.94, -0.05], hip: [-0.1, 0.9, -0.06], lean: 0.18 }, B);
      const contact = K({ g: [0.02, 1.52, 0.12], d: [-0.3, 0.93, -0.2], hip: [-0.12, 0.92, -0.1], cy: 0.12, lean: 0.1, ff: [0.36, -0.06], bf: [-0.3, -0.04] }, load);
      return { load, lag: load, contact, follow: contact, finish: contact, D: 0.3 };
    }
    case "duck": {
      const load = K({ g: [0.0, 0.85, 0.34], d: [-0.3, -0.9, 0.2], hip: [-0.1, 0.66, -0.04], lean: 0.42 }, B);
      const contact = K({ g: [0.08, 0.6, 0.44], d: [-0.65, -0.55, 0.5], hip: [-0.14, 0.48, -0.08], cy: 0.35, hy: 0.25, lean: 0.62, ff: [0.3, 0.02], bf: [-0.36, 0.02] }, load);
      return { load, lag: load, contact, follow: contact, finish: contact, D: 0.24 };
    }
    default: {
      // vertical bat family: drives, lofts, flicks, helicopter
      const load = K({ g: [-0.22, 1.24 + up, 0.22], d: [-0.56, 0.8, 0.22], hip: [-0.02, 0.87, 0], hy: -0.06, cy: -0.3, lean: 0.24, ff: [0.45, 0.06], bf: [-0.24, 0.02] }, B);
      const contact = K({ g: [0.4, 0.88, 0.32], d: [-0.16, -0.98, 0.08], hip: [0.22, 0.8, 0.06], hy: 0.3, cy: 0.24, lean: 0.4, tilt: 0.12, ff: [0.68, 0.14], bf: [-0.22, 0], fy: 0.55, bh: 0.5 }, load);
      const lag = K({ g: [0.08, 1.04, 0.28], d: [-0.93, -0.18, 0.2], hy: 0.28, cy: 0.0 }, contact);
      let follow = K({ g: [0.56, 1.12, 0.3], d: [0.82, 0.36, 0.14], cy: 0.55, hy: 0.55, lean: 0.3, bh: 0.75 }, contact);
      let finish = K({ g: [0.26, 1.52, 0.16], d: [-0.52, 0.74, -0.4], cy: 0.9, hy: 0.75, lean: 0.16, hip: [0.26, 0.85, 0.05], bh: 0.85 }, follow);
      if (shot.fam === "flick") {
        follow = K({ g: [0.46, 1.0, 0.14], d: [0.45, 0.1, -0.89], cy: 0.55, hy: 0.55 }, contact);
        finish = K({ g: [0.18, 1.28, 0.06], d: [-0.62, 0.62, -0.48], cy: 0.85 }, follow);
      }
      if (shot.fam === "heli") {
        follow = K({ g: [0.4, 1.3, 0.18], d: [0.35, 0.9, -0.28], cy: 0.7, hy: 0.6 }, contact);
        finish = K({ g: [0.16, 1.56, 0.1], d: [-0.9, 0.15, 0.4], cy: 1.05, hy: 0.85 }, follow);
      }
      return { load, lag, contact, follow, finish, D: shot.fam === "heli" ? 0.24 : 0.23 };
    }
  }
}

const tri = (a: T3) => V(a[0], a[1], a[2]);

export interface SwingPlan {
  shot: Shot; id: ShotId; s: number; D: number;
  times: number[];
  keys: Key[];
  grip: { t: number; v: THREE.Vector3 }[];
  dir: { t: number; v: THREE.Vector3 }[];
  face: THREE.Vector3; // batter coords, face normal at contact
  lofted: boolean;
}

export const SHOT_DURATION = (id: ShotId) => keysFor(SHOTS[id], false).D;

/**
 * Plan a swing that brings the sweet spot to `ball` (batter coords) at time D with blade normal `face`.
 * `fromKey` is the backlift state the swing starts from.
 */
export function planSwing(id: ShotId, s: number, ball: THREE.Vector3 | null, face: THREE.Vector3, advance = 0): SwingPlan {
  const shot = SHOTS[id];
  const lofted = shot.el > 20;
  const k = keysFor(shot, lofted);
  const keys = [BACKLIFT, k.load, k.lag, k.contact, k.follow, k.finish, k.finish].map((x) => ({ ...x, g: [...x.g] as T3, d: [...x.d] as T3, hip: [...x.hip] as T3, ff: [...x.ff] as [number, number], bf: [...x.bf] as [number, number] }));
  const D = k.D;
  const times = [0, D * 0.42, D * 0.74, D, D + 0.17, D + 0.46, D + 1.4];
  if (ball && (shot.fam === "scoop" || id === "switch")) {
    const g = ball.clone().addScaledVector(tri(keys[3].d).normalize(), -0.66);
    keys[3].g = [g.x, g.y, g.z];
  }
  const c = keys[3];
  let dirC = tri(c.d).normalize();
  if (ball && shot.fam !== "leave" && shot.fam !== "duck" && shot.fam !== "scoop" && id !== "switch") {
    // head over the ball: shift the stride / weight toward the true contact point
    const nominal = tri(c.g).addScaledVector(dirC, 0.66);
    const dw = clamp(ball.x - nominal.x, shot.foot === "front" ? -0.45 : -0.35, shot.foot === "front" ? 0.45 : 0.4);
    const df = clamp(ball.z - nominal.z, -0.4, 0.4);
    for (let i = 2; i < keys.length; i++) {
      const key = keys[i];
      key.g[0] += dw * 0.85; key.g[2] += df * 0.25;
      key.hip[0] += dw * 0.5; key.hip[2] += df * 0.2;
      // feet go beside the line of the ball, never across it (bat next to pad, not behind it)
      if (shot.foot === "front") { key.ff[0] += dw * 0.8; key.ff[1] = Math.min(key.ff[1] + df * 0.6, ball.z - 0.27); }
      else { key.bf[1] = Math.min(key.bf[1] + df * 0.6, ball.z - 0.24); key.ff[1] = Math.min(key.ff[1] + df * 0.4, ball.z - 0.27); }
    }
    // aim the blade: direction from hands to ball, biased to the shot's natural plane
    const g = tri(c.g);
    const want = ball.clone().sub(g);
    const vertical = shot.fam === "vertical" || shot.fam === "defence" || shot.fam === "flick" || shot.fam === "heli" || shot.fam === "punch";
    want.normalize();
    dirC = dirC.lerp(want, vertical ? 0.8 : 0.72).normalize();
    if (vertical && dirC.y > -0.45) { dirC.y = -0.45; dirC.normalize(); }
    const grip = ball.clone().addScaledVector(dirC, -0.66).addScaledVector(face, -0.048);
    c.g = [grip.x, grip.y, grip.z];
    c.d = [dirC.x, dirC.y, dirC.z];
    // crouch for low balls
    if (grip.y < 0.78) for (let i = 2; i < 5; i++) keys[i].hip[1] -= clamp(0.78 - grip.y, 0, 0.25);
    const lag = keys[2];
    lag.g = [lerp(keys[1].g[0], c.g[0], 0.55), lerp(keys[1].g[1], c.g[1], 0.5), lerp(keys[1].g[2], c.g[2], 0.6)];
  }
  if (advance > 0) {
    // step down the track: both feet travel
    keys.forEach((key, i) => {
      const a = advance * clamp(i / 2, 0, 1);
      key.g[0] += a; key.hip[0] += a; key.ff[0] += a; key.bf[0] += a * 0.85;
    });
  }
  return {
    shot, id, s, D, times, keys, lofted, face: face.clone(),
    grip: keys.map((key, i) => ({ t: times[i], v: tri(key.g) })),
    dir: keys.map((key, i) => ({ t: times[i], v: tri(key.d).normalize() })),
  };
}

const tg = V(), td = V(), tf = V();

function writeBody(p: Pose, s: number, a: Key, b: Key, t: number, part: "hip" | "chest" | "feet") {
  if (part === "hip") {
    p.hip.set(s * lerp(a.hip[0], b.hip[0], t), lerp(a.hip[1], b.hip[1], t), lerp(a.hip[2], b.hip[2], t));
    p.hipYaw = s * lerp(a.hy, b.hy, t);
  } else if (part === "chest") {
    p.chestYaw = s * lerp(a.cy, b.cy, t);
    p.lean = lerp(a.lean, b.lean, t);
    p.side = -s * lerp(a.tilt, b.tilt, t);
  } else {
    const front = s > 0 ? p.footL : p.footR, back = s > 0 ? p.footR : p.footL;
    // swinging feet lift slightly while striding
    const liftF = Math.sin(Math.PI * t) * Math.min(0.09, Math.hypot(a.ff[0] - b.ff[0], a.ff[1] - b.ff[1]) * 0.3);
    const liftB = Math.sin(Math.PI * t) * Math.min(0.07, Math.hypot(a.bf[0] - b.bf[0], a.bf[1] - b.bf[1]) * 0.3);
    front.set(s * lerp(a.ff[0], b.ff[0], t), 0.09 + liftF, lerp(a.ff[1], b.ff[1], t));
    back.set(s * lerp(a.bf[0], b.bf[0], t), 0.09 + liftB, lerp(a.bf[1], b.bf[1], t));
    const fy = s * lerp(a.fy, b.fy, t), by = s * lerp(a.by, b.by, t);
    const fh = lerp(a.fh, b.fh, t), bh = lerp(a.bh, b.bh, t);
    if (s > 0) { p.yawL = fy; p.yawR = by; p.heelL = fh; p.heelR = bh; }
    else { p.yawR = fy; p.yawL = by; p.heelR = fh; p.heelL = bh; }
  }
}

/** Hands, elbows and knees common to every batting pose. */
function dress(p: Pose, s: number, grip: THREE.Vector3, dir: THREE.Vector3, face: THREE.Vector3, high: number, kneel: number) {
  p.bat.set(s * grip.x, grip.y, grip.z);
  p.batDir.set(s * dir.x, dir.y, dir.z).normalize();
  p.batFace.set(s * face.x, face.y, face.z).normalize();
  p.onBat = 1;
  // front (top-hand) elbow leads high; back elbow stays tucked
  const topE = s > 0 ? p.elbL : p.elbR, botE = s > 0 ? p.elbR : p.elbL;
  topE.set(s * 0.75, lerp(-0.35, 0.25, high), 0.62);
  botE.set(-s * 0.55, -0.85, lerp(-0.25, 0.2, high));
  p.gripL.set(0, s > 0 ? 1 : -1, 0);
  p.gripR.set(0, s > 0 ? -1 : 1, 0);
  const fk = s > 0 ? p.kneeL : p.kneeR, bk = s > 0 ? p.kneeR : p.kneeL;
  // a striding front knee drives down the pitch (toward the ball's length), not across its line
  const stride = clamp(((s > 0 ? p.footL.x : p.footR.x) * s - 0.28) * 3, 0, 1);
  fk.set(s * (0.25 + kneel * 0.6 + stride * 2.2), 0, 1 - stride * 0.6);
  bk.set(-s * 0.16 + s * kneel * 0.55, -kneel * 1.6, 1 - kneel * 0.55);
}

/** Stance with idle breathing and bat tap; lift 0..1 raises into the backlift / trigger. */
export function stancePose(p: Pose, s: number, time: number, lift: number, style: number, look: THREE.Vector3) {
  const l = easeInOut(lift);
  const trig = smooth(range(lift, 0.25, 0.9));
  writeBody(p, s, STANCE, BACKLIFT, trig, "hip");
  writeBody(p, s, STANCE, BACKLIFT, trig, "chest");
  writeBody(p, s, STANCE, BACKLIFT, trig, "feet");
  const breathe = Math.sin(time * 2.3) * 0.006;
  p.hip.y += breathe - Math.sin(Math.PI * lift) * 0.015;
  p.lean += Math.sin(time * 2.3 + 1) * 0.008;
  // rhythmic tap of the toe in the crease
  const cyc = (time % 1.35) / 1.35;
  const tap = lift > 0.05 ? 0 : Math.max(0, Math.sin(cyc * Math.PI * 4)) * (cyc < 0.5 ? 1 : 0);
  const blh = 1 + (style - 1) * 0.12; // high / mid / low backlift
  tg.set(lerp(STANCE.g[0], BACKLIFT.g[0], l), lerp(STANCE.g[1], 1.08 * blh, l), lerp(STANCE.g[2], BACKLIFT.g[2], l));
  tg.y += tap * 0.025;
  td.fromArray(STANCE.d).lerp(tf.set(BACKLIFT.d[0], BACKLIFT.d[1] * blh, BACKLIFT.d[2]), l);
  td.x += tap * 0.06 - Math.sin(Math.PI * l) * 0.35;
  td.y += tap * 0.05;
  td.normalize();
  dress(p, s, tg, td, tf.set(1, 0.1, 0.45), l * 0.5, 0);
  p.look.copy(look);
  p.headTilt = -s * 0.02;
}

/** Evaluate a planned swing at t seconds after the shot was triggered. */
export function swingPose(p: Pose, plan: SwingPlan, t: number, look: THREE.Vector3) {
  const { keys, times, s, D } = plan;
  const seg = (tt: number) => {
    let i = 0;
    while (i < times.length - 2 && tt > times[i + 1]) i++;
    let u = clamp((tt - times[i]) / (times[i + 1] - times[i]), 0, 1);
    u = i === 2 ? u * u * (1.6 - 0.6 * u) : smooth(u);
    return [keys[i], keys[i + 1], u] as const;
  };
  // kinetic chain: feet plant first, hips lead, torso follows, hands arrive last
  const post = t > D;
  const F = seg(t + (post ? 0 : D * 0.22)); writeBody(p, s, F[0], F[1], F[2], "feet");
  const H = seg(t + (post ? 0 : D * 0.13)); writeBody(p, s, H[0], H[1], H[2], "hip");
  const C = seg(t + (post ? 0 : D * 0.05)); writeBody(p, s, C[0], C[1], C[2], "chest");
  spline(plan.grip, t, tg);
  spline(plan.dir, t, td).normalize();
  // face rotates from backlift-open to the planned contact normal, then rolls through
  const fk = smooth(range(t, D * 0.45, D * 0.97));
  tf.set(1, 0.1, 0.45).normalize().lerp(plan.face, fk).normalize();
  if (post && (plan.shot.fam === "flick" || plan.shot.fam === "heli")) tf.lerp(V(0.2, -0.6, -0.8), smooth(range(t, D, D + 0.2))).normalize();
  const kneel = (plan.shot.fam === "sweep" || plan.shot.fam === "reverse" || plan.shot.fam === "scoop") && plan.id !== "switch" ? smooth(range(t, 0, D)) : 0;
  dress(p, s, tg, td, tf, smooth(range(tg.y, 0.95, 1.4)), kneel);
  if (plan.id === "switch" && t > D * 0.35) { p.gripL.y *= -1; p.gripR.y *= -1; }
  p.look.copy(look);
  // head stays still and over the ball until contact, then lifts to track
  p.headTilt = 0;
}
