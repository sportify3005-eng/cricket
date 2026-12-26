/** Procedural biomechanics: one Pose struct -> 18 bone matrices via two-bone IK. Character space: +z front, +x = character's left. */
import * as THREE from "three";
import { V, clamp, lerp } from "../math";

export const B = {
  pelvis: 0, spine: 1, chest: 2, neck: 3, head: 4,
  uaL: 5, faL: 6, handL: 7, uaR: 8, faR: 9, handR: 10,
  thL: 11, shL: 12, ftL: 13, thR: 14, shR: 15, ftR: 16, bat: 17,
};
export const BONES = 18;
export const LEN = { ua: 0.3, fa: 0.27, th: 0.44, sh: 0.43 };

export interface Pose {
  hip: THREE.Vector3;
  hipYaw: number; chestYaw: number; lean: number; side: number;
  look: THREE.Vector3; headTilt: number;
  footL: THREE.Vector3; footR: THREE.Vector3; yawL: number; yawR: number; heelL: number; heelR: number;
  kneeL: THREE.Vector3; kneeR: THREE.Vector3;
  handL: THREE.Vector3; handR: THREE.Vector3; elbL: THREE.Vector3; elbR: THREE.Vector3;
  gripL: THREE.Vector3; gripR: THREE.Vector3;
  bat: THREE.Vector3; batDir: THREE.Vector3; batFace: THREE.Vector3;
  /** 1 = hands are locked to the bat handle. */
  onBat: number;
}

export function newPose(): Pose {
  return {
    hip: V(0, 0.94, 0), hipYaw: 0, chestYaw: 0, lean: 0.06, side: 0,
    look: V(0, 1.6, 8), headTilt: 0,
    footL: V(0.14, 0.09, 0), footR: V(-0.14, 0.09, 0), yawL: 0.15, yawR: -0.15, heelL: 0, heelR: 0,
    kneeL: V(0.1, 0, 1), kneeR: V(-0.1, 0, 1),
    handL: V(0.27, 0.88, 0.05), handR: V(-0.27, 0.88, 0.05), elbL: V(0.35, 0, -1), elbR: V(-0.35, 0, -1),
    gripL: V(0, 0, 1), gripR: V(0, 0, 1),
    bat: V(0, 0.8, 0.3), batDir: V(0, -1, 0), batFace: V(0, 0, 1),
    onBat: 0,
  };
}

const VEC_KEYS = ["hip", "look", "footL", "footR", "kneeL", "kneeR", "handL", "handR", "elbL", "elbR", "gripL", "gripR", "bat", "batDir", "batFace"] as const;
const NUM_KEYS = ["hipYaw", "chestYaw", "lean", "side", "headTilt", "yawL", "yawR", "heelL", "heelR", "onBat"] as const;

export function copyPose(out: Pose, a: Pose) {
  for (const k of VEC_KEYS) out[k].copy(a[k]);
  for (const k of NUM_KEYS) out[k] = a[k];
  return out;
}
export function mixPose(out: Pose, a: Pose, b: Pose, t: number) {
  for (const k of VEC_KEYS) out[k].lerpVectors(a[k], b[k], t);
  for (const k of NUM_KEYS) out[k] = lerp(a[k], b[k], t);
  return out;
}

export function restMatrices(): THREE.Matrix4[] {
  const at = (x: number, y: number, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z);
  const hand = (x: number) => new THREE.Matrix4().makeBasis(V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)).setPosition(x, 0.86, 0);
  return [
    at(0, 0.95), at(0, 1.04), at(0, 1.22), at(0, 1.48), at(0, 1.57),
    at(0.21, 1.45), at(0.215, 1.15), hand(0.22),
    at(-0.21, 1.45), at(-0.215, 1.15), hand(-0.22),
    at(0.095, 0.93), at(0.095, 0.5), at(0.095, 0.09),
    at(-0.095, 0.93), at(-0.095, 0.5), at(-0.095, 0.09),
    new THREE.Matrix4(),
  ];
}

