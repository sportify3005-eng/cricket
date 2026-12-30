/**
 * Headless rig regression test (no browser): every shot, both handednesses, a spread of ball positions.
 *   node scripts/rig-test.mjs [--verbose]
 */
import * as THREE from "three";
import { newPose, restMatrices, solve, mixPose, copyPose, type Solved, BONES } from "../src/game/players/rig";
import { SHOTS, planSwing, swingPose, stancePose, recoverPose, RECOVERY } from "../src/game/anim/batting";
import { checkRig, RigWatch } from "../src/game/debug/rigCheck";
import type { ShotId } from "../src/game/types";
import { V, smooth } from "../src/game/math";

export interface Stats { sep: number; swap: number; flex: number; devLo: number; devHi: number; roll: number; reach: number; ankle: number; spin: number; spinBone: number; slide: number; pen: number; miss: number }
export const blank = (): Stats => ({ sep: 0, swap: 0, flex: 0, devLo: 0, devHi: 0, roll: 0, reach: 0, ankle: 0, spin: 0, spinBone: -1, slide: 0, pen: 0, miss: 0 });

const M = Array.from({ length: BONES }, () => new THREE.Matrix4());
restMatrices();
const info: Solved = { head: V(), chest: V(), handL: V(), handR: V(), batPos: V(), batDir: V(), batFace: V() };

function segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) {
  const ab = b.clone().sub(a), t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / ab.lengthSq()));
  return p.distanceTo(a.clone().addScaledVector(ab, t));
}
/** how deep the blade sits inside torso / head / legs, metres */
function penetration() {
  const pelvis = V().setFromMatrixPosition(M[0]), neck = V().setFromMatrixPosition(M[3]);
  let worst = 0;
  for (const d of [0.35, 0.46, 0.6, 0.74, 0.85]) {
    const q = info.batPos.clone().addScaledVector(info.batDir, d);
    worst = Math.max(worst, 0.14 - segDist(q, pelvis, neck), 0.13 - q.distanceTo(info.head));
    for (const l of info.legs!) worst = Math.max(worst, 0.06 - segDist(q, l.hip, l.knee), 0.06 - segDist(q, l.knee, l.ankle));
  }
  return worst;
}

/** bat-face normal a batter would need to send the ball along the shot's natural line (batter coords) */
export function faceOf(id: ShotId) {
  const a = (SHOTS[id].az * Math.PI) / 180, e = (Math.max(-20, Math.min(30, SHOTS[id].el)) * Math.PI) / 180;
  return V(Math.cos(a) * Math.cos(e) + 1, Math.sin(e), Math.sin(a) * Math.cos(e)).normalize();
}
export function runSwing(id: ShotId, s: number, ball: THREE.Vector3 | null, log?: (m: string) => void): Stats {
  const st = blank();
  const look = V(s * 8, 1.6, 0.3);
  const start = newPose(), p = newPose(), rec = newPose(), guard = newPose();
  stancePose(start, s, 0, 1, 1, look);
  const plan = planSwing(id, s, ball, faceOf(id));
  const front = s > 0 ? start.footL : start.footR, back = s > 0 ? start.footR : start.footL;
  plan.from = { ff: [front.x * s, front.z], bf: [back.x * s, back.z], fy: (s > 0 ? start.yawL : start.yawR) * s, by: (s > 0 ? start.yawR : start.yawL) * s };
  const watch = new RigWatch();
  const dt = 1 / 240;
  for (let t = 0; t <= plan.D + 1.85; t += dt) {
    swingPose(p, plan, t, look);
    if (t < 0.14) {
      copyPose(rec, p);
      mixPose(p, start, p, smooth(t / 0.14));
      p.footL.copy(rec.footL); p.footR.copy(rec.footR); p.yawL = rec.yawL; p.yawR = rec.yawR; p.heelL = rec.heelL; p.heelR = rec.heelR;
    }
    if (t > plan.D + RECOVERY.at) {
      stancePose(guard, s, t, 0, 1, look);
      copyPose(rec, p);
      recoverPose(p, rec, guard, s, Math.min(1, (t - plan.D - RECOVERY.at) / RECOVERY.len));
    }
    solve(p, M, info);
    const r = checkRig(info, s);
    if (log && Math.max(...r.flex) > 1.45) log(`sudden-flex t=${(t / plan.D).toFixed(2)}D ${r.flex.map((x) => Math.round(x * 57.3))} lock ${p.faceLock.toFixed(1)}`);
    st.sep = Math.max(st.sep, ...r.sep);
    st.swap += r.swapped ? 1 : 0;
    st.flex = Math.max(st.flex, ...r.flex);
    st.devLo = Math.min(st.devLo, ...r.dev);
    st.devHi = Math.max(st.devHi, ...r.dev);
    st.roll = Math.max(st.roll, ...r.twist.map(Math.abs));
    st.reach = Math.max(st.reach, ...r.reach);
    if (t <= plan.D + RECOVERY.at) {
      st.ankle = Math.max(st.ankle, ...r.ankle);
      st.miss = Math.max(st.miss, info.legs![0].miss, info.legs![1].miss);
    }
    st.pen = Math.max(st.pen, penetration());
    const lifted: [boolean, boolean] = [p.footL.y > 0.0901, p.footR.y > 0.0901];
    // recovery deliberately steps the feet back to guard
    if (t > plan.D + RECOVERY.at) lifted[0] = lifted[1] = true;
    const issues = watch.push(M, info, lifted, dt);
    if (log) issues.filter((msg) => msg.includes("sudden")).forEach((msg) => log(`t=${(t / plan.D).toFixed(2)}D ${msg}`));
  }
  for (const [bone, w] of watch.peak) if (w > st.spin) { st.spin = w; st.spinBone = bone; }
  st.slide = watch.slide;
  return st;
}

