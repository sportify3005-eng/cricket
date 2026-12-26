/** Camera choreography: broadcast TV, pro cams, chase, orbits, impact kick. */
import * as THREE from "three";
import { V, lerp } from "./math";

export type Shot = "broadcast" | "hero" | "batter" | "bowler" | "chase" | "orbit" | "side" | "free" | "celebrate" | "track";

export class CameraRig {
  camera = new THREE.PerspectiveCamera(12, 16 / 9, 0.5, 900);
  private look = V(0, 1.2, 6);
  private kick = V();
  private kickT = 0;
  fovKick = 0;
  shot: Shot = "orbit";
  private snap = true;
  free = { pos: V(), look: V(), fov: 30 };
  subject = V(0, 1, 9);
  orbitT = 0;

  cut(shot: Shot) {
    if (shot !== this.shot) {
      // hard TV cut except when easing into / out of the chase
      this.snap = !(shot === "chase");
      this.shot = shot;
      this.orbitT = 0;
    }
  }
  impulse(dir: THREE.Vector3, amt: number) {
    this.kick.copy(dir).normalize().multiplyScalar(amt);
    this.kickT = 0;
  }
  update(dt: number, ball: THREE.Vector3, bowler: THREE.Vector3, mirror: number) {
    const cam = this.camera;
    const pos = V(), look = V();
    let fov = 12, rate = 4;
    this.orbitT += dt;
    const portrait = cam.aspect < 1.2 ? 1.2 / cam.aspect : 1;
    switch (this.shot) {
      case "broadcast":
        pos.set(-1.15, 5.0, -34); look.set(0, 1.1, 7.1); fov = 8.3; rate = 6;
        break;
      case "batter":
        pos.set(-1.15 * mirror, 3.0, 15.9); look.set(0.15 * mirror, -0.1, 4.2); fov = 39; rate = 6;
        break;
      case "bowler":
        pos.set(bowler.x * 0.5 - 0.6, 3.1, Math.min(bowler.z - 6.5, -13)); look.set(0, 0.9, 7); fov = 27; rate = 8;
        break;
      case "chase": {
        const d = Math.hypot(ball.x, ball.z);
        const back = V(-ball.x, 0, -ball.z + 2).normalize();
        pos.copy(ball).addScaledVector(back, 16 + d * 0.12);
        pos.y = Math.max(5.5, ball.y * 0.6 + 6 + d * 0.06);
        look.copy(ball); look.y = ball.y * 0.85;
        fov = 40; rate = 3.2;
        break;
      }
      case "celebrate": {
        const a = this.orbitT * 0.35 - 0.6;
        pos.set(this.subject.x + Math.sin(a) * 6.5, 2.1, this.subject.z + Math.cos(a) * 6.5);
        look.set(this.subject.x, 1.15, this.subject.z); fov = 30; rate = 5;
        break;
      }
      case "orbit": {
        const a = this.orbitT * 0.07 + 3.6;
        pos.set(Math.sin(a) * 42, 13, Math.cos(a) * 42);
        look.set(0, 3, 0); fov = 46; rate = 2;
        break;
      }
      case "hero": {
        const a = 1.95 + Math.sin(this.orbitT * 0.16) * 0.4;
        pos.set(this.subject.x + Math.sin(a) * 6, 1.45, this.subject.z + Math.cos(a) * 6);
        const right = V(Math.cos(a), 0, -Math.sin(a));
        look.copy(this.subject).addScaledVector(right, -1.55 * Math.min(1, cam.aspect / 1.6)); look.y = 1.02;
        fov = 27; rate = 6;
        break;
      }
      case "side":
        pos.set(13 * mirror, 2.4, 8.2); look.set(0, 0.9, 8.3); fov = 22; rate = 8;
        break;
      case "track":
        pos.set(-3.6, 2.6, 2.5); look.set(0, 0.4, 9.2); fov = 30; rate = 3;
        break;
      case "free":
        pos.copy(this.free.pos); look.copy(this.free.look); fov = this.free.fov; this.snap = true;
        break;
    }
    const k = this.snap ? 1 : 1 - Math.exp(-rate * dt);
    this.snap = false;
    cam.position.lerp(pos, k);
    this.look.lerp(look, this.shot === "chase" ? 1 - Math.exp(-9 * dt) : k);
    cam.fov = lerp(cam.fov, fov * (this.shot === "free" ? 1 : portrait), k) ;
    this.fovKick *= Math.exp(-dt * 5);
    cam.lookAt(this.look);
    this.kickT += dt;
    const shake = Math.exp(-this.kickT * 13) * Math.cos(this.kickT * 60);
    cam.position.addScaledVector(this.kick, shake);
    cam.zoom = 1 / (1 + this.fovKick);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