const _x = V(), _y = V(), _z = V(), _d = V(), _p = V();
function basis(out: THREE.Matrix4, o: THREE.Vector3, y: THREE.Vector3, zRef: THREE.Vector3) {
  _y.copy(y).normalize();
  _z.copy(zRef).addScaledVector(_y, -zRef.dot(_y));
  if (_z.lengthSq() < 1e-6) {
    _z.set(0, 0, 1).addScaledVector(_y, -_y.z);
    if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0);
  }
  _z.normalize();
  _x.crossVectors(_y, _z);
  return out.makeBasis(_x, _y, _z).setPosition(o);
}

/** Two-bone IK: returns the middle joint; writes the reachable end into endOut. */
export function ik(root: THREE.Vector3, target: THREE.Vector3, a: number, b: number, pole: THREE.Vector3, mid: THREE.Vector3, endOut: THREE.Vector3) {
  _d.subVectors(target, root);
  let d = _d.length();
  _d.divideScalar(d || 1);
  d = clamp(d, Math.abs(a - b) + 0.01, (a + b) * 0.999);
  endOut.copy(root).addScaledVector(_d, d);
  const x = (a * a - b * b + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, a * a - x * x));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_p.lengthSq() < 1e-6) _p.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _p.normalize();
  mid.copy(root).addScaledVector(_d, x).addScaledVector(_p, h);
}

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion(), qh = new THREE.Quaternion();
const e = new THREE.Euler(0, 0, 0, "YXZ");
const q = (yaw: number, lean: number, side: number, out: THREE.Quaternion) => out.setFromEuler(e.set(lean, yaw, side, "YXZ"));
const ONE = V(1, 1, 1);
const sh = V(), el = V(), wr = V(), end = V(), pos = V(), up = V(), tmp = V(), tmp2 = V(), palm = V(), radial = V(), axis = V(), hd = V();

export interface Solved { head: THREE.Vector3; chest: THREE.Vector3; handL: THREE.Vector3; handR: THREE.Vector3; batPos: THREE.Vector3; batDir: THREE.Vector3; batFace: THREE.Vector3 }