/** plausible contact points (batter coords: toward bowler, height, toward off) */
export function ballsFor(id: ShotId): (THREE.Vector3 | null)[] {
  const sh = SHOTS[id];
  if (sh.fam === "leave" || sh.fam === "duck") return [null];
  const plan = planSwing(id, 1, null, V(1, 0, 0));
  const c = plan.keys[3];
  const n = V(...c.g).addScaledVector(V(...c.d).normalize(), 0.66);
  return [null, n.clone(), n.clone().add(V(0, 0.22, 0)), n.clone().add(V(0.05, -0.05, 0.28)), n.clone().add(V(-0.12, 0.05, -0.18))];
}

export function runAll(shots = Object.keys(SHOTS) as ShotId[]) {
  const rows: { id: ShotId; s: number; st: Stats }[] = [];
  for (const id of shots)
    for (const s of [1, -1]) {
      const st = blank();
      for (const b of ballsFor(id)) {
        const r = runSwing(id, s, b);
        for (const k of ["sep", "flex", "devHi", "roll", "reach", "ankle", "slide", "pen", "miss"] as const) st[k] = Math.max(st[k], r[k]);
        st.devLo = Math.min(st.devLo, r.devLo);
        st.swap += r.swap;
        if (r.spin > st.spin) { st.spin = r.spin; st.spinBone = r.spinBone; }
      }
      rows.push({ id, s, st });
    }
  return rows;
}

const d = (r: number) => String(Math.round((r * 180) / Math.PI)).padStart(4);
export function report(rows: ReturnType<typeof runAll>) {
  console.log("shot         hand  gap(cm) swaps  bend devLo devHi roll reach ankle spin(rad/s,bone) slide pen(cm) footMiss(cm)");
  for (const { id, s, st } of rows)
    console.log(`${id.padEnd(12)} ${s > 0 ? "RHB " : "LHB "} ${(st.sep * 100).toFixed(1).padStart(6)} ${String(st.swap).padStart(5)} ${d(st.flex)} ${d(st.devLo)}  ${d(st.devHi)} ${d(st.roll)}  ${st.reach.toFixed(2)} ${d(st.ankle)}  ${st.spin.toFixed(0).padStart(5)} b${String(st.spinBone).padEnd(3)} ${st.slide.toFixed(2).padStart(6)} ${(st.pen * 100).toFixed(1).padStart(6)} ${(st.miss * 100).toFixed(1).padStart(6)}`);
}
if (!process.env.NO_MAIN) report(runAll());
