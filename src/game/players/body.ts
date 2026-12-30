/** Sculpted athlete bodies, faces and cricket gear, authored in the rig's rest space and merged into one skinned mesh. */
import * as THREE from "three";
import { GeoBuilder, type Ring, type PartOpts, type Weight } from "../render/geo";
import { B, WRIST, restMatrices } from "./rig";
import { V, lerp, smooth, range } from "../math";

export type Role = "batter" | "bowler" | "keeper" | "fielder" | "umpire";
export interface Kit { shirt: number; trim: number; pants: number; cap: number; accent: number }
export interface Look { skin: number; hair: number; beard: 0 | 1 | 2; build: number; height: number; longSleeve: boolean; hairStyle: number; sunglasses?: boolean }

const WHITE = 0xf4f1ea, INKC = 0x1c1836, PADW = 0xf6f2e6;

/** Catmull-Rom densify rings given as [y, rx, rz, zb?, cz?]. */
function profile(rows: number[][], steps: number, cx = 0, p = 2.2): Ring[] {
  const out: Ring[] = [];
  const get = (i: number) => rows[Math.max(0, Math.min(rows.length - 1, i))];
  for (let s = 0; s <= steps; s++) {
    const f = (s / steps) * (rows.length - 1);
    const i = Math.min(rows.length - 2, Math.floor(f)), t = f - i;
    const c = (k: number, dflt = 0) => {
      const a = get(i - 1)[k] ?? dflt, b = get(i)[k] ?? dflt, d = get(i + 1)[k] ?? dflt, e = get(i + 2)[k] ?? dflt;
      return 0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t * t + (-a + 3 * b - 3 * d + e) * t * t * t);
    };
    out.push({ c: V(cx, c(0), c(4)), rx: c(1), rz: c(2), zb: get(i)[3] !== undefined ? c(3) : undefined, p });
  }
  return out;
}

const blendY = (lo: number, hi: number, yLo: number, yHi: number) => (_u: number, _v: number, p: THREE.Vector3): Weight => [lo, hi, smooth(range(p.y, yLo, yHi))];

