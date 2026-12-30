/** Automatic regression checks on a solved batting rig. Used by the in-game debug view and scripts/rig-test. */
import * as THREE from "three";
import { B, GRIP, LIMITS, type Solved } from "../players/rig";

export interface RigReport {
  /** metres between each palm and its own named socket */
  sep: [number, number];
  swapped: boolean;
  flex: [number, number]; dev: [number, number]; twist: [number, number]; reach: [number, number];
  /** ankle yaw relative to the knee/shin plane, radians */
  ankle: [number, number];
  issues: string[];
}

const deg = (r: number) => Math.round((r * 180) / Math.PI);
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();

export function checkRig(info: Solved, top: number): RigReport {
  const issues: string[] = [];
  const arms = info.arms!, legs = info.legs!;
  // arms[0] is the left arm, arms[1] the right; the top hand is fixed by handedness
  const topArm = top >= 0 ? 0 : 1;
  const off = [0, 1].map((i) => (i === topArm ? GRIP.top : GRIP.bottom));
  const sep = [0, 1].map((i) => a.copy(info.batPos).addScaledVector(info.batDir, off[i]).distanceTo(i ? info.handR : info.handL)) as [number, number];
  const along = [info.handL, info.handR].map((h) => b.copy(h).sub(info.batPos).dot(info.batDir));
  const swapped = along[topArm] > along[1 - topArm];
  if (swapped) issues.push("HAND SWAP");
  const names = ["L", "R"];
  arms.forEach((m, i) => {
    if (sep[i] > 0.012) issues.push(`${names[i]} grip gap ${(sep[i] * 100).toFixed(1)}cm`);
    if (m.flex > LIMITS.flex) issues.push(`${names[i]} wrist bend ${deg(m.flex)}°`);
    if (m.dev > LIMITS.devMax || m.dev < LIMITS.devMin) issues.push(`${names[i]} wrist deviation ${deg(m.dev)}°`);
    if (m.reach > 0.997) issues.push(`${names[i]} arm over-extended`);
  });
  const ankle = legs.map((l) => {
    // the knee hinge must stay square to the foot: any yaw between them is taken up by the ankle
    a.subVectors(l.knee, l.hip); b.subVectors(l.ankle, l.knee); c.crossVectors(a, b); c.y = 0;
    b.subVectors(l.toe, l.ankle); b.y = 0;
    if (c.lengthSq() < 2e-5 || b.lengthSq() < 1e-4) return 0;
    return Math.abs(Math.asin(Math.min(1, Math.abs(c.normalize().dot(b.normalize())))));
  }) as [number, number];
  ankle.forEach((v, i) => { if (v > 1.05) issues.push(`${names[i]} ankle twist ${deg(v)}°`); });
  legs.forEach((l, i) => { if (l.miss > 0.015) issues.push(`${names[i]} foot off target ${(l.miss * 100).toFixed(1)}cm`); });
  return {
    sep, swapped,
    flex: [arms[0].flex, arms[1].flex], dev: [arms[0].dev, arms[1].dev], twist: [arms[0].twist, arms[1].twist], reach: [arms[0].reach, arms[1].reach],
    ankle, issues,
  };
}

/** Frame-to-frame watcher for sudden joint rotations and sliding planted feet. */
export class RigWatch {
  private q = new Map<number, THREE.Quaternion>();
  private toes: THREE.Vector3[] = [];
  private planted: boolean[] = [false, false];
  /** peak angular speed seen per bone (rad/s) */
  peak = new Map<number, number>();
  slide = 0;
  static WATCH = [B.handL, B.handR, B.faL, B.faR, B.twL, B.twR, B.uaL, B.uaR, B.ftL, B.ftR, B.shL, B.shR];
  reset() { this.q.clear(); this.toes = []; this.planted = [false, false]; this.peak.clear(); this.slide = 0; }
  push(m: THREE.Matrix4[], info: Solved, lifted: [boolean, boolean], dt: number) {
    const issues: string[] = [];
    if (dt <= 0) return issues;
    for (const i of RigWatch.WATCH) {
      const now = new THREE.Quaternion().setFromRotationMatrix(m[i]);
      const prev = this.q.get(i);
      if (prev) {
        const w = prev.angleTo(now) / dt;
        this.peak.set(i, Math.max(this.peak.get(i) ?? 0, w));
        if (w > 150) issues.push(`sudden rotation bone ${i}: ${Math.round(w)} rad/s`);
      }
      this.q.set(i, now);
    }
    info.legs!.forEach((l, k) => {
      const planted = !lifted[k];
      if (planted && this.planted[k] && this.toes[k]) {
        const d = Math.hypot(l.toe.x - this.toes[k].x, l.toe.z - this.toes[k].z);
        this.slide = Math.max(this.slide, d / dt);
        if (d / dt > 0.35) issues.push(`${k ? "R" : "L"} planted foot sliding ${(d / dt).toFixed(2)} m/s`);
      }
      this.planted[k] = planted;
      (this.toes[k] ??= new THREE.Vector3()).copy(l.toe);
    });
    return issues;
  }
}
