/** Bowler, keeper, fielder, runner and umpire biomechanics. All coordinates are character-local (+z forward, +x left). */
import * as THREE from "three";
import { V, clamp, lerp, smooth, range, easeOutCubic, easeInOut } from "../math";
import { newPose, copyPose, mixPose, type Pose } from "../players/rig";

const t1 = V(), t2 = V();

export function neutral(p: Pose) {
  p.hip.set(0, 0.94, 0);
  p.hipYaw = p.chestYaw = p.side = p.headTilt = 0;
  p.lean = 0.06;
  p.footL.set(0.13, 0.09, 0); p.footR.set(-0.13, 0.09, 0);
  p.yawL = 0.16; p.yawR = -0.16; p.heelL = p.heelR = 0;
  p.kneeL.set(0.12, 0, 1); p.kneeR.set(-0.12, 0, 1);
  p.handL.set(0.27, 0.87, 0.04); p.handR.set(-0.27, 0.87, 0.04);
  p.elbL.set(0.35, 0, -1); p.elbR.set(-0.35, 0, -1);
  p.gripL.set(0, 0, 1); p.gripR.set(0, 0, 1);
  p.onBat = 0;
  return p;
}

/** Stance phase has feet moving exactly at ground speed, so nothing skates. */
export function cycleLength(speed: number) {
  return lerp(0.9, 2.7, clamp((speed - 1) / 6, 0, 1));
}
function footCycle(u: number, stride: number, lift: number, out: { z: number; y: number; h: number }) {
  u = ((u % 1) + 1) % 1;
  const duty = 0.4;
  if (u < duty) {
    const k = u / duty;
    out.z = lerp(stride, -stride, k); out.y = 0; out.h = smooth(range(k, 0.6, 1)) * 0.6;
  } else {
    const k = (u - duty) / (1 - duty);
    out.z = lerp(-stride, stride, smooth(k)); out.y = Math.sin(Math.PI * k) * lift; out.h = 0.6 + Math.sin(Math.PI * k) * 0.5 - k * 0.6;
  }
}
const fc = { z: 0, y: 0, h: 0 };

/** phase = distance travelled / cycleLength(speed) */
export function runPose(p: Pose, phase: number, speed: number) {
  neutral(p);
  const k = clamp(speed / 7, 0, 1);
  const stride = cycleLength(speed) * 0.2;
  for (const s of [1, -1]) {
    footCycle(phase + (s > 0 ? 0 : 0.5), stride, 0.1 + 0.36 * k, fc);
    (s > 0 ? p.footL : p.footR).set(0.1 * s, 0.09 + fc.y, fc.z);
    if (s > 0) { p.heelL = fc.h; p.yawL = 0; } else { p.heelR = fc.h; p.yawR = 0; }
    const swing = -Math.sin((phase + (s > 0 ? 0 : 0.5)) * Math.PI * 2 + 0.9);
    (s > 0 ? p.handL : p.handR).set(0.27 * s - swing * 0.04 * s, 1.0 + 0.16 * k + swing * 0.14 * k, swing * (0.18 + 0.2 * k) + 0.08);
    (s > 0 ? p.elbL : p.elbR).set(0.4 * s, -0.2, -1);
  }
  p.hip.y = 0.93 - 0.05 * k + Math.abs(Math.sin(phase * Math.PI * 2)) * 0.05 * k;
  p.lean = 0.08 + 0.2 * k;
  p.chestYaw = Math.sin(phase * Math.PI * 2) * 0.18 * k;
  p.hipYaw = -p.chestYaw * 0.5;
  return p;
}

export function idlePose(p: Pose, time: number, seed = 0) {
  neutral(p);
  const b = Math.sin(time * 1.9 + seed);
  p.hip.y = 0.942 + b * 0.004;
  p.hip.x = Math.sin(time * 0.43 + seed * 3) * 0.03;
  p.lean = 0.05 + b * 0.008;
  return p;
}

