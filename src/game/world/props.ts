/** Stumps with flying zing bails, the ball, speed ribbon and stylised impact VFX. */
import * as THREE from "three";
import { GeoBuilder, celMesh } from "../render/geo";
import { celMaterial, flatMaterial } from "../render/materials";
import { V, rng } from "../math";

export const BALL_R = 0.036;

export class Wicket {
  group = new THREE.Group();
  stumps: THREE.Group[] = [];
  bails: THREE.Mesh[] = [];
  private vel: { v: THREE.Vector3; w: THREE.Vector3 }[] = [];
  private tilt: { ax: number; az: number; vx: number; vz: number }[] = [];
  broken = false;
  private t = 0;
  private zing: THREE.ShaderMaterial[] = [];
  constructor(public z: number) {
    for (let i = 0; i < 3; i++) {
      const g = new GeoBuilder();
      g.loft(
        [0, 0.05, 0.5, 0.56, 0.6, 0.64, 0.7, 0.71].map((y) => ({ c: V(0, y, 0), rx: y > 0.7 ? 0.012 : 0.019, rz: y > 0.7 ? 0.012 : 0.019 })),
        14, { color: (_u, _v, p) => (p.y > 0.52 && p.y < 0.62 ? 0xff5a47 : 0xfff1c8), mat: 1 },
      );
      const s = new THREE.Group();
      s.add(celMesh(g.build(), { outline: 1.3, max: 0.008 }));
      s.position.set((i - 1) * 0.096, 0, 0);
      this.stumps.push(s);
      this.group.add(s);
    }
    for (let i = 0; i < 2; i++) {
      const g = new GeoBuilder();
      g.tube([V(-0.052, 0, 0), V(-0.03, 0, 0), V(0, 0, 0), V(0.03, 0, 0), V(0.052, 0, 0)], [0.006, 0.014, 0.011, 0.014, 0.006], 10, { color: 0xffd98a, mat: 2 }, 14);
      const b = celMesh(g.build(), { outline: 1.2, max: 0.007 });
      this.zing.push(b.material as THREE.ShaderMaterial);
      this.bails.push(b);
      this.group.add(b);
    }
    this.group.position.z = z;
    this.reset();
  }
  reset() {
    this.broken = false;
    this.t = 0;
    this.stumps.forEach((s) => s.rotation.set(0, 0, 0));
    this.tilt = this.stumps.map(() => ({ ax: 0, az: 0, vx: 0, vz: 0 }));
    this.bails.forEach((b, i) => {
      b.position.set((i - 0.5) * 0.098, 0.722, 0);
      b.rotation.set(0, 0, 0);
    });
    this.vel = this.bails.map(() => ({ v: V(), w: V() }));
    this.zing.forEach((m) => (m.uniforms.uFlash.value = 0));
  }
  /** Physics-driven break: impact point (local x), ball velocity. */
  hit(x: number, v: THREE.Vector3) {
    if (this.broken) return;
    this.broken = true;
    const speed = v.length();
    this.stumps.forEach((s, i) => {
      const d = Math.abs(s.position.x - x);
      const k = Math.max(0, 1 - d / 0.12);
      this.tilt[i] = { ax: 0, az: 0, vx: Math.sign(v.z) * k * speed * 0.3, vz: -(s.position.x - x) * k * speed * 1.2 + v.x * k * 0.2 };
    });
    this.bails.forEach((b, i) => {
      const s = b.position.x - x;
      this.vel[i].v.set(s * 9 + v.x * 0.1, 2.6 + speed * 0.06 - Math.abs(s) * 4, v.z * 0.07);
      this.vel[i].w.set(9 + i * 5, 4, s * 120);
    });
  }
  update(dt: number) {
    if (!this.broken) return;
    this.t += dt;
    this.stumps.forEach((s, i) => {
      const t = this.tilt[i];
      if (t.vx || t.vz) {
        t.vx *= Math.exp(-dt * 2.5); t.vz *= Math.exp(-dt * 2.5);
        t.ax += t.vx * dt; t.az += t.vz * dt;
        t.ax = Math.max(-1.45, Math.min(1.45, t.ax + Math.sign(t.ax) * dt * 1.4 * Math.abs(Math.sin(t.ax)) * 3));
        s.rotation.set(t.ax, 0, t.az);
      }
    });
    this.bails.forEach((b, i) => {
      const { v, w } = this.vel[i];
      v.y -= 9.8 * dt;
      b.position.addScaledVector(v, dt);
      b.rotation.x += w.x * dt; b.rotation.y += w.y * dt; b.rotation.z += w.z * dt;
      if (b.position.y < 0.015) {
        b.position.y = 0.015; v.y = Math.abs(v.y) * 0.3; v.multiplyScalar(0.6); w.multiplyScalar(0.5);
        b.rotation.x = 0; b.rotation.z = 0;
      }
    });
    // zing: LED flash
    const f = this.t < 1.6 ? (Math.sin(this.t * 40) > 0 ? 0.85 : 0.15) : 0;
    this.zing.forEach((m) => {
      m.uniforms.uFlash.value = 0;
      (m.uniforms.uShine.value as number) = 1;
    });
    this.bails.forEach((b) => b.scale.setScalar(1 + f * 0.25));
    this.zing.forEach((m) => (m.uniforms.uFlash.value = f * 0.8));
  }
  state(): number[] {
    return [...this.stumps.flatMap((s) => [s.rotation.x, s.rotation.z]), ...this.bails.flatMap((b) => [...b.position.toArray(), b.rotation.x, b.rotation.y, b.rotation.z])];
  }
  restore(a: number[]) {
    this.stumps.forEach((s, i) => s.rotation.set(a[i * 2], 0, a[i * 2 + 1]));
    this.bails.forEach((b, i) => {
      const k = 6 + i * 6;
      b.position.set(a[k], a[k + 1], a[k + 2]);
      b.rotation.set(a[k + 3], a[k + 4], a[k + 5]);
    });
  }
}

