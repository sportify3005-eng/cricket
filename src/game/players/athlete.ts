/** A renderable athlete: two LOD skinned meshes + hulls sharing one 18-bone skeleton. */
import * as THREE from "three";
import { celMaterial, outlineMaterial } from "../render/materials";
import { LAYER_CAST } from "../render/pipeline";
import { buildAthlete, jerseyTexture, type Kit, type Look, type Role } from "./body";
import { BONES, newPose, restMatrices, solve, type Pose, type Solved } from "./rig";
import { V, Spring } from "../math";

export class Athlete {
  group = new THREE.Group();
  bones: THREE.Bone[] = [];
  lods: THREE.SkinnedMesh[] = [];
  mats: THREE.ShaderMaterial[] = [];
  pose: Pose = newPose();
  info: Solved = { head: V(), chest: V(), handL: V(), handR: V(), batPos: V(), batDir: V(0, -1, 0), batFace: V(0, 0, 1) };
  readonly boneMatrices: THREE.Matrix4[];
  private matrices = Array.from({ length: BONES }, () => new THREE.Matrix4());
  private hemX = new Spring(90);
  private hemZ = new Spring(90);
  private lastPos = V();
  private lastYaw = 0;
  private blinkT = 1 + Math.random() * 3;
  role: Role;
  constructor(role: Role, kit: Kit, look: Look, name: string, num: number) {
    this.role = role;
    this.boneMatrices = this.matrices;
    for (let i = 0; i < BONES; i++) {
      const b = new THREE.Bone();
      b.matrixAutoUpdate = false;
      this.bones.push(b);
      this.group.add(b);
    }
    const inverses = restMatrices().map((m) => m.clone().invert());
    const skeleton = new THREE.Skeleton(this.bones, inverses);
    const decal = jerseyTexture(kit, name, num, role === "umpire");
    for (const detail of [1, 0.45]) {
      const geo = buildAthlete(role, kit, look, detail);
      const mat = celMaterial({ decal, side: THREE.DoubleSide });
      const mesh = new THREE.SkinnedMesh(geo, mat);
      const hullMat = outlineMaterial(detail === 1 ? 1.45 : 1.2, 0.011);
      const hull = new THREE.SkinnedMesh(geo, hullMat);
      this.mats.push(mat, hullMat);
      for (const m of [mesh, hull]) {
        m.bind(skeleton, new THREE.Matrix4());
        m.frustumCulled = true;
        m.boundingSphere = new THREE.Sphere(V(0, 0.9, 0), 2.3);
      }
      mesh.layers.enable(LAYER_CAST);
      mesh.add(hull);
      hull.boundingSphere = mesh.boundingSphere!.clone();
      this.lods.push(mesh);
      this.group.add(mesh);
    }
    this.lods[1].visible = false;
    this.group.scale.setScalar(look.height);
    this.apply();
  }
  apply() {
    this.pose.glove = this.role === "batter" ? 1 : 0;
    solve(this.pose, this.matrices, this.info);
    // keep the hand targets where the hands really are, so blends out of a gripped pose start from them
    if (this.pose.onBat > 0.5) {
      this.pose.handL.copy(this.info.handL);
      this.pose.handR.copy(this.info.handR);
    }
    for (let i = 0; i < BONES; i++) {
      this.bones[i].matrix.copy(this.matrices[i]);
      this.bones[i].matrixWorldNeedsUpdate = true;
    }
  }
  /** Secondary motion: blinking and hem sway driven by root acceleration. */
  secondary(dt: number) {
    this.blinkT -= dt;
    if (this.blinkT < -0.14) this.blinkT = 2.2 + Math.random() * 3;
    const blink = this.blinkT < 0 ? Math.sin((-this.blinkT / 0.14) * Math.PI) * 0.92 : 0;
    const d = V().subVectors(this.group.position, this.lastPos);
    this.lastPos.copy(this.group.position);
    const turn = this.pose.chestYaw - this.lastYaw;
    this.lastYaw = this.pose.chestYaw;
    const sdt = Math.min(dt, 1 / 30) || 1 / 60;
    const x = this.hemX.step(Math.max(-2, Math.min(2, -turn * 14)), sdt);
    const z = this.hemZ.step(Math.max(-2, Math.min(2, -d.length() * 9)), sdt);
    for (const m of this.mats) {
      m.uniforms.uBlink.value = blink;
      m.uniforms.uSway.value.set(x, 0, z);
    }
  }
  setFade(f: number) {
    for (const m of this.mats) m.uniforms.uFade.value = f;
  }
  lod(camera: THREE.PerspectiveCamera) {
    const d = camera.position.distanceTo(this.group.position);
    const screen = 1.8 / (2 * d * Math.tan((camera.fov * Math.PI) / 360));
    const far = screen < 0.1;
    this.lods[0].visible = !far;
    this.lods[1].visible = far;
  }
  /** World position of a character-space point. */
  toWorld(p: THREE.Vector3, out = V()) {
    return out.copy(p).multiplyScalar(this.group.scale.x).applyAxisAngle(V(0, 1, 0), this.group.rotation.y).add(this.group.position);
  }
  toLocal(p: THREE.Vector3, out = V()) {
    return out.copy(p).sub(this.group.position).applyAxisAngle(V(0, 1, 0), -this.group.rotation.y).divideScalar(this.group.scale.x);
  }
  /** Snapshot for replays. */
  snapshot(): Float32Array {
    const a = new Float32Array(BONES * 16 + 5);
    for (let i = 0; i < BONES; i++) a.set(this.matrices[i].elements, i * 16);
    const p = this.group.position;
    a.set([p.x, p.y, p.z, this.group.rotation.y, this.group.visible ? 1 : 0], BONES * 16);
    return a;
  }
  restore(a: Float32Array) {
    for (let i = 0; i < BONES; i++) {
      this.bones[i].matrix.fromArray(a, i * 16);
      this.bones[i].matrixWorldNeedsUpdate = true;
    }
    const k = BONES * 16;
    this.group.position.set(a[k], a[k + 1], a[k + 2]);
    this.group.rotation.y = a[k + 3];
    this.group.visible = a[k + 4] > 0.5;
  }
}
