/** Developer overlay (toggle with ` ): draws the batting rig on a 2D canvas above the 3D view. */
import * as THREE from "three";
import type { Athlete } from "../players/athlete";
import { GRIP, LIMITS } from "../players/rig";
import { checkRig, RigWatch } from "./rigCheck";

export interface DebugShot { name: string; phase: string; path: THREE.Vector3[]; predicted: THREE.Vector3 | null; impact: THREE.Vector3 | null }

const TOP = "#ff4fd8", BOTTOM = "#27e0ff", POLE = "#ffd23f", BONE = "#ffffff", FACE = "#7dff5a", BAD = "#ff3b3b";
const deg = (r: number) => Math.round((r * 180) / Math.PI);

export class RigDebug {
  private el: HTMLCanvasElement;
  private watch = new RigWatch();
  private log: { msg: string; age: number }[] = [];
  private w = 0;
  private h = 0;
  slow = false;
  constructor(host: HTMLCanvasElement) {
    this.el = document.createElement("canvas");
    this.el.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:40";
    host.parentElement?.appendChild(this.el);
  }
  dispose() { this.el.remove(); }

  draw(a: Athlete, camera: THREE.Camera, shot: DebugShot, dt: number, lifted: [boolean, boolean]) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.w = this.el.clientWidth; this.h = this.el.clientHeight;
    if (this.el.width !== Math.round(this.w * dpr)) { this.el.width = Math.round(this.w * dpr); this.el.height = Math.round(this.h * dpr); }
    const g = this.el.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    const info = a.info;
    if (!info.arms || !info.legs) return;
    camera.updateMatrixWorld();
    const v = new THREE.Vector3();
    const P = (p: THREE.Vector3, world = false): [number, number] | null => {
      if (world) v.copy(p); else a.toWorld(p, v);
      v.project(camera);
      return v.z > 1 ? null : [((v.x + 1) / 2) * this.w, ((1 - v.y) / 2) * this.h];
    };
    const line = (pts: ([number, number] | null)[], color: string, width = 2, dash: number[] = []) => {
      g.strokeStyle = color; g.lineWidth = width; g.setLineDash(dash); g.beginPath();
      let pen = false;
      for (const p of pts) { if (!p) { pen = false; continue; } pen ? g.lineTo(...p) : g.moveTo(...p); pen = true; }
      g.stroke(); g.setLineDash([]);
    };
    const dot = (p: [number, number] | null, color: string, r = 4, ring = false) => {
      if (!p) return;
      g.beginPath(); g.arc(p[0], p[1], r, 0, 7);
      if (ring) { g.strokeStyle = color; g.lineWidth = 2; g.stroke(); } else { g.fillStyle = color; g.fill(); }
    };
    const top = a.pose.top >= 0 ? 0 : 1;

    if (shot.path.length) line(shot.path.map((p) => P(p, true)), "#ffffffaa", 1.5, [5, 4]);
    if (shot.predicted) dot(P(shot.predicted, true), POLE, 9, true);
    if (shot.impact) dot(P(shot.impact, true), BAD, 7);

    info.arms.forEach((m, i) => {
      const col = i === top ? TOP : BOTTOM;
      line([P(m.shoulder), P(m.elbow), P(m.wrist)], BONE, 2);
      dot(P(m.shoulder), BONE); dot(P(m.elbow), col, 5); dot(P(m.wrist), col, 5);
      dot(P(m.socket), col, 7, true);
      // elbow pole target and arm reach limit
      const pole = m.elbow.clone().addScaledVector(m.pole, 0.22);
      line([P(m.elbow), P(pole)], POLE, 1.5, [3, 3]); dot(P(pole), POLE, 4);
      const reach = m.shoulder.clone().addScaledVector(m.wrist.clone().sub(m.shoulder).normalize(), 0.565);
      dot(P(reach), "#ffffff88", 3, true);
      // forearm axis (extended past the wrist) and palm direction
      const axis = m.wrist.clone().sub(m.elbow).normalize();
      line([P(m.wrist), P(m.wrist.clone().addScaledVector(axis, 0.14))], col, 3);
      line([P(m.socket), P(m.socket.clone().addScaledVector(m.palm, 0.13))], "#ff9b2f", 3);
    });
    info.legs.forEach((l, i) => {
      line([P(l.hip), P(l.knee), P(l.ankle), P(l.toe)], "#b9a6ff", 2);
      dot(P(l.knee), "#b9a6ff"); dot(P(l.ankle), "#b9a6ff");
      if (!lifted[i]) dot(P(l.toe), FACE, 6, true);
      line([P(l.toe.clone().add(new THREE.Vector3(-0.08, -0.01, 0))), P(l.toe.clone().add(new THREE.Vector3(0.08, -0.01, 0)))], lifted[i] ? "#777" : FACE, 2);
    });
    for (const [off, col] of [[GRIP.top, TOP], [GRIP.bottom, BOTTOM]] as const) dot(P(info.batPos.clone().addScaledVector(info.batDir, off)), col, 3);
    const sweet = info.batPos.clone().addScaledVector(info.batDir, 0.66);
    line([P(sweet), P(sweet.clone().addScaledVector(info.batFace, 0.3))], FACE, 3);
    dot(P(sweet), FACE, 4);

    const rep = checkRig(info, a.pose.top);
    const issues = [...rep.issues, ...this.watch.push(a.boneMatrices, info, lifted, dt)];
    for (const msg of issues) if (!this.log.some((l) => l.msg.slice(0, 12) === msg.slice(0, 12) && l.age < 0.5)) this.log.unshift({ msg, age: 0 });
    for (const l of this.log) l.age += dt;
    this.log = this.log.filter((l) => l.age < 4).slice(0, 8);

    const rows: [string, string][] = [
      [`RIG DEBUG  ${shot.name} · ${shot.phase}${this.slow ? " · 0.25×" : ""}`, "#fff"],
      ...info.arms.map((m, i): [string, string] => [
        `${i ? "R" : "L"} ${i === top ? "TOP" : "BOTTOM"}  wrist ${deg(m.flex)}°/${deg(LIMITS.flex)}  dev ${deg(m.dev)}°  roll ${deg(m.twist)}°  reach ${Math.round(m.reach * 100)}%  gap ${(rep.sep[i] * 100).toFixed(1)}cm`,
        i === top ? TOP : BOTTOM,
      ]),
      ["` hide · \\ slow motion · orange: palm · thick: forearm axis · green: face / planted", "#aaa"],
      ...this.log.map((l): [string, string] => ["⚠ " + l.msg, BAD]),
    ];
    g.font = "12px ui-monospace, monospace";
    g.fillStyle = "#000b";
    g.fillRect(8, 110, 520, rows.length * 17 + 10);
    rows.forEach(([t, c], i) => { g.fillStyle = c; g.fillText(t, 16, 128 + i * 17); });
  }
  clear() {
    this.el.getContext("2d")!.clearRect(0, 0, this.el.width, this.el.height);
    this.watch.reset();
    this.log = [];
  }
}