export function buildAthlete(role: Role, kit: Kit, look: Look, detail: number): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const S = (n: number) => Math.max(6, Math.round(n * detail));
  const k = look.build;
  const skin = look.skin;
  const rest = restMatrices();
  const pantsC = kit.pants;

  /* ---------- torso (painted jersey decal, mat 6) ---------- */
  const torso = profile(
    [
      [0.875, 0.092, 0.07, 0.082], [0.93, 0.146 * k, 0.098, 0.115], [1.0, 0.138 * k, 0.096, 0.103], [1.07, 0.126 * k, 0.092, 0.09],
      [1.17, 0.14 * k, 0.102, 0.098], [1.27, 0.166 * k, 0.118, 0.11], [1.36, 0.188 * k, 0.116, 0.112], [1.43, 0.196 * k, 0.094, 0.098],
      [1.475, 0.138 * k, 0.074, 0.08], [1.515, 0.062, 0.056, 0.058],
    ],
    S(30), 0, 2.35,
  );
  const torsoW = (_u: number, _v: number, p: THREE.Vector3): Weight =>
    p.y < 1.14 ? [B.pelvis, B.spine, smooth(range(p.y, 0.98, 1.12))] : [B.spine, B.chest, smooth(range(p.y, 1.14, 1.3))];
  g.loft(torso.filter((r) => r.c.y >= 0.985), S(40), {
    color: (_u, _v, p) => (p.y < 1.0 ? INKC : kit.shirt), mat: 6, bone: torsoW,
    sway: (_u, _v, p) => (p.y < 1.08 ? 0.012 * (1.08 - p.y) * 10 : 0),
    uv: (u, _v, p) => [u, (p.y - 0.985) / 0.535],
  });
  g.loft(torso.filter((r) => r.c.y <= 0.995), S(32), { color: pantsC, bone: B.pelvis });
  // belt
  g.loft([{ c: V(0, 0.978, 0), rx: 0.142 * k, rz: 0.1, zb: 0.108, p: 2.35 }, { c: V(0, 1.008, 0), rx: 0.14 * k, rz: 0.098, zb: 0.106, p: 2.35 }], S(32), { color: INKC, bone: torsoW }, [false, false]);
  // collar: two folded points + back band
  const chestB: PartOpts = { color: kit.trim, bone: B.chest };
  g.tube([V(0.012, 1.475, 0.078), V(0.052, 1.505, 0.056), V(0.06, 1.522, -0.01), V(0, 1.53, -0.055), V(-0.06, 1.522, -0.01), V(-0.052, 1.505, 0.056), V(-0.012, 1.475, 0.078)], [0.006, 0.013, 0.014, 0.014, 0.014, 0.013, 0.006], S(8), chestB, S(24));
  // neck
  g.loft(profile([[1.45, 0.058, 0.056], [1.52, 0.05, 0.05], [1.58, 0.047, 0.05], [1.63, 0.05, 0.052]], S(6)), S(16), { color: skin, mat: 3, bone: blendY(B.neck, B.head, 1.56, 1.62) }, [false, false]);

  /* ---------- arms ---------- */
  const sleeveEnd = look.longSleeve ? 0.91 : 1.24;
  for (const s of [1, -1]) {
    const ua = s > 0 ? B.uaL : B.uaR, fa = s > 0 ? B.faL : B.faR;
    const tw = s > 0 ? B.twL : B.twR;
    const armW = (_u: number, _v: number, p: THREE.Vector3): Weight =>
      p.y > 1.09 ? [fa, ua, smooth(range(p.y, 1.115, 1.185))] : [tw, fa, smooth(range(p.y, 0.93, 1.08))];
    const armCol = (_u: number, _v: number, p: THREE.Vector3) => (p.y > sleeveEnd ? kit.shirt : skin);
    const x = 0.212 * s;
    // deltoid cap blended under the jersey yoke
    g.ellipsoid(V(0.181 * s * k, 1.398, -0.005), 0.05 * k, 0.072, 0.052, { color: kit.shirt, bone: () => [B.chest, ua, 0.6] }, S(16), S(12), new THREE.Euler(0, 0, s * 0.45));
    const upper = profile([[1.135, 0.037, 0.038], [1.17, 0.041, 0.042], [1.25, 0.048 * k, 0.052], [1.33, 0.049 * k, 0.053], [1.39, 0.049 * k, 0.05], [1.445, 0.03, 0.032]], S(14), x);
    g.loft(upper, S(18), { color: armCol, mat: look.longSleeve ? 0 : 3, bone: armW });
    const fore = profile([[0.885, 0.027, 0.024], [0.95, 0.031, 0.03], [1.04, 0.041, 0.043], [1.1, 0.043, 0.044], [1.165, 0.038, 0.04]], S(12), x);
    g.loft(fore, S(18), { color: armCol, mat: look.longSleeve ? 0 : 3, bone: armW });
    if (!look.longSleeve) {
      g.loft(profile([[1.228, 0.053 * k, 0.056], [1.262, 0.054 * k, 0.057]], 2, x), S(18), { color: kit.trim, bone: ua }, [false, false]);
      g.loft(profile([[1.245, 0.049 * k, 0.053], [1.33, 0.053 * k, 0.057], [1.41, 0.051 * k, 0.054], [1.452, 0.03, 0.032]], S(8), x), S(18), { color: kit.shirt, bone: ua }, [false, true]);
    } else {
      g.loft(profile([[0.9, 0.031, 0.029], [0.935, 0.032, 0.031]], 2, x), S(14), { color: kit.trim, bone: tw }, [false, false]);
    }
  }

  /* ---------- legs ---------- */
  for (const s of [1, -1]) {
    const th = s > 0 ? B.thL : B.thR, shb = s > 0 ? B.shL : B.shR, ft = s > 0 ? B.ftL : B.ftR;
    const x = 0.095 * s;
    const legW = (_u: number, _v: number, p: THREE.Vector3): Weight =>
      p.y > 0.8 ? [th, B.pelvis, smooth(range(p.y, 0.86, 0.97)) * 0.6] : [shb, th, smooth(range(p.y, 0.45, 0.56))];
    const legCol = (u: number, _v: number, _p: THREE.Vector3) => (Math.abs(u - (s > 0 ? 0.25 : 0.75)) < 0.028 ? kit.accent : pantsC);
    const thigh = profile([[0.47, 0.052, 0.056], [0.53, 0.054, 0.06], [0.66, 0.066, 0.072], [0.8, 0.08 * k, 0.086], [0.9, 0.082 * k, 0.092], [0.965, 0.062, 0.076]], S(16), x);
    g.loft(thigh, S(40), { color: legCol, bone: legW });
    const shin = profile([[0.1, 0.047, 0.05], [0.16, 0.044, 0.048], [0.27, 0.05, 0.05, 0.058], [0.37, 0.055, 0.052, 0.07], [0.46, 0.05, 0.054], [0.53, 0.053, 0.059]], S(16), x);
    g.loft(shin, S(40), { color: legCol, bone: legW });
    // boot: lofted along the foot
    const boot: Ring[] = [
      [-0.075, 0.03, 0.035, 0.06], [-0.05, 0.05, 0.055, 0.075], [0.0, 0.054, 0.06, 0.078], [0.06, 0.054, 0.045, 0.058], [0.12, 0.052, 0.034, 0.046], [0.165, 0.042, 0.024, 0.036], [0.188, 0.018, 0.012, 0.03],
    ].map(([z, rx, ry, cy]) => ({ c: V(x, cy, z), rx, rz: ry, x: V(1, 0, 0), z: V(0, 1, 0), p: 2.4 }));
    g.loft(boot, S(20), { color: (_u, _v, p) => (p.y < 0.03 ? kit.accent : WHITE), mat: 2, bone: ft });
    g.loft(boot.map((r) => ({ ...r, c: V(x, 0.02, r.c.z), rz: 0.012, rx: r.rx * 1.06 })), S(16), { color: INKC, bone: ft });
    for (let i = 0; i < 4; i++) g.box(V(x, 0.112 - i * 0.012, 0.025 + i * 0.027), 0.05, 0.007, 0.011, { color: i % 2 ? INKC : kit.accent, bone: ft });
    g.box(V(x, 0.12, 0.002), 0.034, 0.05, 0.02, { color: WHITE, bone: ft }, new THREE.Euler(-0.5, 0, 0));
    if (detail > 0.8) for (const [sx, sz] of [[-0.03, -0.04], [0.03, -0.04], [-0.032, 0.07], [0.032, 0.07], [0, 0.14]]) g.add(new THREE.ConeGeometry(0.008, 0.016, 6), { color: 0xc9ced8, mat: 2, bone: ft }, new THREE.Matrix4().makeRotationX(Math.PI).setPosition(x + sx, 0.004, sz));
  }

  head(g, role, kit, look, S, detail);

  /* ---------- gear ---------- */
  if (role === "batter" || role === "keeper") pads(g, kit, role, S);
  for (const s of [1, -1]) {
    const hb = s > 0 ? B.handL : B.handR;
    if (role === "batter") glove(g, hb, rest[hb], s, kit, S, false);
    else if (role === "keeper") glove(g, hb, rest[hb], s, kit, S, true);
    else bareHand(g, hb, rest[hb], s, skin, S);
  }
  if (role === "batter") bat(g, kit, S);
  return g.build();
}