export function solve(p: Pose, m: THREE.Matrix4[], info: Solved) {
  // torso chain
  q(p.hipYaw, p.lean * 0.45, p.side * 0.4, qa);
  m[B.pelvis].compose(p.hip, qa, ONE);
  pos.set(0, 0.09, 0).applyQuaternion(qa).add(p.hip);
  q(lerp(p.hipYaw, p.chestYaw, 0.55), p.lean * 0.75, p.side * 0.7, qb);
  m[B.spine].compose(pos, qb, ONE);
  pos.add(tmp.set(0, 0.18, 0).applyQuaternion(qb));
  q(p.chestYaw, p.lean, p.side, qc);
  m[B.chest].compose(pos, qc, ONE);
  const chestPos = info.chest.copy(pos);
  const neck = tmp2.set(0, 0.26, -0.004).applyQuaternion(qc).add(chestPos);
  // head tracks the look target, limited relative to the chest
  hd.subVectors(p.look, neck);
  let yaw = Math.atan2(hd.x, hd.z) - p.chestYaw;
  yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
  yaw = p.chestYaw + clamp(yaw, -1.55, 1.55);
  const pitch = clamp(-Math.atan2(hd.y - 0.1, Math.hypot(hd.x, hd.z)), -0.55, 0.65);
  q(yaw, pitch, p.headTilt, qh);
  m[B.neck].compose(neck, qa.copy(qc).slerp(qh, 0.45), ONE);
  pos.set(0, 0.07, 0.008).applyQuaternion(qa).add(neck);
  m[B.head].compose(pos, qh, ONE);
  info.head.set(0, 0.12, 0).applyQuaternion(qh).add(pos);

  // bat frame
  info.batDir.copy(p.batDir).normalize();
  info.batFace.copy(p.batFace).addScaledVector(info.batDir, -p.batFace.dot(info.batDir));
  if (info.batFace.lengthSq() < 1e-5) info.batFace.set(1, 0, 0).addScaledVector(info.batDir, -info.batDir.x);
  info.batFace.normalize();
  info.batPos.copy(p.bat);

  // keep the bat within reach of both shoulders so hands never detach
  if (p.onBat > 0.5) {
    const fl = tmp.set(0.2, 0.22, 0).applyQuaternion(qc).add(chestPos);
    for (let it = 0; it < 2; it++) {
      for (const [sx, off] of [[1, 0.07], [-1, 0.165]] as const) {
        fl.set(0.2 * sx, 0.22, 0).applyQuaternion(qc).add(chestPos);
        palm.copy(info.batPos).addScaledVector(info.batDir, off);
        const d = palm.distanceTo(fl);
        const max = LEN.ua + LEN.fa + 0.015;
        if (d > max) info.batPos.addScaledVector(palm.sub(fl).divideScalar(d), -(d - max));
      }
    }
    basis(m[B.bat], info.batPos, info.batDir, info.batFace);
  } else {
    basis(m[B.bat], info.batPos, info.batDir, info.batFace);
  }

  // arms
  const arm = (s: 1 | -1, lefty: boolean) => {
    const hand = lefty ? p.handL : p.handR, pole = lefty ? p.elbL : p.elbR, grip = lefty ? p.gripL : p.gripR;
    sh.set(0.205 * s, 0.215, -0.005).applyQuaternion(qc).add(chestPos);
    const onBat = p.onBat;
    if (onBat > 0.001) {
      // +x (left) hand takes the handle position nearest the knob when 'top'; set via gripL.y sign
      const off = grip.y >= 0 ? 0.07 : 0.165;
      palm.copy(info.batPos).addScaledVector(info.batDir, off);
      radial.subVectors(sh, palm);
      radial.addScaledVector(info.batDir, -radial.dot(info.batDir)).normalize();
      wr.copy(palm).addScaledVector(radial, 0.058);
      palm.lerpVectors(hand, palm, onBat);
      wr.lerpVectors(hand, wr, onBat);
      axis.lerpVectors(grip, info.batDir, onBat).normalize();
    } else {
      palm.copy(hand);
      wr.copy(hand);
      axis.copy(grip).normalize();
    }
    ik(sh, wr, LEN.ua, LEN.fa + 0.05 * (1 - onBat), pole, el, end);
    const ua = lefty ? B.uaL : B.uaR, fa = lefty ? B.faL : B.faR, hb = lefty ? B.handL : B.handR;
    basis(m[ua], sh, tmp.subVectors(sh, el), tmp2.copy(pole).negate());
    basis(m[fa], el, tmp.subVectors(el, end), tmp2.copy(pole).negate());
    if (onBat < 0.5) palm.copy(end);
    basis(m[hb], palm, axis, tmp.subVectors(el, palm));
    (lefty ? info.handL : info.handR).copy(palm);
  };
  arm(1, true);
  arm(-1, false);

  // legs with planted feet
  const leg = (s: 1 | -1) => {
    const L = s > 0;
    const foot = L ? p.footL : p.footR, yawF = L ? p.yawL : p.yawR, heel = L ? p.heelL : p.heelR, pole = L ? p.kneeL : p.kneeR;
    sh.set(0.095 * s, -0.02, 0).applyQuaternion(q(p.hipYaw, p.lean * 0.3, p.side * 0.3, qa)).add(p.hip);
    q(yawF, heel, 0, qb);
    const toe = tmp.set(0, -0.08, 0.13).applyQuaternion(q(yawF, 0, 0, qh)).add(foot);
    const ankle = wr.set(0, 0.08, -0.13).applyQuaternion(qb).add(toe);
    ik(sh, ankle, LEN.th, LEN.sh, pole, el, end);
    basis(m[L ? B.thL : B.thR], sh, up.subVectors(sh, el), pole);
    basis(m[L ? B.shL : B.shR], el, up.subVectors(el, end), pole);
    m[L ? B.ftL : B.ftR].compose(end, qb, ONE);
  };
  leg(1);
  leg(-1);
}