export class BallView {
  group = new THREE.Group();
  private spin = new THREE.Group();
  mat: THREE.ShaderMaterial;
  constructor() {
    const g = new GeoBuilder();
    g.ellipsoid(V(0, 0, 0), BALL_R, BALL_R, BALL_R, { color: 0xfffbf0, mat: 5 }, 24, 18);
    const seam = new THREE.TorusGeometry(BALL_R * 0.995, BALL_R * 0.085, 6, 36);
    g.add(seam, { color: 0xc8283c, mat: 5 }, new THREE.Matrix4().makeRotationY(Math.PI / 2));
    for (const s of [-1, 1]) g.add(new THREE.TorusGeometry(BALL_R * 0.975, BALL_R * 0.035, 4, 36), { color: 0x2a2450, mat: 5 }, new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(s * BALL_R * 0.21, 0, 0));
    const mesh = celMesh(g.build(), { outline: 1.7, max: 0.02 });
    this.mat = mesh.material as THREE.ShaderMaterial;
    this.spin.add(mesh);
    this.group.add(this.spin);
  }
  /** Keep a readable minimum on-screen size on long lenses. */
  update(camera: THREE.PerspectiveCamera, viewH: number) {
    const d = camera.position.distanceTo(this.group.position);
    const px = ((BALL_R * 2) / (2 * d * Math.tan((camera.fov * Math.PI) / 360))) * viewH;
    this.group.scale.setScalar(Math.min(2.6, Math.max(1.15, 9 / px)));
  }
  roll(axis: THREE.Vector3, angle: number) {
    this.spin.rotateOnWorldAxis(axis, angle);
  }
  setSeam(tilt: number) {
    this.spin.rotation.set(0, tilt, 0);
  }
}