/** Ready position with split-step hop (hop 0..1 around release). */
export function readyPose(p: Pose, crouch: number, hop: number) {
  neutral(p);
  const h = Math.sin(Math.PI * clamp(hop, 0, 1));
  p.hip.set(0, 0.94 - 0.2 * crouch + h * 0.07, -0.02);
  p.lean = 0.06 + 0.4 * crouch;
  const w = 0.14 + 0.13 * crouch;
  p.footL.set(w, 0.09 + h * 0.07, 0); p.footR.set(-w, 0.09 + h * 0.07, 0);
  p.handL.set(0.2, lerp(0.87, 0.66, crouch), lerp(0.04, 0.42, crouch)); p.handR.set(-0.2, lerp(0.87, 0.66, crouch), lerp(0.04, 0.42, crouch));
  p.elbL.set(1, 0, -0.4); p.elbR.set(-1, 0, -0.4);
  return p;
}

/** Deep keeper crouch -> bounce step -> take. rise: 0 crouched, 1 up. take: local glove target. */
export function keeperPose(p: Pose, rise: number, take: THREE.Vector3 | null, takeAmt: number, shift: number, shufflePhase: number) {
  neutral(p);
  const r = easeInOut(rise);
  p.hip.set(shift, lerp(0.46, 0.8, r), lerp(-0.16, -0.04, r));
  p.lean = lerp(0.62, 0.42, r);
  const w = lerp(0.24, 0.3, r);
  const sh = Math.sin(shufflePhase * Math.PI * 2);
  p.footL.set(shift + w, 0.09 + Math.max(0, sh) * 0.08, 0.02); p.footR.set(shift - w, 0.09 + Math.max(0, -sh) * 0.08, 0.02);
  p.heelL = p.heelR = lerp(0.55, 0.1, r);
  p.yawL = 0.3; p.yawR = -0.3;
  p.kneeL.set(0.75, 0, 1); p.kneeR.set(-0.75, 0, 1);
  p.handL.set(shift + 0.09, lerp(0.34, 0.66, r), 0.42); p.handR.set(shift - 0.09, lerp(0.34, 0.66, r), 0.42);
  if (take && takeAmt > 0) {
    t1.copy(take); t1.x += 0.07;
    t2.copy(take); t2.x -= 0.07;
    p.handL.lerp(t1, takeAmt); p.handR.lerp(t2, takeAmt);
    p.hip.y = lerp(p.hip.y, clamp(take.y - 0.1, 0.45, 0.93), takeAmt * 0.7);
    p.hip.x = lerp(p.hip.x, take.x * 0.55, takeAmt * 0.8);
  }
  p.gripL.set(1, 0, 0); p.gripR.set(-1, 0, 0);
  p.elbL.set(1, -0.4, -0.2); p.elbR.set(-1, -0.4, -0.2);
  return p;
}

/** Full-length dive toward local x direction d (+1 = left). u: 0..1 flight, then roll to feet after 1. */
const dive = newPose(), stand = newPose();
export function divePose(p: Pose, u: number, d: number, high: number) {
  const k = easeOutCubic(range(u, 0, 0.55));
  neutral(dive);
  const hy = lerp(0.62, 0.34, smooth(range(u, 0.5, 1))) + Math.sin(Math.PI * range(u, 0, 1)) * high * 0.5;
  dive.hip.set(d * 0.55 * k, hy, 0);
  dive.side = -d * 1.38 * k;
  dive.lean = 0.12;
  dive.footL.set(dive.hip.x - d * 0.78 + 0.1, lerp(0.09, 0.3, k), -0.05);
  dive.footR.set(dive.hip.x - d * 0.82 - 0.1, lerp(0.09, 0.18, k), 0.08);
  dive.heelL = dive.heelR = 0.8 * k;
  dive.handL.set(dive.hip.x + d * 1.15 + 0.06, hy + 0.12 + high * 0.3, 0.2);
  dive.handR.set(dive.hip.x + d * 1.15 - 0.06, hy + 0.04 + high * 0.3, 0.26);
  dive.elbL.set(0, -0.3, -1); dive.elbR.set(0, -0.3, -1);
  const rec = range(u, 1.35, 2.1);
  if (rec > 0) {
    readyPose(stand, 0.25, 0);
    stand.hip.x += dive.hip.x; stand.footL.x += dive.hip.x; stand.footR.x += dive.hip.x; stand.handL.x += dive.hip.x; stand.handR.x += dive.hip.x;
    return mixPose(p, dive, stand, easeInOut(rec));
  }
  return copyPose(p, dive);
}