function head(g: GeoBuilder, role: Role, kit: Kit, look: Look, S: (n: number) => number, detail: number) {
  const hb = B.head;
  const C = V(0, 1.685, 0.008);
  const skin = look.skin;
  const darker = new THREE.Color(skin).multiplyScalar(0.72).getHex();
  // sculpted skull + face
  const sg = new THREE.SphereGeometry(1, S(36), S(28));
  const P = sg.getAttribute("position");
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    const low = Math.max(0, -y);
    let sx = 0.088, sy = 0.115, sz = 0.102;
    sx *= 1 - 0.34 * smooth(range(low, 0.25, 1.0)) * (z > -0.2 ? 1 : 0.6); // jaw taper
    let px = x * sx, py = y * sy, pz = z * sz;
    if (z > 0) {
      pz *= 1 - 0.1 * z; // flatter face plane
      pz += 0.016 * smooth(range(low, 0.55, 0.95)) * z; // chin
      // eye sockets
      const ex = Math.abs(px) - 0.033, ey = py - 0.008;
      pz -= 0.008 * Math.exp(-(ex * ex + ey * ey) / 0.00022);
      // brow ridge
      const by = py - 0.031;
      pz += 0.006 * Math.exp(-(by * by) / 0.00008) * Math.exp(-(px * px) / 0.0035);
    }
    if (y < -0.55 && z < 0.1) py *= 0.82;
    P.setXYZ(i, px, py, pz);
  }
  sg.computeVertexNormals();
  g.add(sg, {
    color: (_u, _v, p) => (look.beard === 1 && p.y < C.y - 0.042 && p.z > 0.02 ? darker : skin), mat: 3, bone: hb,
  }, new THREE.Matrix4().makeTranslation(C.x, C.y, C.z));
  // nose bridge + tip
  g.loft(
    [[1.708, 0.006, 0.004, 0.097], [1.69, 0.007, 0.007, 0.1], [1.668, 0.011, 0.012, 0.102], [1.657, 0.012, 0.007, 0.098]].map(([y, rx, rz, cz]) => ({ c: V(0, y, cz), rx, rz })),
    S(10), { color: skin, mat: 3, bone: hb, noOutline: true },
  );
  // eyes: white, iris, catchlight, lids (blink squashes toward eye centre)
  const eyeY = 1.694;
  for (const s of [1, -1]) {
    const ex = 0.033 * s;
    const eo: PartOpts = { color: 0xfbf9f4, bone: hb, blink: eyeY, noOutline: true };
    g.ellipsoid(V(ex, eyeY, 0.0945), 0.0172, 0.0095, 0.006, eo, S(14), S(10));
    g.ellipsoid(V(ex * 0.95, eyeY - 0.001, 0.0995), 0.0078, 0.0086, 0.0024, { ...eo, color: look.hairStyle % 2 ? 0x2a6b8a : 0x4a2a17 }, S(12), 8);
    g.ellipsoid(V(ex * 0.95, eyeY - 0.001, 0.1012), 0.0036, 0.0045, 0.0016, { ...eo, color: 0x0c0a18 }, 8, 6);
    g.ellipsoid(V(ex * 0.95 + 0.003, eyeY + 0.003, 0.1028), 0.0019, 0.0019, 0.001, { ...eo, color: 0xffffff }, 6, 5);
    // lash line & brow
    g.tube([V(ex - 0.019, eyeY + 0.006, 0.095), V(ex, eyeY + 0.0118, 0.1015), V(ex + 0.019, eyeY + 0.006, 0.095)], [0.0016, 0.0028, 0.0016], 5, { color: INKC, bone: hb, noOutline: true }, 8);
    g.tube([V(0.012 * s, 1.7145, 0.104), V(0.036 * s, 1.7215, 0.103), V(0.058 * s, 1.716, 0.091)], [0.004, 0.0048, 0.0022], 6, { color: look.hair, bone: hb, noOutline: true }, 8);
    // ears
    g.ellipsoid(V(0.089 * s, 1.678, -0.005), 0.011, 0.028, 0.018, { color: skin, mat: 3, bone: hb }, 8, 8);
  }
  // mouth
  g.tube([V(-0.024, 1.633, 0.092), V(0, 1.631, 0.099), V(0.024, 1.633, 0.092)], [0.0014, 0.0028, 0.0014], 5, { color: 0x7a3b3f, bone: hb, noOutline: true }, 8);
  if (look.beard === 2) {
    g.tube([V(-0.072, 1.665, 0.035), V(-0.052, 1.612, 0.068), V(0, 1.585, 0.09), V(0.052, 1.612, 0.068), V(0.072, 1.665, 0.035)], [0.006, 0.018, 0.021, 0.018, 0.006], S(10), { color: look.hair, bone: hb }, S(20));
    g.tube([V(-0.03, 1.638, 0.095), V(0, 1.647, 0.104), V(0.03, 1.638, 0.095)], [0.002, 0.006, 0.002], 6, { color: look.hair, bone: hb, noOutline: true }, 8);
  }

  const helmeted = role === "batter" || role === "keeper";
  // hair
  const hair = new THREE.SphereGeometry(1, S(24), S(14), 0, Math.PI * 2, 0, Math.PI * 0.52);
  g.add(hair, { color: look.hair, bone: hb }, new THREE.Matrix4().compose(V(0, 1.708, -0.006), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.52, 0, 0)), V(0.096, helmeted ? 0.09 : 0.103, 0.11)));
  g.ellipsoid(V(0, 1.67, -0.04), 0.086, 0.072, 0.07, { color: look.hair, bone: hb }, S(14), S(10));
  if (!helmeted && look.hairStyle === 2) g.ellipsoid(V(0, 1.6, -0.075), 0.06, 0.08, 0.035, { color: look.hair, bone: hb }, 12, 10);

  if (helmeted) helmet(g, kit, S, detail);
  else if (role === "umpire") {
    const prof = [V(0.001, 0.085, 0), V(0.075, 0.075, 0), V(0.1, 0.035, 0), V(0.104, 0.0, 0), V(0.19, -0.016, 0), V(0.196, -0.008, 0), V(0.105, 0.012, 0)].map((v) => new THREE.Vector2(v.x, v.y));
    g.add(new THREE.LatheGeometry(prof.reverse(), S(28)), { color: WHITE, bone: hb }, new THREE.Matrix4().makeRotationX(-0.08).setPosition(0, 1.752, -0.004));
    g.loft([{ c: V(0, 1.752, -0.004), rx: 0.107, rz: 0.115 }, { c: V(0, 1.777, -0.004), rx: 0.103, rz: 0.111 }], S(24), { color: INKC, bone: hb }, [false, false]);
    if (look.sunglasses) {
      for (const s of [1, -1]) g.ellipsoid(V(0.033 * s, 1.694, 0.108), 0.027, 0.015, 0.004, { color: 0x1d2b55, mat: 2, bone: hb }, 14, 8);
      g.tube([V(-0.09, 1.7, 0.02), V(-0.064, 1.701, 0.1), V(0, 1.706, 0.112), V(0.064, 1.701, 0.1), V(0.09, 1.7, 0.02)], 0.0028, 5, { color: INKC, bone: hb }, 16);
    }
  } else {
    // cricket cap
    const dome = new THREE.SphereGeometry(1, S(24), S(12), 0, Math.PI * 2, 0, Math.PI * 0.5);
    g.add(dome, { color: kit.cap, bone: hb }, new THREE.Matrix4().compose(V(0, 1.734, -0.006), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.14, 0, 0)), V(0.104, 0.078, 0.116)));
    g.ellipsoid(V(0, 1.813, -0.018), 0.012, 0.007, 0.012, { color: kit.accent, bone: hb }, 8, 6);
    peak(g, 1.737, 0.092, 0.072, kit.cap, hb, S);
    g.ellipsoid(V(0, 1.765, 0.103), 0.018, 0.018, 0.006, { color: kit.accent, bone: hb }, 10, 8);
  }
}

