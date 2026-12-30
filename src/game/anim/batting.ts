/**
 * Batter biomechanics. Batter coordinates: w = toward bowler, y = up, f = toward off side.
 * Character-local = (s*w, y, f) where s = +1 for right-handers.
 */
import * as THREE from "three";
import { V, clamp, lerp, smooth, range, easeInOut, spline } from "../math";
import { SWING_TUNING, TUNED_KEYS } from "./swingTuning";
import { BONES, batQuat, copyPose, mixPose, newPose, solve, type Pose, type Solved } from "../players/rig";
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
  squaredrive: S("Square Drive", 74, 1, 0.84, "front", "vertical", 0.05, 0.85),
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
  block: S("Defensive Block", 3, -36, 0.08, "front", "defence", 0.0, 0.55),
};

type T3 = [number, number, number];
interface Key {
  g: T3; d: T3; // grip & bat direction (handle -> toe)
  hip: T3; hy: number; cy: number; lean: number; tilt: number;
  ff: [number, number]; bf: [number, number]; // feet (w,f)
  fy: number; by: number; fh: number; bh: number; // foot yaw toward bowler, heel lift
  roll?: number; // turn of the blade about the handle, away from the natural grip
}
const K = (k: Partial<Key> & Pick<Key, "g" | "d">, base: Key): Key => ({ ...base, ...k });