export function slidePose(p: Pose, u: number) {
  neutral(p);
  const k = smooth(range(u, 0, 0.35)) * (1 - smooth(range(u, 1.1, 1.6)));
  p.hip.set(0, lerp(0.9, 0.3, k), -0.1 * k);
  p.lean = lerp(0.2, -0.5, k);
  p.side = 0.35 * k;
  p.footL.set(0.12, 0.09 + 0.05 * k, 0.72 * k); p.footR.set(-0.3 * k - 0.1, 0.09, 0.15 * k);
  p.heelL = -0.4 * k;
  p.handL.set(0.45, lerp(0.9, 0.15, k), -0.25 * k); p.handR.set(-0.25, lerp(0.9, 0.5, k), lerp(0.04, 0.5, k));
  return p;
}

export function pickupPose(p: Pose, k: number) {
  neutral(p);
  const s = smooth(k);
  p.hip.set(0, lerp(0.92, 0.6, s), -0.08 * s);
  p.lean = lerp(0.1, 1.05, s);
  p.footL.set(0.16, 0.09, 0.3 * s); p.footR.set(-0.18, 0.09, -0.3 * s);
  p.heelR = 0.8 * s;
  p.handR.set(-0.08, lerp(0.87, 0.1, s), lerp(0.05, 0.55, s));
  p.handL.set(0.28, lerp(0.87, 0.6, s), 0.25 * s);
  return p;
}

/** Crow-hop overarm throw: u 0..1, release at 0.55. Right-handed. */
export function throwPose(p: Pose, u: number) {
  neutral(p);
  const load = smooth(range(u, 0, 0.35)), whip = smooth(range(u, 0.38, 0.62)), fol = smooth(range(u, 0.62, 1));
  p.hip.set(0, 0.9 + Math.sin(Math.PI * range(u, 0, 0.35)) * 0.14 - 0.08 * whip, lerp(-0.12 * load, 0.2, whip));
  p.hipYaw = lerp(-1.0 * load, 0.25, whip);
  p.chestYaw = lerp(-1.3 * load, 0.6, smooth(range(u, 0.42, 0.66)));
  p.lean = lerp(-0.1, 0.45, whip);
  p.footL.set(0.14, 0.09 + Math.sin(Math.PI * range(u, 0.1, 0.4)) * 0.18, lerp(0.1, 0.55, load));
  p.footR.set(-0.14, 0.09 + Math.sin(Math.PI * fol) * 0.2, lerp(-0.1, -0.45, load) + fol * 0.4);
  p.yawL = lerp(-0.5, 0.1, whip); p.yawR = lerp(-1.2, -0.2, whip);
  const sx = -0.2;
  if (u < 0.38) p.handR.set(lerp(-0.2, sx - 0.25, load), lerp(1.1, 1.55, load), lerp(0.2, -0.45, load));
  else if (fol <= 0) p.handR.set(lerp(sx - 0.25, sx - 0.02, whip), 1.55 + Math.sin(Math.PI * whip) * 0.35, lerp(-0.45, 0.6, whip));
  else p.handR.set(lerp(sx - 0.02, 0.25, fol), lerp(1.55, 0.7, fol), lerp(0.6, 0.35, fol));
  p.handL.set(lerp(0.3, 0.25, whip), lerp(1.45, 0.95, whip), lerp(0.55 * load, 0.1, whip));
  p.elbR.set(-1, -0.2, -0.5);
  return p;
}

export function catchPose(p: Pose, target: THREE.Vector3, k: number) {
  readyPose(p, 0.3, 0);
  const s = smooth(k);
  t1.copy(target); t1.x += 0.05; t2.copy(target); t2.x -= 0.05;
  p.handL.lerp(t1, s); p.handR.lerp(t2, s);
  p.hip.y = lerp(p.hip.y, clamp(target.y - 0.35, 0.55, 0.96), s);
  p.lean = lerp(p.lean, target.y > 1.7 ? -0.12 : target.y < 0.6 ? 0.8 : 0.2, s);
  return p;
}

