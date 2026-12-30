/** Procedural biomechanics: one Pose struct -> 18 bone matrices via two-bone IK. Character space: +z front, +x = character's left. */
import * as THREE from "three";
import { V, clamp, lerp } from "../math";

export const B = {
  pelvis: 0, spine: 1, chest: 2, neck: 3, head: 4,
  uaL: 5, faL: 6, handL: 7, uaR: 8, faR: 9, handR: 10,
  thL: 11, shL: 12, ftL: 13, thR: 14, shR: 15, ftR: 16, bat: 17,
  /** lower-forearm twist bones: carry pronation so it is not dumped into the wrist */
  twL: 18, twR: 19,
};
export const BONES = 20;
/** fa = elbow to wrist joint. */
export const LEN = { ua: 0.3, fa: 0.265, th: 0.44, sh: 0.43 };
/** forearm reach used by ungloved hands (bowler, fielders, umpires): elbow to palm */
const FA_FREE = 0.32;
/** wrist joint distance from the centre of whatever the glove is wrapped around */
export const WRIST = 0.07;

/** Named grip sockets, metres from the knob along the handle. The top hand is always nearest the knob. */
export const GRIP = { top: 0.062, bottom: 0.172 } as const;
/** Per-hand grip orientation: where each wrist sits around the handle, measured from the bat face (right-hander; mirrored for left). */
export const GRIP_AZ = { top: -0.25, bottom: -2.95 };
/** how far a glove may settle around the handle */
export const GRIP_SLACK = 0.45;
/** anatomical limits (radians) */
export const LIMITS = { flex: 1.2, devMin: -1.2, devMax: 0.95, twist: 1.75, elbowMin: 0.2 };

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
  /** +1: left hand on the top socket (right-hander); -1: right hand on top. Fixed for a whole innings. */
  top: number;
  /** 0 = bat face may roll to keep the wrists natural; 1 = face is committed for impact. */
  faceLock: number;
  /** 1 = bat is carried in the right hand and follows it. */
  carry: number;
  /** 1 = wearing batting gloves (hand origin is the grip centre, wrist is offset from it). */
  glove: number;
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
    onBat: 0, top: 1, faceLock: 0, carry: 0, glove: 0,
  };
}

const VEC_KEYS = ["hip", "look", "footL", "footR", "kneeL", "kneeR", "handL", "handR", "elbL", "elbR", "gripL", "gripR", "bat", "batDir", "batFace"] as const;
const NUM_KEYS = ["hipYaw", "chestYaw", "lean", "side", "headTilt", "yawL", "yawR", "heelL", "heelR", "onBat", "faceLock", "carry", "glove"] as const;

const _bm = new THREE.Matrix4(), _bx = new THREE.Vector3(), _by = new THREE.Vector3(), _bz = new THREE.Vector3();
/** Orientation of a bat from its handle->toe direction and face normal. Never degenerate. */
export function batQuat(dir: THREE.Vector3, face: THREE.Vector3, out: THREE.Quaternion) {
  _by.copy(dir).normalize();
  _bz.copy(face).addScaledVector(_by, -face.dot(_by));
  if (_bz.lengthSq() < 1e-6) {
    _bz.set(1, 0, 0).addScaledVector(_by, -_by.x);
    if (_bz.lengthSq() < 1e-6) _bz.set(0, 0, 1);
  }
  _bz.normalize();
  _bx.crossVectors(_by, _bz);
  return out.setFromRotationMatrix(_bm.makeBasis(_bx, _by, _bz));
}
const _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();

export function copyPose(out: Pose, a: Pose) {
  for (const k of VEC_KEYS) out[k].copy(a[k]);
  for (const k of NUM_KEYS) out[k] = a[k];
  out.top = a.top;
  return out;
}
export function mixPose(out: Pose, a: Pose, b: Pose, t: number) {
  // bat orientation blends on the quaternion (shortest path); lerping the two vectors spins the wrists
  batQuat(a.batDir, a.batFace, _qa);
  batQuat(b.batDir, b.batFace, _qb);
  _qa.slerp(_qb, t);
  const top = t < 0.5 ? a.top : b.top;
  for (const k of VEC_KEYS) out[k].lerpVectors(a[k], b[k], t);
  for (const k of NUM_KEYS) out[k] = lerp(a[k], b[k], t);
  out.batDir.set(0, 1, 0).applyQuaternion(_qa);
  out.batFace.set(0, 0, 1).applyQuaternion(_qa);
  out.top = top;
  return out;
}