function peak(g: GeoBuilder, y: number, z0: number, len: number, color: number, bone: number, S: (n: number) => number) {
  const rings: Ring[] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    rings.push({ c: V(0, y - t * t * 0.018, z0 - 0.02 + t * len), rx: 0.088 * Math.sqrt(1 - t * t * 0.75), rz: 0.0055, x: V(1, 0, 0), z: V(0, 1, 0), p: 2 });
  }
  g.loft(rings, S(20), { color, mat: 2, bone });
}

function helmet(g: GeoBuilder, kit: Kit, S: (n: number) => number, detail: number) {
  const hb = B.head;
  const shell: PartOpts = { color: kit.cap, mat: 2, bone: hb };
  const dome = new THREE.SphereGeometry(1, S(36), S(16), 0, Math.PI * 2, 0, Math.PI * 0.5);
  g.add(dome, shell, new THREE.Matrix4().compose(V(0, 1.728, -0.006), new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.08, 0, 0)), V(0.117, 0.105, 0.128)));
  // rear shell + neck cradle
  const back = new THREE.SphereGeometry(1, S(28), S(12), Math.PI, Math.PI, Math.PI * 0.42, Math.PI * 0.34);
  g.add(back, shell, new THREE.Matrix4().compose(V(0, 1.722, -0.012), new THREE.Quaternion(), V(0.114, 0.118, 0.122)));
  g.tube([V(-0.085, 1.632, -0.052), V(-0.05, 1.618, -0.098), V(0, 1.614, -0.11), V(0.05, 1.618, -0.098), V(0.085, 1.632, -0.052)], 0.017, S(10), shell, S(16));
  peak(g, 1.737, 0.102, 0.068, kit.cap, hb, S);
  // trim band & crest
  g.loft([{ c: V(0, 1.725, -0.006), rx: 0.119, rz: 0.13 }, { c: V(0, 1.739, -0.006), rx: 0.1185, rz: 0.129 }], S(36), { color: kit.accent, bone: hb }, [false, false]);
  g.ellipsoid(V(0, 1.775, 0.113), 0.021, 0.023, 0.006, { color: kit.accent, mat: 2, bone: hb }, 10, 8, new THREE.Euler(-0.55, 0, 0));
  // vents
  for (const [x, y, z, ry] of [[-0.05, 1.815, 0.03, -0.3], [0.05, 1.815, 0.03, 0.3], [0, 1.832, -0.02, 0], [-0.06, 1.8, -0.06, -0.5], [0.06, 1.8, -0.06, 0.5]]) g.box(V(x, y, z), 0.009, 0.006, 0.042, { color: INKC, bone: hb, noOutline: true }, new THREE.Euler(0.1, ry, -x * 6));
  // ear guards
  for (const s of [1, -1]) {
    g.ellipsoid(V(0.099 * s, 1.672, -0.008), 0.018, 0.052, 0.044, shell, S(14), S(12));
    g.ellipsoid(V(0.116 * s, 1.678, -0.008), 0.004, 0.012, 0.012, { color: INKC, bone: hb, noOutline: true }, 8, 6);
    // chin strap
    g.tube([V(0.098 * s, 1.635, 0.0), V(0.07 * s, 1.6, 0.055), V(0, 1.575, 0.09)], 0.005, 5, { color: INKC, bone: hb, noOutline: true }, 10);
  }
  // tubular steel grille: all bars sit below the eye line so eyes stay clear
  const steel: PartOpts = { color: 0xb9c3d6, mat: 2, bone: hb, noOutline: detail < 0.8 };
  for (const [y, w, z, r] of [[1.666, 0.1, 0.135, 0.0036], [1.636, 0.096, 0.14, 0.0034], [1.604, 0.082, 0.132, 0.0034]]) {
    g.tube([V(-w, y + 0.006, 0.03), V(-w * 0.72, y, z * 0.83), V(0, y - 0.003, z), V(w * 0.72, y, z * 0.83), V(w, y + 0.006, 0.03)], r, 6, steel, S(22));
  }
  for (const s of [1, -1]) g.tube([V(0.092 * s, 1.735, 0.07), V(0.069 * s, 1.67, 0.119), V(0.055 * s, 1.6, 0.118)], 0.0033, 6, steel, 10);
  g.tube([V(0, 1.663, 0.136), V(0, 1.633, 0.14), V(0, 1.6, 0.132)], 0.003, 6, steel, 6);
}