export type Emote = "fistpump" | "facepalm" | "headshake" | "cheer" | "batraise" | "applaud";
export function emotePose(p: Pose, e: Emote, t: number, s: number) {
  idlePose(p, t);
  const k = smooth(range(t, 0, 0.35));
  if (e === "fistpump") {
    const pump = Math.max(0, Math.sin(t * 9)) * 0.16;
    p.handR.lerp(t1.set(-0.3, 1.42 + pump, 0.32), k);
    p.elbR.set(-0.6, -1, 0);
    p.lean = 0.12;
  } else if (e === "facepalm") {
    p.handR.lerp(t1.set(-0.05, 1.68, 0.2), k);
    p.elbR.set(-0.8, -0.8, 0.3);
    p.lean = lerp(0.06, 0.3, k);
    p.look.set(0, 0.4, 2);
  } else if (e === "headshake") {
    p.look.set(Math.sin(t * 7) * 1.4, 1.1, 2);
    p.lean = lerp(0.06, 0.2, k);
    p.handL.set(0.3, 0.96, 0.02); p.handR.set(-0.3, 0.96, 0.02);
  } else if (e === "cheer") {
    const j = Math.abs(Math.sin(t * 6)) * 0.14;
    p.hip.y += j; p.footL.y += j; p.footR.y += j;
    p.handL.lerp(t1.set(0.42, 2.0, 0.1), k); p.handR.lerp(t2.set(-0.42, 2.0, 0.1), k);
  } else if (e === "batraise") {
    const hi = s > 0 ? p.handR : p.handL;
    hi.lerp(t1.set(-0.3 * s, 2.0, 0.12), k);
    (s > 0 ? p.elbR : p.elbL).set(-s, 0, -0.3);
    p.bat.set(-0.3 * s, 2.0, 0.12);
    p.batDir.set(-0.1 * s, 0.98, 0.15);
    p.look.set(0, 2.4, 6);
  } else if (e === "applaud") {
    const c = 0.03 + Math.abs(Math.sin(t * 8)) * 0.09;
    p.handL.lerp(t1.set(c, 1.25, 0.38), k); p.handR.lerp(t2.set(-c, 1.25, 0.38), k);
  }
  return p;
}

export type Signal = "idle" | "six" | "four" | "out" | "wide" | "noball" | "freehit" | "review" | "deadball" | "bye" | "legbye";
export function umpirePose(p: Pose, sig: Signal, t: number, sidestep: number) {
  idlePose(p, t, 2);
  p.hip.x += sidestep;
  p.footL.x += sidestep; p.footR.x += sidestep; p.handL.x += sidestep; p.handR.x += sidestep;
  p.handL.set(sidestep + 0.06, 0.92, -0.2); p.handR.set(sidestep - 0.06, 0.92, -0.2);
  p.elbL.set(1, 0, -0.4); p.elbR.set(-1, 0, -0.4);
  const k = smooth(range(t, 0, 0.4));
  const L = (x: number, y: number, z: number) => p.handL.lerp(t1.set(sidestep + x, y, z), k);
  const R = (x: number, y: number, z: number) => p.handR.lerp(t2.set(sidestep + x, y, z), k);
  switch (sig) {
    case "six": L(0.3, 2.08, 0.05); R(-0.3, 2.08, 0.05); break;
    case "four": R(-0.2 + Math.sin(t * 7) * 0.4, 1.22, 0.45); break;
    case "out": R(-0.24, 2.05, 0.18); break;
    case "wide": L(0.82, 1.45, 0); R(-0.82, 1.45, 0); break;
    case "noball": R(-0.82, 1.45, 0); break;
    case "freehit": R(-0.22 + Math.cos(t * 9) * 0.14, 2.02, 0.1 + Math.sin(t * 9) * 0.14); break;
    case "review": {
      const c = (t * 1.4) % 1;
      const x = c < 0.25 ? c * 4 : c < 0.5 ? 1 : c < 0.75 ? (0.75 - c) * 4 : 0;
      const y = c < 0.25 ? 1 : c < 0.5 ? (0.5 - c) * 4 : c < 0.75 ? 0 : (c - 0.75) * 4;
      R(-0.05 - x * 0.3, 1.2 + y * 0.3, 0.45); L(0.05 + x * 0.3, 1.2 + y * 0.3, 0.45);
      break;
    }
    case "bye": L(0.3, 2.05, 0.05); break;
    case "legbye": R(-0.14, 0.72, 0.28); break;
    case "deadball": L(0.05, 0.85, 0.3); R(-0.05, 0.85, 0.3); break;
    default: break;
  }
  return p;
}