const TRAIL = 28;
export class Trail {
  mesh: THREE.Mesh;
  private pts: THREE.Vector3[] = [];
  private mat: THREE.ShaderMaterial;
  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 3), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(TRAIL * 2 * 2), 2));
    const idx: number[] = [];
    for (let i = 0; i < TRAIL - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { uColor: { value: new THREE.Color(0x9fe8ff) }, uHot: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*viewMatrix*vec4(position,1.0); }`,
      fragmentShader: `precision highp float; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; uniform vec3 uColor; uniform float uHot; varying vec2 vUv;
        void main(){ float a = (1.0-vUv.x); float core = step(abs(vUv.y-0.5), 0.17);
          o0 = vec4(mix(uColor, vec3(1.0,0.97,0.85), core*(0.6+uHot*0.4)), a*a*(core>0.5?0.95:0.62)); o1 = vec4(0.0); }`,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.mat.blending = THREE.CustomBlending;
    this.mat.blendSrc = THREE.SrcAlphaFactor;
    this.mat.blendDst = THREE.OneMinusSrcAlphaFactor;
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.renderOrder = 5;
  }
  setColor(hex: number, hot: number) {
    this.mat.uniforms.uColor.value.setHex(hex);
    this.mat.uniforms.uHot.value = hot;
  }
  clear() {
    this.pts.length = 0;
    this.mesh.visible = false;
  }
  push(p: THREE.Vector3) {
    this.pts.unshift(p.clone());
    if (this.pts.length > TRAIL) this.pts.pop();
  }
  update(camera: THREE.Camera, width: number) {
    if (this.pts.length < 3) { this.mesh.visible = false; return; }
    this.mesh.visible = true;
    const pos = this.mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const uv = this.mesh.geometry.getAttribute("uv") as THREE.BufferAttribute;
    const side = V(), dir = V(), view = V();
    for (let i = 0; i < TRAIL; i++) {
      const j = Math.min(i, this.pts.length - 1);
      const p = this.pts[j];
      dir.subVectors(this.pts[Math.max(0, j - 1)], this.pts[Math.min(this.pts.length - 1, j + 1)]);
      view.subVectors(camera.position, p);
      side.crossVectors(dir, view).normalize();
      const t = j / (this.pts.length - 1);
      const w = width * (1 - t) * (0.35 + 0.65 * Math.min(1, i / 2));
      pos.setXYZ(i * 2, p.x + side.x * w, p.y + side.y * w, p.z + side.z * w);
      pos.setXYZ(i * 2 + 1, p.x - side.x * w, p.y - side.y * w, p.z - side.z * w);
      uv.setXY(i * 2, t, 0);
      uv.setXY(i * 2 + 1, t, 1);
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
  }
}

interface Part { p: THREE.Vector3; v: THREE.Vector3; life: number; max: number; size: number; grow: number; grav: number; drag: number; color: THREE.Color; spin: number; flat: number }
class Pool {
  mesh: THREE.InstancedMesh;
  parts: Part[] = [];
  private dummy = new THREE.Object3D();
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, public cap: number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, cap);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  }
  add(p: Part) {
    if (this.parts.length >= this.cap) this.parts.shift();
    this.parts.push(p);
  }
  update(dt: number) {
    let n = 0;
    this.parts = this.parts.filter((q) => (q.life += dt) < q.max);
    for (const q of this.parts) {
      q.v.y -= q.grav * dt;
      q.v.multiplyScalar(Math.exp(-q.drag * dt));
      q.p.addScaledVector(q.v, dt);
      if (q.p.y < 0.01) { q.p.y = 0.01; q.v.set(q.v.x * 0.5, 0, q.v.z * 0.5); }
      const k = q.life / q.max;
      const s = q.size * (1 + q.grow * (1 - (1 - k) ** 3)) * (k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1);
      this.dummy.position.copy(q.p);
      this.dummy.rotation.set(q.spin * q.life, q.spin * q.life * 1.3, q.spin);
      this.dummy.scale.set(s, s * q.flat, s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(n, this.dummy.matrix);
      this.mesh.setColorAt(n, q.color);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

export class Vfx {
  group = new THREE.Group();
  private puffs: Pool;
  private chips: Pool;
  private sparks: Pool;
  private ring: THREE.Mesh;
  private ringT = 1;
  private r = rng(99);
  constructor() {
    const white = 0xffffff;
    const puff = new GeoBuilder().add(new THREE.IcosahedronGeometry(1, 1), { color: white, mat: 4 }).build();
    const chip = new GeoBuilder().add(new THREE.TetrahedronGeometry(1), { color: white, mat: 4 }).build();
    const spark = new GeoBuilder().add(new THREE.OctahedronGeometry(1), { color: white }).build();
    this.puffs = new Pool(puff, celMaterial({ edge: 0 }), 220);
    this.chips = new Pool(chip, celMaterial({ edge: 0 }), 260);
    const sm = celMaterial({ edge: 0 });
    sm.uniforms.uFlash.value = 0;
    this.sparks = new Pool(spark, sm, 400);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 48), flatMaterial(null, 0xfff4c8, 0, false));
    (this.ring.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    this.ring.visible = false;
    this.group.add(this.puffs.mesh, this.chips.mesh, this.sparks.mesh, this.ring);
  }
  private rv(s: number) {
    return V((this.r() - 0.5) * s, (this.r() - 0.5) * s, (this.r() - 0.5) * s);
  }
  dust(at: THREE.Vector3, color: number, n: number, speed: number, size = 0.05) {
    for (let i = 0; i < n; i++) {
      const a = this.r() * 6.28;
      this.puffs.add({ p: at.clone().add(this.rv(0.1)), v: V(Math.cos(a) * speed * this.r(), this.r() * speed * 0.7, Math.sin(a) * speed * this.r()), life: 0, max: 0.35 + this.r() * 0.35, size: size * (0.45 + this.r() * 0.6), grow: 1.4, grav: -0.2, drag: 5, color: new THREE.Color(color), spin: this.r(), flat: 0.7 });
    }
  }
  divots(at: THREE.Vector3, color: number, n: number) {
    for (let i = 0; i < n; i++) this.chips.add({ p: at.clone(), v: V((this.r() - 0.5) * 3, 1 + this.r() * 2.4, (this.r() - 0.5) * 3), life: 0, max: 0.8, size: 0.018 + this.r() * 0.02, grow: 0, grav: 9.8, drag: 0.5, color: new THREE.Color(color), spin: this.r() * 14, flat: 0.5 });
  }
  burst(at: THREE.Vector3, n = 36) {
    for (let i = 0; i < n; i++) {
      const v = this.rv(2).normalize().multiplyScalar(3 + this.r() * 4);
      this.sparks.add({ p: at.clone(), v, life: 0, max: 0.2 + this.r() * 0.25, size: 0.016 + this.r() * 0.016, grow: 0, grav: 4, drag: 4, color: new THREE.Color(this.r() < 0.6 ? 0xfff2b0 : 0xffffff), spin: 8, flat: 1 });
    }
    this.ring.position.copy(at);
    this.ringT = 0;
  }
  fireworks(center: THREE.Vector3) {
    const palette = [0xffc24d, 0xff6a4d, 0x4fe0d6, 0xffffff, 0xd86aff];
    for (let b = 0; b < 6; b++) {
      const c = center.clone().add(V((this.r() - 0.5) * 36, 12 + this.r() * 14, (this.r() - 0.5) * 20));
      const col = new THREE.Color(palette[b % palette.length]);
      for (let i = 0; i < 46; i++) this.sparks.add({ p: c.clone(), v: this.rv(2).normalize().multiplyScalar(9), life: -b * 0.0, max: 1 + this.r() * 0.6, size: 0.22, grow: 0, grav: 3, drag: 1.6, color: col, spin: 4, flat: 1 });
    }
  }
  confetti(center: THREE.Vector3) {
    for (let i = 0; i < 180; i++) this.chips.add({ p: center.clone().add(V((this.r() - 0.5) * 8, 4 + this.r() * 3, (this.r() - 0.5) * 6)), v: this.rv(2), life: 0, max: 3 + this.r() * 2, size: 0.07, grow: 0, grav: 1.4, drag: 1.2, color: new THREE.Color([0xffc24d, 0xff6a4d, 0x4fe0d6, 0xffffff][i % 4]), spin: 6 + this.r() * 8, flat: 0.15 });
  }
  /** quantised dew / equipment glint */
  glint(at: THREE.Vector3) {
    this.sparks.add({ p: at.clone(), v: V(0, 0, 0), life: 0, max: 0.25, size: 0.022, grow: 0.6, grav: 0, drag: 0, color: new THREE.Color(0xffffff), spin: 2, flat: 2.2 });
  }
  update(dt: number, camera: THREE.Camera) {
    this.puffs.update(dt);
    this.chips.update(dt);
    this.sparks.update(dt);
    this.ringT += dt / 0.16;
    this.ring.visible = this.ringT < 1;
    if (this.ring.visible) {
      this.ring.quaternion.copy(camera.quaternion);
      this.ring.scale.setScalar(0.05 + this.ringT * 0.3);
      (this.ring.material as THREE.ShaderMaterial).uniforms.uColor.value.setRGB(1, 1 - this.ringT * 0.3, 0.8 - this.ringT * 0.6);
    }
  }
}
