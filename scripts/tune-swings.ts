/** Offline search for per-shot key adjustments that keep wrists, arms and blade inside limits. */
import * as THREE from "three";
import { newPose, solve, mixPose, copyPose, BONES, LIMITS, B, type Solved } from "../src/game/players/rig";
import { planSwing, swingPose, stancePose, recoverPose, RECOVERY, SHOTS } from "../src/game/anim/batting";
import { SWING_TUNING, TUNED_KEYS } from "../src/game/anim/swingTuning";
import { ballsFor, faceOf } from "./rig-test.ts";
import type { ShotId } from "../src/game/types";
import { V, smooth, rng } from "../src/game/math";

const M = Array.from({ length: BONES }, () => new THREE.Matrix4());
const info: Solved = { head: V(), chest: V(), handL: V(), handR: V(), batPos: V(), batDir: V(), batFace: V() };
const look = V(8, 1.6, 0.3), start = newPose(), p = newPose(), tmp = newPose(), guard = newPose();
stancePose(start, 1, 0, 1, 1, look);
const WATCH = [B.handL, B.handR, B.twL, B.twR, B.uaL, B.uaR];
const prevQ = WATCH.map(() => new THREE.Quaternion()), q = new THREE.Quaternion();
const sq = (x: number) => (x > 0 ? x * x : 0);
function segDist(pt: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
  const ab = b.clone().sub(a), t = Math.min(1, Math.max(0, pt.clone().sub(a).dot(ab) / ab.lengthSq()));
  return pt.distanceTo(a.clone().addScaledVector(ab, t));
}
function cost(id: ShotId, ball: THREE.Vector3 | null) {
  const plan = planSwing(id, 1, ball, faceOf(id));
  let c = 0, first = true;
  const dt = 1 / 100;
  for (let t = 0; t <= plan.D + RECOVERY.at + RECOVERY.len; t += dt) {
    swingPose(p, plan, t, look);
    if (t < 0.14) { copyPose(tmp, p); mixPose(p, start, p, smooth(t / 0.14)); p.footL.copy(tmp.footL); p.footR.copy(tmp.footR); }
    if (t > plan.D + RECOVERY.at) {
      stancePose(guard, 1, t, 0, 1, look);
      copyPose(tmp, p);
      recoverPose(p, tmp, guard, 1, Math.min(1, (t - plan.D - RECOVERY.at) / RECOVERY.len));
    }
    solve(p, M, info);
    for (const a of info.arms!) {
      c += sq(a.flex - (LIMITS.flex - 0.15)) * 4 + sq(a.dev - LIMITS.devMax + 0.05) * 4 + sq(LIMITS.devMin - 0.05 - a.dev) * 4;
      c += sq(a.reach - 0.99) * 400;
    }
    const pelvis = V().setFromMatrixPosition(M[0]), neck = V().setFromMatrixPosition(M[3]);
    for (const d of [0.35, 0.5, 0.68, 0.85]) {
      const pt = info.batPos.clone().addScaledVector(info.batDir, d);
      c += sq(0.15 - segDist(pt, pelvis, neck)) * 120 + sq(0.14 - pt.distanceTo(info.head)) * 120;
      for (const l of info.legs!) c += (sq(0.065 - segDist(pt, l.hip, l.knee)) + sq(0.065 - segDist(pt, l.knee, l.ankle))) * 60;
    }
    WATCH.forEach((b, i) => {
      q.setFromRotationMatrix(M[b]);
      if (!first) c += sq(prevQ[i].angleTo(q) / dt - 28) * 0.0006;
      prevQ[i].copy(q);
    });
    first = false;
  }
  return c * dt * 100;
}

const ids = (process.env.SHOTS ? process.env.SHOTS.split(",") : Object.keys(SHOTS)) as ShotId[];
const ITER = +(process.env.ITER ?? 500);
// per key: grip xyz, direction xyz, roll
const STEP = [0.07, 0.07, 0.07, 0.25, 0.25, 0.25, 0.6], MAX = [0.22, 0.2, 0.2, 0.7, 0.7, 0.7, 2.4], REG = [60, 60, 60, 4, 4, 4, 0.3];
for (const id of ids) {
  const all = ballsFor(id);
  const balls = all.length > 1 ? [all[0], all[2], all[3], all[4]] : all;
  const rand = rng(id.length * 977 + id.charCodeAt(0));
  const total = (v: number[]) => {
    SWING_TUNING[id] = v;
    let c = 0;
    for (const b of balls) c += cost(id, b);
    for (let i = 0; i < v.length; i++) c += sq(Math.abs(v[i])) * REG[i % 7];
    return c;
  };
  let best = (SWING_TUNING[id] ?? new Array(TUNED_KEYS.length * 7).fill(0)).slice();
  let bc = total(best);
  const c0 = bc;
  for (let it = 0; it < ITER; it++) {
    const v = best.slice();
    const k = Math.floor(rand() * TUNED_KEYS.length), mode = rand(), scale = 1.6 - 1.2 * (it / ITER);
    for (let j = 0; j < 7; j++) {
      const hit = mode < 0.3 ? j < 3 : mode < 0.6 ? j >= 3 && j < 6 : mode < 0.8 ? j === 6 : true;
      if (hit) v[k * 7 + j] = Math.max(-MAX[j], Math.min(MAX[j], v[k * 7 + j] + (rand() * 2 - 1) * STEP[j] * scale));
    }
    const c = total(v);
    if (c < bc) { bc = c; best = v; }
    if (bc < 1) break;
  }
  console.log(`RESULT ${id} ${JSON.stringify(best.map((x) => +x.toFixed(3)))} cost ${c0.toFixed(0)} -> ${bc.toFixed(0)}`);
}