export function restMatrices(): THREE.Matrix4[] {
  const at = (x: number, y: number, z = 0) => new THREE.Matrix4().makeTranslation(x, y, z);
  // hand origin sits WRIST below the forearm's end, so the glove cuff and the forearm share one wrist joint at rest
  const hand = (x: number) => new THREE.Matrix4().makeBasis(V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0)).setPosition(x, 1.15 - LEN.fa - WRIST, 0);
  return [
    at(0, 0.95), at(0, 1.04), at(0, 1.22), at(0, 1.48), at(0, 1.57),
    at(0.21, 1.45), at(0.215, 1.15), hand(0.22),
    at(-0.21, 1.45), at(-0.215, 1.15), hand(-0.22),
    at(0.095, 0.93), at(0.095, 0.5), at(0.095, 0.09),
    at(-0.095, 0.93), at(-0.095, 0.5), at(-0.095, 0.09),
    new THREE.Matrix4(),
    at(0.215, 1.15), at(-0.215, 1.15),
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
const hingeV = V(), hipS = V(), front = V(), pelvisP = V(), neckP = V(), wz = V(), pw = V(), thumb = V(), fz = V();
const sh = V(), el = V(), wr = V(), end = V(), pos = V(), up = V(), tmp = V(), tmp2 = V(), palm = V(), axis = V(), hd = V();

export interface ArmInfo {
  shoulder: THREE.Vector3; elbow: THREE.Vector3; wrist: THREE.Vector3; socket: THREE.Vector3; pole: THREE.Vector3; palm: THREE.Vector3;
  /** wrist bend, radial/ulnar deviation and forearm roll, radians; reach = shoulder-wrist / arm length */
  flex: number; dev: number; twist: number; reach: number;
}
export interface LegInfo { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; toe: THREE.Vector3; miss: number }
export interface Solved {
  head: THREE.Vector3; chest: THREE.Vector3; handL: THREE.Vector3; handR: THREE.Vector3; batPos: THREE.Vector3; batDir: THREE.Vector3; batFace: THREE.Vector3;
  arms?: [ArmInfo, ArmInfo]; legs?: [LegInfo, LegInfo];
}
const armInfo = (): ArmInfo => ({ shoulder: V(), elbow: V(), wrist: V(), socket: V(), pole: V(), palm: V(), flex: 0, dev: 0, twist: 0, reach: 0 });
const legInfo = (): LegInfo => ({ hip: V(), knee: V(), ankle: V(), toe: V(), miss: 0 });

/** Two-bone IK for batting arms: blends in a fallback pole so the elbow cannot flip when the pole lines up with the arm. */
function armIk(root: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3, fallback: THREE.Vector3, mid: THREE.Vector3, end: THREE.Vector3) {
  _d.subVectors(target, root).normalize();
  iA.copy(pole).addScaledVector(_d, -pole.dot(_d));
  iB.copy(fallback).addScaledVector(_d, -fallback.dot(_d));
  // the closer the pole gets to the arm's own line, the more the fallback takes over
  const weak = 1 - Math.min(1, iA.length());
  ik(root, target, LEN.ua, LEN.fa, iA.addScaledVector(iB, 0.2 + weak * weak * 1.5), mid, end);
}
const iA = V(), iB = V(), fall = [V(), V()];

/** Bone frame with an explicit hinge (side) axis. */
function hinged(out: THREE.Matrix4, o: THREE.Vector3, y: THREE.Vector3, side: THREE.Vector3) {
  _y.copy(y).normalize();
  _x.copy(side).addScaledVector(_y, -side.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  return out.makeBasis(_x, _y, _z).setPosition(o);
}

/* ---- locked two-handed grip ---- */
const gDir = V(), gFace = V(), gFace0 = V(), gPos = V(), gv = V(), gw = V(), gf = V(), gz = V(), gn = V(), gx = V(), gAxisA = V(), gAxisB = V(), gPush = V(), gShift = V();
const sh0 = [V(), V()], pole0 = [V(), V()], poleW = [V(), V()], elb = [V(), V()], wri = [V(), V()], sock = [V(), V()], hz = [V(), V()], shl = [V(), V()];
const softPos = (x: number, k = 0.02) => 0.5 * (x + Math.sqrt(x * x + k * k)) - k * 0.5;
const signedAngle = (a: THREE.Vector3, b: THREE.Vector3, axis: THREE.Vector3) => Math.atan2(gx.crossVectors(a, b).dot(axis), a.dot(b));

/** Push point q out of a capsule; accumulates the correction into gPush. */
function clear(q: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number, outward: THREE.Vector3, weight: number) {
  gv.subVectors(b, a);
  const t = clamp(gw.subVectors(q, a).dot(gv) / gv.lengthSq(), 0, 1);
  gw.copy(a).addScaledVector(gv, t);
  gn.subVectors(q, gw);
  const d = gn.length();
  if (d >= r) return;
  // bias the exit direction toward the open side so a point near the axis never flips across the body
  gn.addScaledVector(outward, r * 0.9).normalize();
  const push = (r - d) * weight;
  const have = gPush.dot(gn);
  if (have < push) gPush.addScaledVector(gn, push - have);
}

interface Body { pelvis: THREE.Vector3; neck: THREE.Vector3; head: THREE.Vector3; front: THREE.Vector3; legs: THREE.Vector3[] }

/**
 * Solve bat + both arms together. The sockets and their hands never change. When a wrist would exceed its limit or
 * a socket is out of reach, the bat (position, roll, tilt) or the elbow swivel moves - never the joint.
 */
function solveGrip(p: Pose, info: Solved, chestQ: THREE.Quaternion, chestPos: THREE.Vector3, body: Body) {
  const lock = clamp(p.faceLock, 0, 1);
  gDir.copy(p.batDir).normalize();
  gFace0.copy(p.batFace).addScaledVector(gDir, -p.batFace.dot(gDir));
  if (gFace0.lengthSq() < 1e-5) gFace0.set(1, 0, 0).addScaledVector(gDir, -gDir.x);
  gFace0.normalize();
  gFace.copy(gFace0);
  gPos.copy(p.bat);
  // index 0 = top hand, 1 = bottom hand
  for (let i = 0; i < 2; i++) {
    const side = (i === 0 ? 1 : -1) * (p.top >= 0 ? 1 : -1); // +1 left arm
    shl[i].set(0.205 * side, 0.215, -0.005).applyQuaternion(chestQ).add(chestPos);
    pole0[i].copy(side > 0 ? p.elbL : p.elbR).applyQuaternion(chestQ).normalize();
    fall[i].set(side * 0.35, -0.6, -0.7).applyQuaternion(chestQ).normalize();
    poleW[i].copy(pole0[i]);
    elb[i].copy(shl[i]).addScaledVector(pole0[i], 0.28);
  }
  const mir = p.top >= 0 ? 1 : -1;
  const max = (LEN.ua + LEN.fa) * 0.985, min = 0.2;
  gShift.set(0, 0, 0);
  for (let it = 0; it < 7; it++) {
    // 1. glove orientation around the handle (grip preference + limited settle toward the forearm)
    let rs = 0, rc = 0;
    for (let i = 0; i < 2; i++) {
      const az = (i === 0 ? GRIP_AZ.top : GRIP_AZ.bottom) * mir;
      sock[i].copy(gPos).addScaledVector(gDir, i === 0 ? GRIP.top : GRIP.bottom);
      gz.copy(gFace).applyAxisAngle(gDir, az);
      gf.subVectors(elb[i], sock[i]);
      gf.addScaledVector(gDir, -gf.dot(gDir));
      const len = gf.length();
      let off = 0;
      if (len > 1e-4) {
        gf.divideScalar(len);
        const w = smooth01(len / 0.12);
        const a = signedAngle(gz, gf, gDir);
        off = GRIP_SLACK * clamp(1.4 * Math.sin(a * 0.5) * (1 + Math.cos(a)), -1, 1) * w;
        // how far the whole bat would have to roll for this wrist to be neutral
        const a0 = signedAngle(gx.copy(gFace0).applyAxisAngle(gDir, az).clone(), gf, gDir);
        rs += Math.sin(a0) * w;
        rc += Math.cos(a0) * w;
      }
      hz[i].copy(gz).applyAxisAngle(gDir, off);
      wri[i].copy(sock[i]).addScaledVector(hz[i], WRIST);
    }
    // 2. arms; shoulders protract a little before the bat has to move
    for (let i = 0; i < 2; i++) {
      sh0[i].copy(shl[i]);
      gv.subVectors(wri[i], sh0[i]);
      const d = gv.length() || 1;
      sh0[i].addScaledVector(gv, (0.07 * smooth01((d / max - 0.82) / 0.25)) / d);
      armIk(sh0[i], wri[i], poleW[i], fall[i], elb[i], gw);
    }
    if (it === 6) break;
    // 3. wrist limits -> swivel the elbow, then tilt the bat
    gAxisA.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      gf.subVectors(elb[i], wri[i]).normalize();
      const dev = Math.asin(clamp(gf.dot(gDir), -1, 1));
      const overDev = softPos(dev - LIMITS.devMax * 0.9) - softPos(LIMITS.devMin * 0.9 - dev);
      poleW[i].addScaledVector(gDir, -overDev * 1.3);
      if (dev !== 0) gAxisA.addScaledVector(gx.crossVectors(gDir, gf).normalize(), -overDev * 0.75);
      gn.copy(gf).addScaledVector(gDir, -gf.dot(gDir));
      if (gn.lengthSq() > 1e-6) {
        gn.normalize();
        const flex = Math.acos(clamp(gn.dot(hz[i]), -1, 1));
        const over = softPos(flex - LIMITS.flex * 0.75);
        poleW[i].addScaledVector(gAxisB.copy(hz[i]).addScaledVector(gn, -hz[i].dot(gn)), over * 0.8);
      }
      // keep the elbow out of the ribs
      gPush.set(0, 0, 0);
      clear(elb[i], body.pelvis, body.neck, 0.2, body.front, 1);
      poleW[i].addScaledVector(gPush, 7);
      poleW[i].normalize();
      // the elbow may swivel only so far from its natural position
      const swing = poleW[i].angleTo(pole0[i]);
      if (swing > 1.1) poleW[i].lerpVectors(pole0[i], poleW[i], 1.1 / swing).normalize();
    }
    // 4. adjust the bat: roll (when the face is not committed), tilt, clearance, reach
    // sin() keeps the correction continuous all the way round the circle (no +/-180 flip)
    const want = Math.atan2(rs, rc);
    const sure = smooth01(Math.hypot(rs, rc) / 0.6);
    const delta = clamp(1.25 * Math.sin(want), -1.1, 1.1) * sure * (1 - lock);
    gFace.copy(gFace0).applyAxisAngle(gDir, delta);
    // (hard cap while the face is committed, so impact can only be nudged)
    const tilt = Math.min(gAxisA.length() * (1 - lock * 0.45), 1.2 - lock * 0.95);
    if (tilt > 1e-4) {
      gAxisA.normalize();
      // pivot about the grip so the hands stay put; near impact pivot about the sweet spot so the ball is still met
      gv.copy(gDir).multiplyScalar(lerp((GRIP.top + GRIP.bottom) / 2, 0.66, lock));
      gPos.add(gv);
      gDir.applyAxisAngle(gAxisA, tilt).normalize();
      gPos.sub(gv.applyAxisAngle(gAxisA, tilt));
      gFace.applyAxisAngle(gAxisA, tilt);
      gFace0.applyAxisAngle(gAxisA, tilt);
    }
    gShift.set(0, 0, 0);
    // bat and gloves stay outside the torso, head and legs
    gPush.set(0, 0, 0);
    for (let i = 0; i < 2; i++) clear(gv.copy(gPos).addScaledVector(gDir, i ? GRIP.bottom : GRIP.top).clone(), body.pelvis, body.neck, 0.23, body.front, 1);
    gShift.addScaledVector(gPush, 1 - lock);
    gPush.set(0, 0, 0);
    const bw = 1 - lock;
    for (const along of [0, 0.32, 0.46, 0.6, 0.74, 0.85]) {
      const q = bladeQ.copy(gPos).addScaledVector(gDir, along);
      clear(q, body.pelvis, body.neck, 0.21, body.front, bw);
      clear(q, body.head, body.head, 0.19, body.front, bw);
      for (let k = 0; k < 4; k++) clear(q, body.legs[k], body.legs[k + 4], 0.11, body.front, bw * 0.7);
      if (q.y < 0.03) gPush.y = Math.max(gPush.y, (0.03 - q.y) * bw);
    }
    gShift.add(gPush);
    gPos.add(gShift);
    for (let i = 0; i < 2; i++) {
      gv.copy(gPos).addScaledVector(gDir, i ? GRIP.bottom : GRIP.top).addScaledVector(hz[i], WRIST).sub(shl[i]);
      const d = gv.length() || 1;
      const lim = max + 0.06;
      if (d > lim) gPos.addScaledVector(gv, -(d - lim) / d);
      else if (d < min) gPos.addScaledVector(gv, (min - d) / d);
    }
  }
  info.batDir.copy(gDir);
  info.batFace.copy(gFace).addScaledVector(gDir, -gFace.dot(gDir)).normalize();
  info.batPos.copy(gPos);
}
const bladeQ = V();
const smooth01 = (t: number) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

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

  info.arms ??= [armInfo(), armInfo()];
  info.legs ??= [legInfo(), legInfo()];
  const gripped = p.onBat > 0.5;

  // legs are solved first so the bat can be kept clear of them
  const legs = info.legs;
  const hipShift = hipS.set(0, 0, 0);
  for (let pass = 0; pass < (gripped ? 2 : 1); pass++) {
    for (const s of [1, -1] as const) {
      const L = s > 0;
      const li = legs[L ? 0 : 1];
      const foot = L ? p.footL : p.footR, yawF = L ? p.yawL : p.yawR, heel = L ? p.heelL : p.heelR, pole = L ? p.kneeL : p.kneeR;
      li.hip.set(0.095 * s, -0.02, 0).applyQuaternion(q(p.hipYaw, p.lean * 0.3, p.side * 0.3, qa)).add(p.hip).add(hipShift);
      q(yawF, heel, 0, qb);
      li.toe.set(0, -0.08, 0.13).applyQuaternion(q(yawF, 0, 0, qh)).add(foot);
      li.ankle.set(0, 0.08, -0.13).applyQuaternion(qb).add(li.toe);
      // a planted foot never lifts to meet the leg: the hips come to the foot
      if (gripped && pass === 0) {
        tmp.subVectors(li.ankle, li.hip);
        const d = tmp.length(), max = (LEN.th + LEN.sh) * 0.995;
        if (d > max) hipShift.addScaledVector(tmp, (d - max) / d);
        continue;
      }
      ik(li.hip, li.ankle, LEN.th, LEN.sh, pole, li.knee, end);
      li.miss = end.distanceTo(li.ankle);
      basis(m[L ? B.thL : B.thR], li.hip, up.subVectors(li.hip, li.knee), pole);
      basis(m[L ? B.shL : B.shR], li.knee, up.subVectors(li.knee, end), pole);
      m[L ? B.ftL : B.ftR].compose(end, qb, ONE);
      li.ankle.copy(end);
    }
  }

  // bat frame
  info.batDir.copy(p.batDir).normalize();
  info.batFace.copy(p.batFace).addScaledVector(info.batDir, -p.batFace.dot(info.batDir));
  if (info.batFace.lengthSq() < 1e-5) info.batFace.set(1, 0, 0).addScaledVector(info.batDir, -info.batDir.x);
  info.batFace.normalize();
  info.batPos.copy(p.bat);

  if (gripped) {
    front.set(0, 0, 1).applyQuaternion(qc);
    pelvisP.copy(p.hip).add(hipShift);
    neckP.set(0, 0.24, 0).applyQuaternion(qc).add(chestPos);
    const body: Body = {
      pelvis: pelvisP, neck: neckP, head: info.head, front,
      legs: [legs[0].hip, legs[0].knee, legs[1].hip, legs[1].knee, legs[0].knee, legs[0].ankle, legs[1].knee, legs[1].ankle],
    };
    solveGrip(p, info, qc, chestPos, body);
  }

  // arms
  const topLeft = p.top >= 0;
  const arm = (s: 1 | -1, lefty: boolean) => {
    const hand = lefty ? p.handL : p.handR, pole = lefty ? p.elbL : p.elbR, grip = lefty ? p.gripL : p.gripR;
    const ai = info.arms![lefty ? 0 : 1];
    sh.set(0.205 * s, 0.215, -0.005).applyQuaternion(qc).add(chestPos);
    const ua = lefty ? B.uaL : B.uaR, fa = lefty ? B.faL : B.faR, hb = lefty ? B.handL : B.handR, tw = lefty ? B.twL : B.twR;
    const idx = lefty === topLeft ? 0 : 1;
    if (gripped) {
      // the hand belongs to one named socket for life
      sh.copy(sh0[idx]);
      el.copy(elb[idx]);
      // picking the bat up / letting go: ease between the free hand and its socket
      const k = smooth01((p.onBat - 0.5) * 2);
      tmp2.copy(hand).lerp(wri[idx], k);
      armIk(sh, tmp2, poleW[idx], fall[idx], el, end);
      palm.copy(sock[idx]).add(tmp.subVectors(end, wri[idx]));
      axis.copy(info.batDir);
      wz.copy(hz[idx]);
      pw.copy(poleW[idx]);
      ai.socket.copy(sock[idx]);
    } else {
      // carried bat / free hand. Gloves keep the same wrist joint as when gripping.
      const reach = lerp(FA_FREE, LEN.fa + WRIST, p.glove);
      axis.copy(grip).normalize();
      pw.copy(pole);
      if (p.onBat > 0.001) pw.lerp(tmp.copy(pole).applyQuaternion(qc), p.onBat);
      ik(sh, hand, LEN.ua, reach, pw, el, end);
      palm.copy(end);
      wz.subVectors(el, end);
      wz.addScaledVector(axis, -wz.dot(axis)).normalize();
      pw.normalize();
      ai.socket.copy(end);
    }
    const wrist = wr.copy(palm).addScaledVector(wz, p.glove > 0.5 ? WRIST : 0.048);
    if (gripped) wrist.copy(end);
    else if (p.glove > 0.5) wrist.copy(el).addScaledVector(tmp.subVectors(palm, el).normalize(), LEN.fa);
    const zRef = tmp2.copy(pw).negate();
    // gloved (batting) arms take their frame from the elbow hinge, which stays defined whatever the arm points at
    const hinge = hingeV.subVectors(el, sh).cross(fz.subVectors(wrist, el));
    const useHinge = p.glove > 0.5 && hinge.lengthSq() > 1e-8;
    if (useHinge) {
      hinge.negate().normalize();
      hinged(m[ua], sh, tmp.subVectors(sh, el), hinge);
      zRef.crossVectors(hinge, tmp.subVectors(el, wrist).normalize());
    } else basis(m[ua], sh, tmp.subVectors(sh, el), zRef);
    // forearm roll: measured against the elbow plane, shared between the two forearm bones
    const axisF = up.subVectors(el, wrist).normalize();
    zRef.addScaledVector(axisF, -zRef.dot(axisF)).normalize();
    thumb.copy(axis).addScaledVector(axisF, -axis.dot(axisF));
    // linear in the (un-normalised) thumb vector, so it has no seam and no jump when the handle lines up with the arm
    const roll = 1.3 * fz.crossVectors(zRef, thumb).dot(axisF);
    basis(m[fa], el, axisF, fz.copy(zRef).applyAxisAngle(axisF, roll * 0.4));
    basis(m[tw], el, axisF, fz.copy(zRef).applyAxisAngle(axisF, roll * 0.9));
    basis(m[hb], palm, axis, gripped ? wz : tmp.subVectors(el, palm));
    (lefty ? info.handL : info.handR).copy(palm);
    // diagnostics
    ai.shoulder.copy(sh); ai.elbow.copy(el); ai.wrist.copy(wrist); ai.pole.copy(pw);
    ai.palm.copy(wz).negate();
    ai.twist = roll;
    ai.reach = sh.distanceTo(wrist) / (LEN.ua + LEN.fa);
    const f = tmp.subVectors(el, wrist).normalize();
    ai.dev = Math.asin(clamp(f.dot(axis), -1, 1));
    f.addScaledVector(axis, -f.dot(axis));
    ai.flex = f.lengthSq() > 1e-6 ? f.normalize().angleTo(wz) : 0;
  };
  arm(1, true);
  arm(-1, false);
  // a carried bat follows the hand that holds it
  if (!gripped && p.carry > 0.5) info.batPos.copy(info.handR).addScaledVector(info.batDir, -0.1);
  basis(m[B.bat], info.batPos, info.batDir, info.batFace);
}
