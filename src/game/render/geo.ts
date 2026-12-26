/** Procedural mesh builder: lofted cross-sections, lathe, sweeps; merged into one (skinnable) BufferGeometry. */
import * as THREE from "three";
import { LAYER_CAST } from "./pipeline";
import { celMaterial, outlineMaterial, type CelOpts } from "./materials";

export type Col = number | ((u: number, v: number, p: THREE.Vector3) => number);
export type Weight = [number, number, number?]; // boneA, boneB, weight of B
export interface PartOpts {
  color: Col;
  mat?: number;
  bone?: number | ((u: number, v: number, p: THREE.Vector3) => Weight);
  sway?: (u: number, v: number, p: THREE.Vector3) => number;
  blink?: number; // eye centre y (bind space)
  noOutline?: boolean;
  uv?: (u: number, v: number, p: THREE.Vector3) => [number, number];
}
export interface Ring { c: THREE.Vector3; rx: number; rz: number; x?: THREE.Vector3; z?: THREE.Vector3; p?: number; zb?: number }

const tmpC = new THREE.Color();

export class GeoBuilder {
  pos: number[] = []; nor: number[] = []; col: number[] = []; mat: number[] = []; uv: number[] = [];
  noOut: boolean[] = [];
  si: number[] = []; sw: number[] = []; blink: number[] = []; sway: number[] = []; idx: number[] = [];