function pads(g: GeoBuilder, kit: Kit, role: Role, S: (n: number) => number) {
  const keeper = role === "keeper";
  for (const s of [1, -1]) {
    const th = s > 0 ? B.thL : B.thR, shb = s > 0 ? B.shL : B.shR;
    const x = 0.095 * s;
    const W = (_u: number, _v: number, p: THREE.Vector3): Weight => [shb, th, smooth(range(p.y, 0.47, 0.57))];
    const top = keeper ? 0.62 : 0.71;
    const shellRows = [[0.085, 0.062, 0.028, 0.02, 0.055], [0.18, 0.066, 0.036, 0.02, 0.05], [0.4, 0.077, 0.04, 0.022, 0.054], [0.5, 0.082, 0.046, 0.022, 0.06], [0.6, 0.079, 0.04, 0.022, 0.064], [top, 0.062, 0.022, 0.015, 0.068]];
    g.loft(profile(shellRows, S(18), x, 2.8), S(24), { color: PADW, bone: W });
    // vertical cane ribs below the knee
    for (let i = -2; i <= 2; i++) {
      const xx = x + i * 0.027;
      const zz = 0.092 - Math.abs(i) * 0.006;
      g.tube([V(xx, 0.1, zz - 0.012), V(xx, 0.25, zz), V(xx, 0.44, zz + 0.006)], 0.0125, S(8), { color: PADW, bone: shb }, S(8));
    }
    // knee roll bulges
    for (let j = 0; j < 3; j++) {
      const y = 0.47 + j * 0.047;
      g.tube([V(x - 0.085, y, 0.05), V(x - 0.052, y, 0.105), V(x, y, 0.116), V(x + 0.052, y, 0.105), V(x + 0.085, y, 0.05)], [0.012, 0.023, 0.025, 0.023, 0.012], S(10), { color: PADW, bone: W }, S(14));
    }
    // thigh flap ribs
    for (let i = -1; i <= 1; i++) g.tube([V(x + i * 0.033, 0.605, 0.097), V(x + i * 0.031, top - 0.01, 0.09)], 0.015, 8, { color: PADW, bone: th }, 4);
    // accent edging + outer side wing
    g.tube([V(x + s * 0.075, 0.1, 0.035), V(x + s * 0.092, 0.35, 0.028), V(x + s * 0.098, 0.52, 0.03), V(x + s * 0.082, top, 0.05)], [0.012, 0.022, 0.026, 0.012], 8, { color: PADW, bone: W }, 14);
    g.tube([V(x - 0.052, top - 0.002, 0.075), V(x, top + 0.014, 0.082), V(x + 0.052, top - 0.002, 0.075)], 0.01, 6, { color: kit.accent, bone: th }, 8);
    g.box(V(x, 0.3, 0.109), 0.03, 0.085, 0.006, { color: kit.accent, bone: shb, noOutline: true });
    // rear straps + buckles
    for (const y of [0.17, 0.36, 0.6]) {
      const bone = y > 0.52 ? th : shb;
      g.tube([V(x - 0.072, y, 0.035), V(x - 0.055, y, -0.048), V(x, y, -0.068), V(x + 0.055, y, -0.048), V(x + 0.072, y, 0.035)], 0.0085, 5, { color: INKC, bone }, 12);
      g.box(V(x + s * 0.07, y, -0.018), 0.012, 0.028, 0.026, { color: 0xc9ced8, mat: 2, bone });
    }
  }
}