export const STANCE: Key = {
  // toe of the bat grounded just behind the back foot, hands close in front of the back thigh
  g: [-0.02, 0.87, 0.29], d: [-0.31, -0.95, 0.02],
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
      const lag = K({ g: [contact.g[0] - 0.14, contact.g[1] + 0.12, 0.33], d: [-0.62, -0.68, 0.36] }, contact);
      const follow = K({ g: [contact.g[0] + 0.04, contact.g[1] - 0.02, 0.31], d: [-0.12, -0.99, 0.02] }, contact);
      return { load, lag, contact, follow, finish: follow, D: 0.22 };
    }
    case "punch": {
      const load = K({ g: [-0.24, 1.24, 0.22], d: [-0.5, 0.85, 0.2], hip: [-0.16, 0.89, -0.03], cy: -0.18, ff: [0.08, 0.02], bf: [-0.48, 0.05] }, B);
      const contact = K({ g: [0.1, 1.08, 0.34], d: [-0.12, -0.99, 0.1], hip: [-0.12, 0.9, 0], hy: 0.3, cy: 0.34, lean: 0.24, ff: [0.06, -0.02], bf: [-0.48, 0.06], bh: 0.1 }, load);
      const lag = K({ g: [-0.06, 1.16, 0.33], d: [-0.75, 0.15, 0.55] }, contact);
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
      const contact = K({ g: [0.4, 0.66, 0.36], d: [0.34, -0.22, 0.91], hip: [0.14, 0.5, 0], hy: 0.38, cy: 0.42, lean: 0.52, tilt: 0.04, ff: [0.7, -0.08], bf: [-0.3, 0.02], bh: 1.15, fy: 0.75, by: 1.3 }, load);
      const lag = K({ g: [0.16, 0.8, 0.38], d: [-0.8, 0.1, 0.6] }, contact);
      const follow = K({ g: [0.36, 0.94, 0.32], d: [0.75, 0.45, -0.3], hy: 0.65, cy: 0.75, lean: 0.4 }, contact);
      const finish = K({ g: [0.12, 1.1, 0.02], d: [-0.45, 0.66, -0.6], hy: 0.85, cy: 1.05, lean: 0.32, hip: [0.14, 0.54, 0] }, follow);
      return { load, lag, contact, follow, finish, D: 0.27 };
    }
    case "reverse": {
      const load = K({ g: [0.0, 1.0, 0.24], d: [-0.3, 0.85, -0.42], hip: [0.08, 0.68, 0], lean: 0.38, ff: [0.6, -0.04], bf: [-0.34, 0], bh: 0.7 }, B);
      const contact = K({ g: [0.44, 0.68, 0.24], d: [0.36, -0.24, -0.9], hip: [0.14, 0.52, 0], hy: 0.15, cy: 0.1, lean: 0.52, ff: [0.68, -0.08], bf: [-0.3, 0.02], bh: 1.15, fy: 0.55, by: 1.25 }, load);
      const lag = K({ g: [0.2, 0.84, 0.22], d: [-0.7, 0.2, -0.68] }, contact);
      const follow = K({ g: [0.4, 0.8, 0.34], d: [0.8, 0.1, 0.6], cy: -0.15 }, contact);
      const finish = K({ g: [0.2, 1.04, 0.36], d: [-0.2, 0.75, 0.62], cy: -0.3 }, follow);
      if (shot.name === "Switch Hit") {
        // Half pivot: hips open the other way, but the hands never change sockets (and the feet never cross).
        const pivot = { hy: -0.35, cy: -0.45, fy: -0.35, by: -0.5, bh: 0.4, fh: 0, lean: 0.4, hip: [0.06, 0.68, -0.06] as T3, ff: [0.46, -0.2] as [number, number], bf: [-0.34, -0.06] as [number, number] };
        return { load: { ...load, hy: -0.2, cy: -0.25 }, lag: { ...lag, ...pivot }, contact: { ...contact, ...pivot }, follow: { ...follow, ...pivot, cy: -0.3 }, finish: { ...finish, ...pivot, cy: -0.1 }, D: 0.3 };
      }
      return { load, lag, contact, follow, finish, D: 0.28 };
    }
    case "scoop": {
      const load = K({ g: [0.08, 0.98, 0.3], d: [0.25, -0.94, 0.2], hip: [0.02, 0.76, 0], hy: 0.55, cy: 0.6, lean: 0.4, ff: [0.3, -0.12], bf: [-0.3, 0.02], fy: 0.9 }, B);
      const contact = K({ g: [0.62, 0.6, 0.26], d: [0.6, -0.5, 0.6], hip: [0.02, 0.52, -0.2], hy: 0.9, cy: 1.0, lean: 0.7, ff: [0.3, -0.42], bf: [-0.4, -0.2], fy: 1.2, by: 1.15, bh: 1.15 }, load);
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

/** Shot-specific technique layered on the family swing: stride line, body opening, swing plane and finish. */
type Phase = "load" | "lag" | "contact" | "follow" | "finish";
const VARIANT: Partial<Record<ShotId, Partial<Record<Phase, Partial<Key>>>>> = {
  sdrive: { contact: { d: [-0.14, -0.99, 0.02], cy: 0.18, hy: 0.24 }, follow: { g: [0.6, 1.16, 0.27], d: [0.9, 0.43, 0.02], cy: 0.4, hy: 0.4 }, finish: { g: [0.34, 1.54, 0.22], d: [-0.3, 0.95, -0.1], cy: 0.55, hy: 0.55 } },
  offdrive: { contact: { ff: [0.66, 0.2], fy: 0.4, hy: 0.2, cy: 0.14 }, follow: { g: [0.55, 1.14, 0.36], d: [0.82, 0.4, 0.3], cy: 0.42, hy: 0.42 }, finish: { g: [0.3, 1.52, 0.24], cy: 0.68, hy: 0.6 } },
  coverdrive: { load: { cy: -0.4 }, contact: { ff: [0.62, 0.3], fy: 0.4, hy: 0.1, cy: 0.06 }, follow: { g: [0.48, 1.16, 0.44], d: [0.66, 0.36, 0.64], cy: 0.3, hy: 0.3 }, finish: { g: [0.24, 1.5, 0.32], d: [-0.4, 0.86, 0.1], cy: 0.55, hy: 0.45 } },
  xcover: { load: { cy: -0.45 }, contact: { ff: [0.55, 0.38], fy: 0.35, hy: 0.04, cy: -0.02 }, follow: { g: [0.42, 1.14, 0.48], d: [0.5, 0.32, 0.8], cy: 0.2, hy: 0.22 }, finish: { g: [0.22, 1.46, 0.36], d: [-0.3, 0.9, 0.3], cy: 0.4, hy: 0.38 } },
  squaredrive: { load: { cy: -0.5 }, contact: { ff: [0.42, 0.44], fy: 0.25, hy: -0.04, cy: -0.12, lean: 0.38 }, follow: { g: [0.3, 1.08, 0.5], d: [0.3, 0.2, 0.93], cy: 0.06, hy: 0.14 }, finish: { g: [0.18, 1.4, 0.4], d: [-0.3, 0.9, 0.34], cy: 0.25, hy: 0.28 } },
  ondrive: { load: { cy: -0.2 }, contact: { ff: [0.66, -0.02], fy: 0.95, hy: 0.52, cy: 0.46 }, follow: { g: [0.56, 1.14, 0.18], d: [0.86, 0.4, -0.3], cy: 0.8, hy: 0.75 }, finish: { g: [0.28, 1.5, 0.14], d: [-0.4, 0.82, -0.4], cy: 1.05, hy: 0.9 } },
  flick: { contact: { fy: 0.9, hy: 0.48, cy: 0.42 } },
  glance: { load: { g: [-0.12, 1.14, 0.25] }, contact: { lean: 0.34 }, follow: { g: [0.36, 0.96, 0.2], d: [0.1, -0.7, -0.7], cy: 0.35 }, finish: { g: [0.3, 1.08, 0.18], d: [0.2, -0.45, -0.87], cy: 0.5 } },
  loft: { load: { g: [-0.24, 1.42, 0.22] }, contact: { lean: 0.3 }, follow: { g: [0.54, 1.3, 0.28], d: [0.6, 0.8, 0.05], lean: 0.18 }, finish: { g: [0.2, 1.58, 0.2], d: [-0.8, 0.55, -0.2], lean: 0.08 } },
  insideout: { load: { cy: -0.45 }, contact: { ff: [0.58, 0.32], fy: 0.2, hy: 0.08, cy: 0.0, lean: 0.3 }, follow: { g: [0.42, 1.3, 0.44], d: [0.45, 0.78, 0.45], cy: 0.25 }, finish: { g: [0.18, 1.56, 0.32], d: [-0.55, 0.8, 0.2], cy: 0.45, lean: 0.1 } },
  hook: { load: { g: [-0.22, 1.46, 0.18] }, contact: { lean: 0.08, hy: 0.85, cy: 0.9 }, finish: { g: [0.0, 1.52, 0.1], cy: 1.45, hy: 1.3 } },
  uppercut: { contact: { lean: 0.12 }, follow: { g: [-0.1, 1.4, 0.4], d: [-0.3, 0.6, 0.74] }, finish: { g: [-0.04, 1.52, 0.3], d: [0.2, 0.96, 0.2], lean: 0.1 } },
  latecut: { follow: { g: [-0.2, 0.92, 0.42], d: [-0.3, -0.7, 0.65] }, finish: { g: [-0.12, 0.94, 0.4], d: [0.1, -0.6, 0.8], cy: 0.0 } },
  paddle: { follow: { g: [0.38, 0.72, 0.24], d: [0.65, -0.1, -0.75], hy: 0.5, cy: 0.55 }, finish: { g: [0.3, 0.82, 0.14], d: [0.3, 0.3, -0.9], hy: 0.55, cy: 0.65 } },
  slogsweep: { load: { g: [-0.18, 1.22, 0.22] }, follow: { g: [0.34, 1.1, 0.16], d: [0.6, 0.65, -0.46] }, finish: { g: [0.08, 1.4, 0.06], d: [-0.55, 0.6, -0.58] } },
  ramp: { load: { g: [0.0, 1.15, 0.28] }, follow: { g: [0.2, 1.38, 0.2], d: [0.2, 0.9, -0.4] } },
  block: {
    load: { g: [-0.06, 1.05, 0.28], d: [-0.42, -0.6, 0.1], ff: [0.34, 0.06], bf: [-0.24, 0.02] },
    lag: { g: [0.1, 0.96, 0.29], d: [-0.3, -0.94, 0.05], ff: [0.34, 0.06], hip: [0.02, 0.8, 0] },
    contact: { g: [0.22, 0.86, 0.29], d: [-0.12, -0.99, 0.02], hip: [0.06, 0.78, 0.02], ff: [0.36, 0.06], lean: 0.42, bh: 0.1 },
    follow: { g: [0.23, 0.85, 0.29], d: [-0.1, -0.99, 0.02], hip: [0.06, 0.78, 0.02], ff: [0.36, 0.06], lean: 0.42, bh: 0.1 },
    finish: { g: [0.23, 0.85, 0.29], d: [-0.1, -0.99, 0.02], hip: [0.06, 0.78, 0.02], ff: [0.36, 0.06], lean: 0.42, bh: 0.1 },
  },
};

/** Keys for one shot: the family swing with its variant layered on. */
function shotKeys(id: ShotId, lofted: boolean): SwingKeys {
  const k = keysFor(SHOTS[id], lofted), v = VARIANT[id];
  if (!v) return k;
  const out = { ...k };
  // body and feet set at contact carry through the later phases unless a phase overrides them
  const carry: Partial<Key> = {};
  if (v.contact) for (const f of ["ff", "bf", "fy", "by"] as const) if (v.contact[f] !== undefined) (carry as Record<string, unknown>)[f] = v.contact[f];
  for (const ph of ["load", "lag", "contact", "follow", "finish"] as const) {
    const late = ph === "follow" || ph === "finish";
    out[ph] = { ...k[ph], ...(late ? carry : {}), ...v[ph] };
  }
  return out;
}

const tri = (a: T3) => V(a[0], a[1], a[2]);

export interface SwingPlan {
  shot: Shot; id: ShotId; s: number; D: number;
  times: number[];
  keys: Key[];
  grip: { t: number; v: THREE.Vector3 }[];
  face: THREE.Vector3; // batter coords, face normal at contact
  lofted: boolean;
  /** feet where the batter actually stood when the shot was triggered (batter coords) */
  from?: { ff: [number, number]; bf: [number, number]; fy: number; by: number };
}

export const SHOT_DURATION = (id: ShotId) => shotKeys(id, false).D;

/**
 * Plan a swing that brings the sweet spot to `ball` (batter coords) at time D with blade normal `face`.
 * `fromKey` is the backlift state the swing starts from.
 */
export function planSwing(id: ShotId, s: number, ball: THREE.Vector3 | null, face: THREE.Vector3, advance = 0): SwingPlan {
  const shot = SHOTS[id];
  const lofted = shot.el > 20;
  const k = shotKeys(id, lofted);
  const keys = [BACKLIFT, k.load, k.lag, k.contact, k.follow, k.finish, k.finish].map((x) => ({ ...x, g: [...x.g] as T3, d: [...x.d] as T3, hip: [...x.hip] as T3, ff: [...x.ff] as [number, number], bf: [...x.bf] as [number, number] }));
  // Outside impact the hands stay in the space the arms can actually work in: in front of the chest, never
  // wrapped behind it. (A real follow-through gets further round by turning the chest, which these keys already do.)
  for (const i of [1, 4, 5, 6]) keys[i].g = handSpace(keys[i]);
  const D = k.D;
  const times = [0, D * 0.42, D * 0.74, D, D + 0.17, D + 0.46, D + 1.4];
  if (ball && (shot.fam === "scoop" || id === "switch")) {
    const g = ball.clone().addScaledVector(tri(keys[3].d).normalize(), -0.66);
    keys[3].g = [g.x, g.y, g.z];
  }
  const c = keys[3];
  const tune = SWING_TUNING[id];
  let dirC = tri(c.d).normalize();
  if (ball && shot.fam !== "leave" && shot.fam !== "duck" && shot.fam !== "scoop" && id !== "switch") {
    // head over the ball: shift the stride / weight toward the true contact point
    const nominal = tri(c.g).addScaledVector(dirC, 0.66);
    const dw = clamp(ball.x - nominal.x, shot.foot === "front" ? -0.45 : -0.35, shot.foot === "front" ? 0.45 : 0.4);
    const df = clamp(ball.z - nominal.z, -0.4, 0.4);
    for (let i = 2; i < keys.length; i++) {
      const key = keys[i];
      // after impact the hands travel only as far as the hips do, so they stay where the arms can work
      key.g[0] += dw * (i < 4 ? 0.85 : 0.5); key.g[2] += df * (i < 4 ? 0.25 : 0.2);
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
  // per-shot adjustments found by scripts/tune-swings (hands, blade line and blade roll away from impact)
  if (tune) {
    TUNED_KEYS.forEach((i, n) => {
      const v = tune.slice(n * 7, n * 7 + 7);
      for (const k of i === 5 ? [5, 6] : [i]) {
        const key = keys[k];
        key.g = [key.g[0] + v[0], key.g[1] + v[1], key.g[2] + v[2]];
        const d = V(key.d[0], key.d[1], key.d[2]).normalize().add(V(v[3], v[4], v[5])).normalize();
        key.d = [d.x, d.y, d.z];
        key.roll = v[6];
      }
    });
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
  };
}

function handSpace(k: Key): T3 {
  const fw = Math.sin(k.cy), ff = Math.cos(k.cy); // chest forward; lead-shoulder direction is (ff, -fw)
  const rw = k.g[0] - k.hip[0], rf = k.g[2] - k.hip[2];
  const depth = Math.max(rw * fw + rf * ff, 0.34);
  const across = clamp(rw * ff - rf * fw, -0.24, 0.24);
  return [k.hip[0] + fw * depth + ff * across, clamp(k.g[1], k.hip[1] - 0.1, k.hip[1] + 0.6), k.hip[2] + ff * depth - fw * across];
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
    const liftF = Math.sin(Math.PI * t) * Math.min(0.09, Math.hypot(a.ff[0] - b.ff[0], a.ff[1] - b.ff[1]) * 0.7);
    const liftB = Math.sin(Math.PI * t) * Math.min(0.07, Math.hypot(a.bf[0] - b.bf[0], a.bf[1] - b.bf[1]) * 0.7);
    front.set(s * lerp(a.ff[0], b.ff[0], t), 0.09 + liftF, lerp(a.ff[1], b.ff[1], t));
    back.set(s * lerp(a.bf[0], b.bf[0], t), 0.09 + liftB, lerp(a.bf[1], b.bf[1], t));
    const fy = s * lerp(a.fy, b.fy, t), by = s * lerp(a.by, b.by, t);
    const fh = lerp(a.fh, b.fh, t), bh = lerp(a.bh, b.bh, t);
    if (s > 0) { p.yawL = fy; p.yawR = by; p.heelL = fh; p.heelR = bh; }
    else { p.yawR = fy; p.yawL = by; p.heelR = fh; p.heelL = bh; }
  }
}

/** Torso-relative elbow poles: [outward, up at low hands, up at high hands, forward]. */
export const ELBOW_POLE = { top: [0.75, -0.35, 0.2, 0.5], bottom: [0.6, -0.85, -0.5, -0.25] };
const OPEN_FACE = V(1, 0.3, 0.3).normalize();

/** Hands, elbows and knees common to every batting pose. */
function dress(p: Pose, s: number, grip: THREE.Vector3, dir: THREE.Vector3, face: THREE.Vector3, high: number, kneel: number, faceLock: number) {
  p.bat.set(s * grip.x, grip.y, grip.z);
  p.batDir.set(s * dir.x, dir.y, dir.z).normalize();
  p.batFace.set(s * face.x, face.y, face.z).normalize();
  p.onBat = 1;
  p.glove = 1;
  p.carry = 0;
  p.top = s; // the top hand is the lead hand for the whole innings, whatever the shot
  p.faceLock = faceLock;
  // front (top-hand) elbow leads high; back elbow stays tucked. Poles live in the torso's frame.
  const T = ELBOW_POLE.top, Bm = ELBOW_POLE.bottom;
  const topE = s > 0 ? p.elbL : p.elbR, botE = s > 0 ? p.elbR : p.elbL;
  topE.set(s * T[0], lerp(T[1], T[2], high), T[3]);
  botE.set(-s * Bm[0], lerp(Bm[1], Bm[2], high), Bm[3]);
  p.gripL.set(0, s > 0 ? 1 : -1, 0);
  p.gripR.set(0, s > 0 ? -1 : 1, 0);
  // knees track the toes; the back knee drops toward the turf when kneeling to sweep
  const fk = s > 0 ? p.kneeL : p.kneeR, bk = s > 0 ? p.kneeR : p.kneeL;
  const fy = s > 0 ? p.yawL : p.yawR, by = s > 0 ? p.yawR : p.yawL;
  // a long stride drives the front knee down the pitch (which also keeps the pad out of the line of the ball)
  const stride = clamp(((s > 0 ? p.footL.x : p.footR.x) * s - 0.28) * 3, 0, 1);
  fk.set(Math.sin(fy) + s * stride * 1.1, 0, Math.cos(fy) * (1 - stride * 0.35));
  bk.set(Math.sin(by), -kneel * 1.6, Math.cos(by));
}

/** Stance with idle breathing and bat tap; lift 0..1 raises into the backlift / trigger. */
export function stancePose(p: Pose, s: number, time: number, lift: number, style: number, look: THREE.Vector3) {
  const l = easeInOut(lift);
  const trig = smooth(range(lift, 0.25, 0.9));
  writeBody(p, s, STANCE, BACKLIFT, trig, "hip");
  writeBody(p, s, STANCE, BACKLIFT, trig, "chest");
  writeBody(p, s, STANCE, BACKLIFT, trig, "feet");
  const breathe = Math.sin(time * 2.3) * 0.006;
  // slow weight shift between the feet while waiting
  p.hip.x += s * Math.sin(time * 1.15) * 0.012 * (1 - l);
  p.hip.y += breathe - Math.sin(Math.PI * lift) * 0.015;
  p.lean += Math.sin(time * 2.3 + 1) * 0.008;
  // rhythmic tap of the toe in the crease
  const cyc = (time % 1.35) / 1.35;
  const wave = Math.sin(cyc * Math.PI * 4);
  const tap = (cyc < 0.5 ? wave * wave * (wave > 0 ? 1 : 0) : 0) * (1 - smooth(range(lift, 0, 0.15)));
  const blh = 1 + (style - 1) * 0.12; // high / mid / low backlift
  tg.set(lerp(STANCE.g[0], BACKLIFT.g[0], l), lerp(STANCE.g[1], 1.08 * blh, l), lerp(STANCE.g[2], BACKLIFT.g[2], l));
  tg.y += tap * 0.02;
  // swing the toe up through an arc beside the body rather than cutting straight across it
  td.fromArray(STANCE.d).lerp(tf.set(BACKLIFT.d[0], BACKLIFT.d[1] * blh, BACKLIFT.d[2]), l);
  td.x += tap * 0.05 - Math.sin(Math.PI * l) * 0.55;
  td.y += tap * 0.06;
  td.z += Math.sin(Math.PI * l) * 0.3;
  td.normalize();
  dress(p, s, tg, td, OPEN_FACE, l * 0.5, 0, 0);
  p.look.copy(look);
  p.headTilt = -s * 0.02;
}

/* ---- bat orientation path ---- */
const qKeys = Array.from({ length: 7 }, () => new THREE.Quaternion());
const kd = Array.from({ length: 7 }, () => V()), kf = Array.from({ length: 7 }, () => V());
const qOut = new THREE.Quaternion();

/**
 * Key orientations are derived by carrying the contact face through the swing plane (minimal rotation between
 * consecutive blade directions), so the bat never twists about its own axis unless the shot rolls the wrists.
 */
function orientationKeys(plan: SwingPlan) {
  const { keys, shot } = plan;
  for (let i = 0; i < 7; i++) kd[i].set(keys[i].d[0], keys[i].d[1], keys[i].d[2]).normalize();
  kf[3].copy(plan.face).addScaledVector(kd[3], -plan.face.dot(kd[3])).normalize();
  // Away from impact the face follows the grip: it looks along the line from the rear to the lead shoulder
  // (tipped up and out), which is where both wrists are comfortable. Only contact uses the planned shot face.
  for (const i of [0, 1, 2, 4, 5]) {
    const cy = keys[i].cy;
    kf[i].set(Math.cos(cy), 0.45, -Math.sin(cy) + 0.35);
    kf[i].addScaledVector(kd[i], -kf[i].dot(kd[i])).normalize();
    kf[i].applyAxisAngle(kd[i], keys[i].roll ?? 0);
  }
  if (shot.fam === "reverse" || plan.id === "switch") { kf[4].lerp(kf[3], 0.5).normalize(); }
  if (shot.fam === "flick" || shot.fam === "heli") {
    // wrists roll the face over after impact
    kf[4].applyAxisAngle(kd[4], 0.6);
    kf[5].applyAxisAngle(kd[5], 0.4);
  }
  kd[6].copy(kd[5]); kf[6].copy(kf[5]);
  for (let i = 0; i < 7; i++) batQuat(kd[i], kf[i], qKeys[i]);
  for (let i = 1; i < 7; i++) if (qKeys[i].dot(qKeys[i - 1]) < 0) qKeys[i].set(-qKeys[i].x, -qKeys[i].y, -qKeys[i].z, -qKeys[i].w);
}

/** C1-continuous spline through the sign-aligned key quaternions. */
function orientationAt(times: number[], t: number, out: THREE.Quaternion) {
  const n = qKeys.length;
  if (t <= times[0]) return out.copy(qKeys[0]);
  if (t >= times[n - 1]) return out.copy(qKeys[n - 1]);
  let i = 0;
  while (t > times[i + 1]) i++;
  const i0 = Math.max(0, i - 1), i2 = i + 1, i3 = Math.min(n - 1, i + 2);
  const h = times[i2] - times[i], u = (t - times[i]) / h, u2 = u * u, u3 = u2 * u;
  const a = qKeys[i0].toArray(), b = qKeys[i].toArray(), c = qKeys[i2].toArray(), d = qKeys[i3].toArray();
  const r = [0, 0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const m1 = ((c[k] - a[k]) / Math.max(1e-4, times[i2] - times[i0])) * h;
    const m2 = ((d[k] - b[k]) / Math.max(1e-4, times[i3] - times[i])) * h;
    r[k] = (2 * u3 - 3 * u2 + 1) * b[k] + (u3 - 2 * u2 + u) * m1 * 0.7 + (-2 * u3 + 3 * u2) * c[k] + (u3 - u2) * m2 * 0.7;
  }
  return out.fromArray(r).normalize();
}

/* ---- footwork: one lifted step per foot, then locked to the turf ---- */
export const STEP_WINDOW = { front: [0, 0.68], back: [0.05, 0.74] };
function footwork(p: Pose, plan: SwingPlan, t: number) {
  const { keys, times, s, D } = plan;
  const from = plan.from ?? keys[0];
  const c = keys[3];
  let i = 3;
  while (i < times.length - 2 && t > times[i + 1]) i++;
  const post = smooth(range(t, times[i], times[i + 1]));
  for (const front of [true, false]) {
    const a = front ? from.ff : from.bf, b = front ? c.ff : c.bf;
    const w = front ? STEP_WINDOW.front : STEP_WINDOW.back;
    const u = range(t, D * w[0], D * w[1]), su = smooth(u);
    const yaw0 = front ? from.fy : from.by, yawC = front ? c.fy : c.by;
    const dist = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const moves = dist > 0.025 || Math.abs(yaw0 - yawC) > 0.15;
    // a foot that does not step stays exactly where it is
    let wx = moves ? lerp(a[0], b[0], su) : a[0], wz = moves ? lerp(a[1], b[1], su) : a[1];
    let yaw = s * (moves ? lerp(yaw0, yawC, su) : yaw0);
    const lift = moves ? Math.sin(Math.PI * u) * clamp(dist * 0.4, 0.035, 0.09) : 0;
    const hk = front ? "fh" : "bh";
    let heel = lerp(keys[0][hk], c[hk], smooth(range(t, D * 0.4, D)));
    let x = s * wx;
    if (t > D) {
      heel = lerp(keys[i][hk], keys[i + 1][hk], post);
      if (!front) {
        // pivot on the ball of the foot: the toe stays put while the heel turns
        const turn = s * lerp(keys[i].by, keys[i + 1].by, post) - s * yawC;
        const now = yaw + clamp(turn, -0.8, 0.8);
        x += (Math.sin(yaw) - Math.sin(now)) * 0.13;
        wz += (Math.cos(yaw) - Math.cos(now)) * 0.13;
        yaw = now;
      }
    }
    heel = clamp(heel, 0, 1.15);
    const left = front === s > 0;
    (left ? p.footL : p.footR).set(x, 0.09 + lift, wz);
    if (left) { p.yawL = yaw; p.heelL = heel; }
    else { p.yawR = yaw; p.heelR = heel; }
  }
}

export type BatPhase = "Idle" | "Backlift" | "Downswing" | "Contact" | "Follow-through" | "Recovery";
/** The batting state machine: phase for a time within a swing. */
export function phaseAt(D: number, t: number): BatPhase {
  if (t < D * 0.34) return "Backlift";
  if (t < D - 0.03) return "Downswing";
  if (t < D + 0.05) return "Contact";
  if (t < D + 0.5) return "Follow-through";
  if (t < D + 1.8) return "Recovery";
  return "Idle";
}

/** Evaluate a planned swing at t seconds after the shot was triggered. */
export function swingPose(p: Pose, plan: SwingPlan, t: number, look: THREE.Vector3) {
  const { keys, times, s, D } = plan;
  const seg = (tt: number) => {
    let i = 0;
    while (i < times.length - 2 && tt > times[i + 1]) i++;
    const u = clamp((tt - times[i]) / (times[i + 1] - times[i]), 0, 1);
    return [keys[i], keys[i + 1], smooth(u)] as const;
  };
  // kinetic chain: feet plant first, hips lead, torso follows, hands arrive last
  const lead = (f: number) => t + D * f * (1 - smooth(range(t, D * 0.6, D)));
  const H = seg(lead(0.13)); writeBody(p, s, H[0], H[1], H[2], "hip");
  const C = seg(lead(0.05)); writeBody(p, s, C[0], C[1], C[2], "chest");
  footwork(p, plan, t);
  spline(plan.grip, t, tg);
  orientationKeys(plan);
  orientationAt(times, t, qOut);
  td.set(0, 1, 0).applyQuaternion(qOut);
  tf.set(0, 0, 1).applyQuaternion(qOut);
  const kneel = (plan.shot.fam === "sweep" || plan.shot.fam === "reverse" || plan.shot.fam === "scoop") && plan.id !== "switch" ? smooth(range(t, 0, D)) : 0;
  // a reverse sweep with a locked grip needs the blade to give a little to the wrists, even at impact
  const firm = plan.id === "reverse" ? 0.55 : 1;
  const lock = firm * smooth(range(t, D * 0.45, D * 0.92)) * (1 - smooth(range(t, D + 0.03, D + 0.16)));
  dress(p, s, tg, td, tf, smooth(range(tg.y, 0.95, 1.4)), kneel, lock);
  p.look.copy(look);
  // head stays still and over the ball until contact, then lifts to track
  p.headTilt = 0;
}

/** A half-way pose with the bat held out in front, so the return to guard never drags it through the body. */
const RECOVER: Key = { ...STANCE, g: [0.08, 1.0, 0.36], d: [0.12, -0.72, 0.68], hip: [0.02, 0.86, 0], cy: 0.25, hy: 0.15, lean: 0.24 };
const mid = newPose();
/**
 * Return from a finished swing to guard (k: 0..1). Upper body travels through RECOVER; the feet step back one at
 * a time and whichever foot is down stays locked.
 */
export function recoverPose(out: Pose, finish: Pose, guard: Pose, s: number, k: number) {
  writeBody(mid, s, RECOVER, RECOVER, 0, "hip");
  writeBody(mid, s, RECOVER, RECOVER, 0, "chest");
  writeBody(mid, s, RECOVER, RECOVER, 0, "feet");
  dress(mid, s, tg.fromArray(RECOVER.g), td.fromArray(RECOVER.d).normalize(), OPEN_FACE, 0, 0, 0);
  mid.look.copy(guard.look);
  mid.headTilt = 0;
  copyPose(out, finish);
  if (k < 0.5) mixPose(out, finish, mid, smooth(k * 2));
  else mixPose(out, mid, guard, smooth(k * 2 - 1));
  for (const L of [true, false]) {
    const first = L !== s > 0; // back foot first
    const u = first ? range(k, 0, 0.55) : range(k, 0.45, 1), e = smooth(u);
    const foot = L ? out.footL : out.footR;
    foot.lerpVectors(L ? finish.footL : finish.footR, L ? guard.footL : guard.footR, e);
    foot.y += Math.sin(Math.PI * u) * 0.07;
    if (L) { out.yawL = lerp(finish.yawL, guard.yawL, e); out.heelL = lerp(finish.heelL, guard.heelL, e); }
    else { out.yawR = lerp(finish.yawR, guard.yawR, e); out.heelR = lerp(finish.heelR, guard.heelR, e); }
  }
  return out;
}
/** seconds after contact at which the return to guard starts, and how long it takes */
export const RECOVERY = { at: 0.75, len: 0.9 };

const probePose = newPose();
const probeM = Array.from({ length: BONES }, () => new THREE.Matrix4());
const probeInfo: Solved = { head: V(), chest: V(), handL: V(), handR: V(), batPos: V(), batDir: V(), batFace: V() };
const over = (x: number) => (x > 0 ? x * x : 0);

/**
 * Fit the impact pose to this delivery. The blade face and the spot on it that meets the ball are fixed by the shot;
 * what is free is the angle of the handle within that face and how far the shoulders turn. Try them, solve the
 * real rig, and keep the pose that is easiest on the wrists and arms.
 */
export function fitImpact(plan: SwingPlan, target: THREE.Vector3) {
  if (plan.shot.fam === "scoop" && plan.id === "scoop") return;
  const { keys, D, s, shot } = plan;
  const face = V().copy(plan.face).normalize();
  const c = keys[3];
  const d0 = V(c.d[0], c.d[1], c.d[2]).normalize();
  const base = [2, 3, 4].map((i) => ({ cy: keys[i].cy, hy: keys[i].hy, hw: keys[i].hip[0], hf: keys[i].hip[2] }));
  const upright = shot.fam === "vertical" || shot.fam === "defence";
  let best = Infinity, bestD = d0.clone(), bestTurn = 0, bestShift = 0;
  const apply = (d: THREE.Vector3, turn: number, shift: number) => {
    [2, 3, 4].forEach((i, n) => {
      const w = [0.7, 1, 0.6][n];
      keys[i].cy = base[n].cy + turn * w;
      keys[i].hy = base[n].hy + turn * w * 0.5;
    });
    c.d = [d.x, d.y, d.z];
    const g = target.clone().addScaledVector(d, -0.66).addScaledVector(face, -0.048);
    c.g = [g.x, g.y, g.z];
    plan.grip[3].v.copy(g);
    // shift: move the body so the hands sit comfortably in front of the chest (planted feet limit how far)
    const cy = base[1].cy + turn;
    const sw = clamp(g.x - Math.sin(cy) * 0.42 - base[1].hw, -0.28, 0.28) * shift;
    const sf = clamp(g.z - Math.cos(cy) * 0.42 - base[1].hf, -0.28, 0.28) * shift;
    [2, 3, 4].forEach((i, n) => {
      keys[i].hip = [base[n].hw + sw, keys[i].hip[1], base[n].hf + sf];
    });
    const lag = keys[2];
    lag.g = [lerp(keys[1].g[0], g.x, 0.55), lerp(keys[1].g[1], g.y, 0.5), lerp(keys[1].g[2], g.z, 0.6)];
    plan.grip[2].v.set(...lag.g);
  };
  const look = V(s * 8, 1.6, 0.3), d = V();
  for (const shift of [0, 0.6, 1]) {
    for (const deg of [0, -20, 20, -40, 40, -60, 60, -85, 85, -110, 110, -140, 140]) {
      d.copy(d0).applyAxisAngle(face, (deg * Math.PI) / 180);
      if (upright && d.y > -0.55) continue;
      if (d.y > 0.55 || (shot.fam === "scoop" && d.x < -0.1)) continue;
      for (const turn of [0, -0.3, 0.3, -0.6, 0.6, -0.95, 0.95]) {
        apply(d, turn, shift);
        // prefer the authored pose unless another is clearly kinder
        let cost = (deg / 90) ** 2 * 0.25 + turn * turn * 0.2 + shift * 0.1 + over(c.g[1] > 1.7 ? c.g[1] - 1.7 : 0.45 - c.g[1]) * 20;
        for (const k of [0.6, 0.78, 0.92, 1, 1.25]) {
          if (cost >= best) break;
          swingPose(probePose, plan, D * k, look);
          solve(probePose, probeM, probeInfo);
          for (const a of probeInfo.arms!) cost += over(a.flex - 1) * 4 + over(Math.abs(a.dev) - 1.05) * 4 + over(a.reach - 0.95) * 60;
          // the blade has to still be where the ball is
          if (k === 1) cost += probeInfo.batPos.distanceToSquared(probePose.bat) * 25;
        }
        if (cost < best) { best = cost; bestD = d.clone(); bestTurn = turn; bestShift = shift; }
      }
      // stop early once a pose is comfortable; keep looking wider for awkward deliveries
      if (best < 0.05 || (Math.abs(deg) >= 85 && best < 0.5)) break;
    }
    if (best < 0.5) break;
  }
  apply(bestD, bestTurn, bestShift);
}