/**
 * Bowling action. t = seconds relative to release. d = distance to the release point along the run (negative before).
 * arm: -1 right arm, +1 left arm. Returns forward offset of the root relative to the release mark.
 */
export interface BowlStyle { pace: boolean; arm: number; runSpeed: number; runTime: number }
export function bowlerOffset(st: BowlStyle, t: number) {
  const v = st.runSpeed;
  const g = st.pace ? 0.5 : 0.36; // gather duration
  const vg = v * 0.72;
  if (t < -g) {
    // accelerate from a walk over the run-up
    const T = st.runTime - g, x = clamp(t + st.runTime, 0, T);
    const v0 = v * 0.35;
    const total = (v0 + v) * 0.5 * T;
    return -vg * g - total + v0 * x + (0.5 * (v - v0) * x * x) / T;
  }
  if (t < 0) return vg * t;
  const u = Math.min(t, 1.0);
  return vg * u - vg * u * u * 0.48;
}

export function bowlerPose(p: Pose, st: BowlStyle, t: number, fatigue: number) {
  const g = st.pace ? 0.5 : 0.36;
  const a = st.arm; // bowling side x sign
  if (t < -st.runTime) return idlePose(p, t);
  const off = bowlerOffset(st, t);
  if (t < -g) {
    const speed = lerp(st.runSpeed * 0.35, st.runSpeed, range(t, -st.runTime, -g));
    const phase = (off - bowlerOffset(st, -g)) / cycleLength(st.runSpeed * 0.75);
    runPose(p, phase, speed);
    p.lean += fatigue * 0.1;
    // ball carried in the bowling hand near the chin
    const m = smooth(range(t, -g - 0.35, -g));
    (a < 0 ? p.handR : p.handL).lerp(t1.set(0.06 * a, 1.36, 0.28), m);
    return p;
  }
  neutral(p);
  const u = range(t, -g, 0);
  const hop = Math.sin(Math.PI * range(t, -g, -g * 0.45)) * (st.pace ? 0.2 : 0.09);
  // foot plants in ground coordinates -> converted to local so the braced leg never slides
  const vg = st.runSpeed * 0.72;
  const backPlant = -vg * g * 0.42, frontPlant = st.pace ? 0.62 : 0.42;
  const front = a < 0 ? p.footL : p.footR, back = a < 0 ? p.footR : p.footL;
  // back foot
  const bl = smooth(range(t, -g, -g * 0.45));
  const bLocal = t < -g * 0.45 ? lerp(-0.45, backPlant - bowlerOffset(st, -g * 0.45), bl) : backPlant - off;
  const bLift = t < -g * 0.45 ? hop * 1.4 : smooth(range(t, -0.04, 0.35)) * Math.sin(Math.PI * range(t, -0.04, 0.6)) * 0.42;
  const bZ = t < 0.02 ? bLocal : lerp(backPlant - bowlerOffset(st, 0.02), 0.55, smooth(range(t, 0.02, 0.55)));
  back.set(0.12 * a, 0.09 + Math.max(0, bLift), bZ);
  // front foot
  const fl = smooth(range(t, -g * 0.5, -g * 0.2));
  const fZ = t < -g * 0.2 ? lerp(0.0, frontPlant - bowlerOffset(st, -g * 0.2), fl) : t < 0.3 ? frontPlant - off : lerp(frontPlant - bowlerOffset(st, 0.3), -0.25, smooth(range(t, 0.3, 0.75)));
  const fLift = t < -g * 0.2 ? Math.sin(Math.PI * range(t, -g, -g * 0.2)) * (st.pace ? 0.55 : 0.34) : Math.sin(Math.PI * range(t, 0.3, 0.75)) * 0.2;
  front.set(-0.04 * a, 0.09 + fLift, fZ);
  const yawB = -a * -1.1 * smooth(range(t, -g, -g * 0.5)) * (1 - smooth(range(t, -0.05, 0.3)));
  if (a < 0) { p.yawR = yawB; p.yawL = 0; p.heelR = smooth(range(t, -0.14, 0.0)) * 0.9; }
  else { p.yawL = yawB; p.yawR = 0; p.heelL = smooth(range(t, -0.14, 0.0)) * 0.9; }
  // hips lead shoulders: X-factor
  const coil = smooth(range(t, -g, -g * 0.45));
  const hipU = smooth(range(t, -g * 0.3, -0.04)), chU = smooth(range(t, -g * 0.18, 0.06));
  const sideOn = a * (st.pace ? 1.15 : 1.0);
  p.hipYaw = lerp(sideOn * coil * 0.8, -a * 0.2, hipU);
  p.chestYaw = lerp(sideOn * coil, -a * 0.75, chU);
  const fol = smooth(range(t, 0.0, 0.32)), rec = smooth(range(t, 0.45, 0.95));
  p.lean = lerp(lerp(-0.18 * coil, 0.28, smooth(range(t, -0.14, 0))), 0.95, fol) * (1 - rec * 0.65) + rec * fatigue * 0.3;
  p.side = a * 0.38 * smooth(range(t, -0.2, -0.02)) * (1 - fol);
  p.hip.set(0, 0.92 + hop - 0.07 * smooth(range(t, -g * 0.45, -g * 0.2)) + 0.05 * smooth(range(t, -0.14, 0)) - 0.14 * fol * (1 - rec), 0);
  // bowling arm: full legal rotation, angle from vertical toward the batter
  const S = t2.set(0.2 * a, p.hip.y + 0.5, Math.sin(p.lean) * 0.45);
  const keys: [number, number][] = [[-g, 2.6], [-g * 0.55, 3.0], [-0.2, -2.35], [-0.09, -1.4], [0, 0.12], [0.09, 1.55], [0.24, 2.6], [0.45, 2.9]];
  let th = keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    if (t >= keys[i][0]) {
      const k = range(t, keys[i][0], keys[i + 1][0]);
      let d = keys[i + 1][1] - keys[i][1];
      if (d < -Math.PI) d += Math.PI * 2;
      th = keys[i][1] + d * k;
    }
  }
  const reach = 0.64;
  const armHand = a < 0 ? p.handR : p.handL, otherHand = a < 0 ? p.handL : p.handR;
  armHand.set(S.x + a * 0.06 - a * 0.42 * smooth(range(t, 0.06, 0.3)), S.y + Math.cos(th) * reach, S.z + Math.sin(th) * reach);
  armHand.lerp(t1.set(0.06 * a, p.hip.y + 0.45, 0.3), 1 - smooth(range(t, -g * 0.75, -g * 0.4)));
  if (rec > 0) armHand.lerp(t1.set(-a * 0.1, p.hip.y - 0.05, 0.3), rec);
  // front arm reaches for the sky then tucks
  const up = smooth(range(t, -g * 0.8, -g * 0.3)), tuck = smooth(range(t, -0.14, 0.06));
  otherHand.set(-0.16 * a, p.hip.y + 0.45, 0.3);
  otherHand.lerp(t1.set(-0.18 * a, p.hip.y + 1.06, 0.3), up * (1 - tuck));
  otherHand.lerp(t1.set(-0.32 * a, p.hip.y + 0.12, -0.12), tuck * (1 - rec));
  (a < 0 ? p.elbR : p.elbL).set(a, -0.1, -0.35);
  (a < 0 ? p.elbL : p.elbR).set(-a, -0.4, -0.4);
  if (u < 1) p.lean += fatigue * 0.05;
  return p;
}