function glove(g: GeoBuilder, bone: number, M: THREE.Matrix4, s: number, kit: Kit, S: (n: number) => number, keeper: boolean) {
  // local: Y = handle axis, Z = toward wrist. Fingers roll right around the handle.
  const L = (x: number, y: number, z: number) => V(x * s, y, z).applyMatrix4(M);
  const main = keeper ? kit.accent : PADW;
  const o: PartOpts = { color: main, bone };
  const trim: PartOpts = { color: keeper ? INKC : kit.accent, bone };
  const R = 0.031;
  for (let i = 0; i < 4; i++) {
    const y = -0.036 + i * 0.024;
    const arc = (a0: number, a1: number, r: number) => {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 4; k++) {
        const a = lerp(a0, a1, k / 4);
        pts.push(L(Math.sin(a) * r, y, Math.cos(a) * r));
      }
      return pts;
    };
    g.tube(arc(0.45, 2.3, R), [0.0128, 0.0142, 0.0126], S(9), o, S(9));
    g.tube(arc(2.45, 4.0, R - 0.001), [0.0124, 0.0132, 0.0108], S(9), o, S(8));
    g.tube(arc(4.1, 5.0, R - 0.003), [0.011, 0.01, 0.0075], S(8), i % 2 ? o : trim, 5);
  }
  // padded back of hand + palm cuff
  g.tube([L(0.012, -0.046, 0.04), L(0.016, 0, 0.047), L(0.012, 0.046, 0.04)], [0.019, 0.025, 0.019], S(10), o, 8);
  g.tube([L(-0.012, 0.035, 0.03), L(-0.032, 0.046, 0.006), L(-0.026, 0.05, -0.018)], [0.017, 0.015, 0.009], S(8), o, 8); // thumb
  const cx = V(1, 0, 0).transformDirection(M), cy = V(0, 1, 0).transformDirection(M);
  const cuff = (z: number, rx: number, ry: number): Ring => ({ c: L(0.006, 0, z), rx, rz: ry, x: cx, z: cy, p: 2.6 });
  // Batting cuff: starts in the glove, ends sleeved over the forearm. Its skin weight hands over from the glove to
  // the forearm across the wrist joint, so there is no seam or gap however the wrist bends.
  const tw = s > 0 ? B.twL : B.twR;
  const wristY = V(0, 0, WRIST).applyMatrix4(M).y;
  const cuffW = keeper ? bone : (_u: number, _v: number, p: THREE.Vector3): Weight => [bone, tw, smooth(range(p.y, wristY - 0.028, wristY + 0.008))];
  const cuffO: PartOpts = { color: main, bone: cuffW };
  g.loft([cuff(0.028, 0.027, 0.04), cuff(0.045, 0.029, 0.037), cuff(0.058, 0.03, 0.034), cuff(0.07, 0.0315, 0.033), cuff(0.084, 0.0335, 0.034), cuff(0.1, 0.035, 0.0355), cuff(0.112, 0.0335, 0.0345)], S(16), cuffO);
  g.loft([cuff(0.084, 0.035, 0.036), cuff(0.1, 0.0368, 0.0375)], S(16), { color: trim.color, bone: cuffW }, [false, false]);
  if (keeper) {
    g.ellipsoid(L(0, -0.015, 0.022), 0.062, 0.072, 0.034, o, S(16), S(10), new THREE.Euler().setFromRotationMatrix(M));
    g.tube([L(-0.02, 0.06, 0.01), L(-0.075, 0.06, -0.01), L(-0.052, -0.02, 0.005)], 0.012, 8, trim, 10);
  }
}