  /** Append an indexed geometry (positions already in bind space). uvs from geometry used as (u,v). */
  add(g: THREE.BufferGeometry, o: PartOpts, m?: THREE.Matrix4) {
    if (!g.index) {
      const n = g.getAttribute("position").count;
      g.setIndex([...Array(n).keys()]);
    }
    if (m) {
      g.applyMatrix4(m);
    }
    if (!g.getAttribute("normal")) g.computeVertexNormals();
    const P = g.getAttribute("position"), N = g.getAttribute("normal"), U = g.getAttribute("uv");
    const base = this.pos.length / 3;
    const p = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i);
      const u = U ? U.getX(i) : 0, v = U ? U.getY(i) : 0;
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(N.getX(i), N.getY(i), N.getZ(i));
      tmpC.setHex(typeof o.color === "function" ? o.color(u, v, p) : o.color);
      this.col.push(tmpC.r, tmpC.g, tmpC.b);
      this.mat.push(o.mat ?? 0);
      this.noOut.push(!!o.noOutline);
      const uv = o.uv ? o.uv(u, v, p) : [u, v];
      this.uv.push(uv[0], uv[1]);
      const b = typeof o.bone === "function" ? o.bone(u, v, p) : ([o.bone ?? 0, 0, 0] as Weight);
      this.si.push(b[0], b[1], 0, 0);
      const w = b[2] ?? 0;
      this.sw.push(1 - w, w, 0, 0);
      this.blink.push(o.blink !== undefined ? p.y - o.blink : 0);
      this.sway.push(o.sway ? o.sway(u, v, p) : 0);
    }
    const I = g.index!;
    const flip = m ? m.determinant() < 0 : false;
    for (let i = 0; i < I.count; i += 3) {
      const a = base + I.getX(i), b = base + I.getX(i + 1), c = base + I.getX(i + 2);
      if (flip) this.idx.push(a, c, b);
      else this.idx.push(a, b, c);
    }
    g.dispose();
    return this;
  }

  /** Loft superellipse rings. u = around (0..1, 0 = front/+z), v = along (0..1). */
  loft(rings: Ring[], seg: number, o: PartOpts, cap: [boolean, boolean] = [true, true]) {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    const dX = new THREE.Vector3(1, 0, 0), dZ = new THREE.Vector3(0, 0, 1);
    const R = rings.length;
    const push = (r: Ring, a: number, v: number, s = 1) => {
      const e = 2 / (r.p ?? 2);
      const sn = Math.sin(a), cs = Math.cos(a);
      const x = Math.sign(sn) * Math.abs(sn) ** e * r.rx * s;
      const z = Math.sign(cs) * Math.abs(cs) ** e * (cs < 0 && r.zb !== undefined ? r.zb : r.rz) * s;
      const p = r.c.clone().addScaledVector(r.x ?? dX, x).addScaledVector(r.z ?? dZ, z);
      pos.push(p.x, p.y, p.z);
      uv.push(a / (Math.PI * 2), v);
    };
    for (let i = 0; i < R; i++) for (let j = 0; j <= seg; j++) push(rings[i], (j / seg) * Math.PI * 2, i / (R - 1));
    // orientation: compare ring progression with x × z
    const r0 = rings[0], r1 = rings[R - 1];
    const axis = r1.c.clone().sub(r0.c);
    const n = (r0.z ?? dZ).clone().cross(r0.x ?? dX);
    const flip = n.dot(axis) > 0;
    const tri = (a: number, b: number, c: number) => (flip ? idx.push(a, c, b) : idx.push(a, b, c));
    for (let i = 0; i < R - 1; i++)
      for (let j = 0; j < seg; j++) {
        const a = i * (seg + 1) + j, b = a + 1, c = a + seg + 1, d = c + 1;
        tri(a, c, b);
        tri(b, c, d);
      }
    const capRing = (i: number, end: boolean) => {
      const r = rings[i];
      const nb = rings[end ? i - 1 : i + 1];
      const out = r.c.clone().sub(nb.c).normalize().multiplyScalar(Math.min(r.rx, r.rz) * 0.35);
      const start = pos.length / 3;
      for (let j = 0; j <= seg; j++) push(r, (j / seg) * Math.PI * 2, end ? 1 : 0);
      const c = pos.length / 3;
      pos.push(r.c.x + out.x, r.c.y + out.y, r.c.z + out.z);
      uv.push(0.5, end ? 1 : 0);
      for (let j = 0; j < seg; j++) {
        if (end) tri(start + j, c, start + j + 1);
        else tri(start + j, start + j + 1, c);
      }
    };
    if (cap[0]) capRing(0, false);
    if (cap[1]) capRing(R - 1, true);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    // weld seam normals
    const N = g.getAttribute("normal");
    for (let i = 0; i < R; i++) {
      const a = i * (seg + 1), b = a + seg;
      const v = new THREE.Vector3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize();
      N.setXYZ(a, v.x, v.y, v.z);
      N.setXYZ(b, v.x, v.y, v.z);
    }
    return this.add(g, o);
  }

  /** Smooth tube through points with varying radius. */
  tube(pts: THREE.Vector3[], radius: number | number[], seg: number, o: PartOpts, steps = 12) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const rings: Ring[] = [];
    let prevX: THREE.Vector3 | null = null;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const c = curve.getPoint(t), tan = curve.getTangent(t).normalize();
      let x: THREE.Vector3 = prevX ? prevX.clone() : Math.abs(tan.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      x.addScaledVector(tan, -x.dot(tan)).normalize();
      prevX = x;
      const z = x.clone().cross(tan).normalize();
      let r: number;
      if (Array.isArray(radius)) {
        const f = t * (radius.length - 1), k = Math.min(radius.length - 2, Math.floor(f));
        r = radius[k] + (radius[k + 1] - radius[k]) * (f - k);
      } else r = radius;
      rings.push({ c, rx: r, rz: r, x, z });
    }
    return this.loft(rings, seg, o);
  }

  ellipsoid(c: THREE.Vector3, rx: number, ry: number, rz: number, o: PartOpts, ws = 14, hs = 10, rot?: THREE.Euler) {
    const g = new THREE.SphereGeometry(1, ws, hs);
    const m = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(rot ?? new THREE.Euler()), new THREE.Vector3(rx, ry, rz));
    return this.add(g, o, m);
  }

  box(c: THREE.Vector3, sx: number, sy: number, sz: number, o: PartOpts, rot?: THREE.Euler) {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    const m = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromEuler(rot ?? new THREE.Euler()), new THREE.Vector3(1, 1, 1));
    return this.add(g, o, m);
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    const A = (name: string, arr: number[], n: number) => g.setAttribute(name, new THREE.Float32BufferAttribute(arr, n));
    A("position", this.pos, 3); A("normal", this.nor, 3); A("aColor", this.col, 3); A("aMat", this.mat, 1); A("uv", this.uv, 2);
    A("skinWeight", this.sw, 4); A("aBlink", this.blink, 1); A("aSway", this.sway, 1);
    g.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(this.si, 4));
    // smoothed outline normals by welded position
    const map = new Map<string, [number, number, number]>();
    const key = (i: number) => `${Math.round(this.pos[i * 3] * 2000)},${Math.round(this.pos[i * 3 + 1] * 2000)},${Math.round(this.pos[i * 3 + 2] * 2000)}`;
    const n = this.pos.length / 3;
    const keys: string[] = [];
    for (let i = 0; i < n; i++) {
      const k = key(i);
      keys.push(k);
      const e = map.get(k) ?? [0, 0, 0];
      e[0] += this.nor[i * 3]; e[1] += this.nor[i * 3 + 1]; e[2] += this.nor[i * 3 + 2];
      map.set(k, e);
    }
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const e = map.get(keys[i])!;
      const l = Math.hypot(...e) || 1;
      if (this.noOut[i]) out.push(0, 0, 0);
      else out.push(e[0] / l, e[1] / l, e[2] / l);
    }
    A("aOut", out, 3);
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

/** A cel mesh with its inverted-hull outline, registered as a shadow caster. */
export function celMesh(geo: THREE.BufferGeometry, o: CelOpts & { outline?: number; max?: number; cast?: boolean } = {}) {
  const mesh = new THREE.Mesh(geo, celMaterial(o));
  if (o.cast !== false) mesh.layers.enable(LAYER_CAST);
  if (o.outline !== 0) {
    const hull = new THREE.Mesh(geo, outlineMaterial(o.outline ?? 1.4, o.max ?? 0.014));
    hull.name = "hull";
    mesh.add(hull);
  }
  return mesh;
}