function bareHand(g: GeoBuilder, bone: number, M: THREE.Matrix4, s: number, skin: number, S: (n: number) => number) {
  const L = (x: number, y: number, z: number) => V(x * s, y, z).applyMatrix4(M);
  const o: PartOpts = { color: skin, mat: 3, bone };
  g.tube([L(0, 0, 0.048), L(0, 0, 0.018), L(0, 0, -0.012)], [0.026, 0.031, 0.026], S(10), o, 6);
  for (let i = 0; i < 4; i++) {
    const y = -0.027 + i * 0.018;
    g.tube([L(0, y * 0.8, -0.002), L(0.004, y, -0.04), L(-0.008, y * 1.05, -0.066 + Math.abs(i - 1.5) * 0.006)], [0.011, 0.0095, 0.0068], S(7), o, 6);
  }
  g.tube([L(-0.004, 0.026, 0.022), L(-0.016, 0.047, -0.004), L(-0.02, 0.052, -0.032)], [0.013, 0.01, 0.0072], S(7), o, 6);
}

export const BAT = { len: 0.86, shoulder: 0.29, halfW: 0.054, sweet: 0.66, face: 0.016 };

function bat(g: GeoBuilder, kit: Kit, S: (n: number) => number) {
  const bone = B.bat;
  // handle with criss-cross rubber grip
  g.loft(
    Array.from({ length: S(36) + 1 }, (_, i) => {
      const t = i / S(36), y = t * 0.3;
      const r = 0.0165 + (i % 2 ? 0.0009 : 0) + (t < 0.04 ? 0.004 : 0);
      return { c: V(0, y, 0), rx: r, rz: r };
    }),
    S(14), { color: (u, _v, p) => ((Math.floor(u * 8 + p.y * 70) + Math.floor(u * 8 - p.y * 70)) % 2 ? kit.accent : INKC), bone },
  );
  // blade: flat face (+z), bevelled edges, raised spine that swells low
  type Sec = [number, number, number, number]; // y, halfW, faceZ, spineZ
  const secs: Sec[] = [
    [0.275, 0.018, 0.012, 0.016], [0.305, 0.04, 0.015, 0.022], [0.34, 0.052, 0.016, 0.024], [0.45, 0.054, 0.016, 0.03], [0.56, 0.054, 0.016, 0.041], [0.66, 0.054, 0.016, 0.048],
    [0.74, 0.054, 0.015, 0.045], [0.81, 0.053, 0.014, 0.03], [0.845, 0.048, 0.012, 0.02], [0.862, 0.032, 0.008, 0.012],
  ];
  const profileAt = (w: number, f: number, sp: number): [number, number][] => [
    [0, f + 0.001], [w * 0.72, f], [w, f * 0.45], [w, -f * 0.4], [w * 0.55, -sp * 0.66], [0, -sp], [-w * 0.55, -sp * 0.66], [-w, -f * 0.4], [-w, f * 0.45], [-w * 0.72, f], [0, f + 0.001],
  ];
  const n = 11;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  // flat-shaded facets (duplicate verts per facet) give a crisp bevel highlight
  for (let i = 0; i < secs.length - 1; i++) {
    const a = profileAt(secs[i][1], secs[i][2], secs[i][3]), b = profileAt(secs[i + 1][1], secs[i + 1][2], secs[i + 1][3]);
    for (let j = 0; j < n - 1; j++) {
      const s = pos.length / 3;
      pos.push(a[j][0], secs[i][0], a[j][1], a[j + 1][0], secs[i][0], a[j + 1][1], b[j][0], secs[i + 1][0], b[j][1], b[j + 1][0], secs[i + 1][0], b[j + 1][1]);
      uv.push(j / n, i / 10, (j + 1) / n, i / 10, j / n, (i + 1) / 10, (j + 1) / n, (i + 1) / 10);
      idx.push(s, s + 1, s + 2, s + 1, s + 3, s + 2);
    }
  }
  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  bg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  bg.setIndex(idx);
  bg.computeVertexNormals();
  g.add(bg, { color: (_u, _v, p) => (p.y > 0.842 ? INKC : 0xf0cd92), mat: 1, bone });
  // toe end cap
  g.ellipsoid(V(0, 0.861, -0.002), 0.031, 0.005, 0.011, { color: INKC, bone }, 10, 6);
  // cane splice (V) and fictional stickers
  g.tube([V(-0.03, 0.385, 0.0185), V(0, 0.3, 0.018), V(0.03, 0.385, 0.0185)], 0.0028, 5, { color: 0x9a6a38, bone, noOutline: true }, 10);
  g.box(V(0, 0.45, 0.0182), 0.07, 0.09, 0.0016, { color: kit.accent, bone, noOutline: true });
  g.box(V(0.0, 0.452, 0.0194), 0.085, 0.022, 0.0016, { color: INKC, bone, noOutline: true }, new THREE.Euler(0, 0, 0.55));
  for (const s of [1, -1]) g.box(V(s * 0.022, 0.6, -0.04), 0.03, 0.17, 0.0016, { color: kit.accent, bone, noOutline: true }, new THREE.Euler(0, s * -0.42, 0));
}

/** Jersey decal canvas: panels, piping, placket, crest, squad name and number. */
export function jerseyTexture(kit: Kit, name: string, num: number, umpire = false) {
  const W = 1024, H = 512;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const x = c.getContext("2d")!;
  const hex = (n: number) => "#" + n.toString(16).padStart(6, "0");
  x.fillStyle = hex(kit.shirt);
  x.fillRect(0, 0, W, H);
  // side panels + piping
  for (const u of [0.25, 0.75]) {
    x.fillStyle = hex(kit.trim);
    x.beginPath();
    x.moveTo((u - 0.035) * W, H); x.lineTo((u + 0.035) * W, H); x.lineTo((u + 0.055) * W, H * 0.28); x.lineTo((u - 0.055) * W, H * 0.28);
    x.fill();
    x.strokeStyle = hex(kit.accent); x.lineWidth = 7;
    for (const s of [-1, 1]) { x.beginPath(); x.moveTo((u + s * 0.045) * W, H); x.lineTo((u + s * 0.07) * W, H * 0.22); x.stroke(); }
  }
  // seams
  x.strokeStyle = "rgba(20,16,40,0.55)"; x.lineWidth = 3; x.setLineDash([10, 5]);
  for (const u of [0.18, 0.32, 0.68, 0.82]) { x.beginPath(); x.moveTo(u * W, H); x.lineTo(u * W, H * 0.12); x.stroke(); }
  x.beginPath(); x.moveTo(0, H * 0.06); x.lineTo(W, H * 0.06); x.stroke();
  x.setLineDash([]);
  const front = (dx: number, fn: () => void) => { for (const o of [0, W]) { x.save(); x.translate(o + dx, 0); fn(); x.restore(); } };
  // placket
  front(0, () => {
    x.fillStyle = hex(kit.trim); x.fillRect(-13, 0, 26, H * 0.33);
    x.fillStyle = hex(kit.accent);
    if (!umpire) for (let i = 0; i < 3; i++) { x.beginPath(); x.arc(0, 36 + i * 44, 6, 0, 7); x.fill(); }
    else for (let i = 0; i < 6; i++) { x.fillStyle = "rgba(20,16,40,.6)"; x.beginPath(); x.arc(0, 36 + i * 62, 5, 0, 7); x.fill(); }
  });
  if (!umpire) {
    // chest crest (left breast) and chest band
    front(78, () => {
      const y = H * 0.27;
      x.fillStyle = hex(kit.accent);
      x.beginPath(); x.moveTo(-28, y - 34); x.lineTo(28, y - 34); x.lineTo(26, y + 8); x.lineTo(0, y + 36); x.lineTo(-26, y + 8); x.closePath(); x.fill();
      x.fillStyle = hex(kit.trim);
      x.beginPath(); x.moveTo(-16, y + 8); x.lineTo(0, y - 24); x.lineTo(16, y + 8); x.lineTo(0, y - 2); x.fill();
    });
    front(0, () => {
      x.fillStyle = hex(kit.accent); x.fillRect(-150, H * 0.5, 137, 14); x.fillRect(13, H * 0.5, 137, 14);
    });
    x.textAlign = "center"; x.textBaseline = "middle";
    x.fillStyle = hex(kit.accent); x.strokeStyle = "#17132e"; x.lineWidth = 6; x.lineJoin = "round";
    x.font = "900 46px 'Arial Black', Impact, sans-serif";
    x.strokeText(name.toUpperCase(), W * 0.5, H * 0.24, 250); x.fillText(name.toUpperCase(), W * 0.5, H * 0.24, 250);
    x.font = "900 150px 'Arial Black', Impact, sans-serif";
    x.lineWidth = 10;
    x.strokeText(String(num), W * 0.5, H * 0.49); x.fillText(String(num), W * 0.5, H * 0.49);
  }
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  return t;
}
