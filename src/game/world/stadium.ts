/** Architectural open-air bowl (no crowd): tiers, instanced seats, canopy, floodlights, sightscreens, dugouts, LED ring, Jumbotron. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { GeoBuilder, celMesh } from "../render/geo";
import { celMaterial, flatMaterial } from "../render/materials";
import { LAYER_CAST } from "../render/pipeline";
import { V, rng } from "../math";
import { PITCH } from "./ground";

const CONC = 0xc9c6d6, CONC2 = 0x9d9ab8, NAVY = 0x1b2150, TEAL = 0x14a3a0, CORAL = 0xff6a4d, SAND = 0xffc24d, STEEL = 0xe9ecf6;

/** angle measured so that 0 = +z */
const polar = (r: number, a: number, y = 0) => V(Math.sin(a) * r, y, Math.cos(a) * r);
const nearScreen = (a: number, half = 0.12) => Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < half || Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < half;

export interface Board { runs: string; overs: string; line1: string; line2: string; callout: string }

export class Stadium {
  group = new THREE.Group();
  private jumboCanvas = document.createElement("canvas");
  private jumboTex: THREE.CanvasTexture;
  private led: THREE.ShaderMaterial;
  private lamps: THREE.ShaderMaterial[] = [];
  private lastKey = "";

  constructor() {
    const r = rng(5);
    const ring = (profile: [number, number][], color: (y: number, rr: number) => number, seg = 144) => {
      const pts = profile.map(([rr, y]) => new THREE.Vector2(rr, y));
      // non-indexed + flat normals keeps the stepped concrete crisp
      const lathe = new THREE.LatheGeometry(pts, seg).toNonIndexed();
      lathe.computeVertexNormals();
      const g = new GeoBuilder();
      g.add(lathe, { color: (_u, _v, p) => color(p.y, Math.hypot(p.x, p.z)), noOutline: true });
      const mesh = new THREE.Mesh(g.build(), celMaterial({ side: THREE.DoubleSide }));
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      return mesh;
    };
    const tiers = (r0: number, y0: number, rows: number, run: number, rise: number) => {
      const p: [number, number][] = [[r0, y0 - 1.4], [r0, y0]];
      for (let i = 0; i < rows; i++) p.push([r0 + (i + 1) * run, y0 + i * rise], [r0 + (i + 1) * run, y0 + (i + 1) * rise]);
      return p;
    };
    ring([[69.2, 0], [69.2, 2.1], [70, 2.1]], (y) => (y > 1.7 ? STEEL : NAVY));
    ring(tiers(70, 2.1, 15, 1.35, 0.72), () => CONC);
    ring([[90.25, 12.9], [90.25, 16.2], [92.5, 16.2]], (y) => (y < 14.3 ? NAVY : y > 15.8 ? STEEL : TEAL));
    ring(tiers(92.5, 16.2, 12, 1.25, 0.82), () => CONC2);
    ring([[107.5, 26], [110, 26], [110, 34], [112, 34], [112, -1]], (y) => (y > 31 ? NAVY : CONC2));
    // cantilevered canopy
    ring([[96, 32.4], [96, 33.2], [113, 36.4], [113, 35.6], [96, 32.4]], (y, rr) => (rr < 97 ? CORAL : y > 34 ? STEEL : 0xd9dcef));

    // steel ribs + columns (instanced)
    const ribGeo = new GeoBuilder()
      .tube([V(0, 26, 109), V(0, 36.8, 111), V(0, 36, 104), V(0, 33.4, 96)], 0.22, 6, { color: STEEL }, 10)
      .tube([V(0, 30, 109), V(0, 34.6, 103)], 0.12, 5, { color: STEEL }, 3)
      .tube([V(0, 16, 109.4), V(0, 27, 109.4)], 0.3, 6, { color: STEEL }, 2)
      .build();
    const ribs = new THREE.InstancedMesh(ribGeo, celMaterial(), 64);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 64; i++) ribs.setMatrixAt(i, m.makeRotationY((i / 64) * Math.PI * 2));
    this.group.add(ribs);

    // seats
    // two quads per seat (pan + backrest facing the field): 4 triangles instead of 24
    const seatGeo = new GeoBuilder()
      .add(new THREE.PlaneGeometry(0.5, 0.42).rotateX(-Math.PI / 2).translate(0, 0.26, 0), { color: 0xffffff, noOutline: true })
      .add(new THREE.PlaneGeometry(0.5, 0.58).rotateY(Math.PI).translate(0, 0.52, 0.19), { color: 0xffffff, noOutline: true })
      .build();
    const places: { p: THREE.Vector3; a: number; c: number }[] = [];
    const fill = (r0: number, y0: number, rows: number, run: number, rise: number, palette: number[]) => {
      for (let i = 0; i < rows; i++) {
        const rr = r0 + i * run + run * 0.62, y = y0 + i * rise;
        const n = Math.floor((Math.PI * 2 * rr) / 0.82);
        for (let j = 0; j < n; j++) {
          const a = (j / n) * Math.PI * 2;
          const sec = (a / (Math.PI * 2)) * 24;
          if (Math.abs(sec - Math.round(sec)) * ((Math.PI * 2 * rr) / 24) < 0.75) continue; // stair aisle
          if (y0 < 10 && nearScreen(a, 0.13)) continue;
          let c = palette[Math.floor((i / rows) * palette.length)];
          if (r() < 0.02) c = STEEL;
          if (Math.floor(sec) % 6 === 2 && i > 3 && i < 10) c = SAND;
          places.push({ p: polar(rr, a, y), a, c });
        }
      }
    };
    fill(70, 2.1, 15, 1.35, 0.72, [TEAL, TEAL, 0x1f7fb0, 0x2b5aa8, 0x2b3f8c]);
    fill(92.5, 16.2, 12, 1.25, 0.82, [CORAL, CORAL, 0xd8486a, 0x8a3a86]);
    // split into angular sectors so frustum culling removes what is behind the camera
    const SECT = 12, col = new THREE.Color();
    for (let s = 0; s < SECT; s++) {
      const mine = places.filter((pl) => Math.floor(((pl.a / (Math.PI * 2)) * SECT) % SECT) === s);
      const inst = new THREE.InstancedMesh(seatGeo, celMaterial(), mine.length);
      mine.forEach((pl, i) => {
        m.makeRotationY(pl.a).setPosition(pl.p);
        inst.setMatrixAt(i, m);
        inst.setColorAt(i, col.setHex(pl.c));
      });
      inst.computeBoundingSphere();
      this.group.add(inst);
    }
    // stair aisles
    const stairs = new GeoBuilder();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      for (const [r0, y0, rows, run, rise] of [[70, 2.1, 15, 1.35, 0.72], [92.5, 16.2, 12, 1.25, 0.82]]) {
        if (y0 < 10 && nearScreen(a, 0.13)) continue;
        for (let k = 0; k < rows; k++) stairs.box(polar(r0 + k * run + run * 0.5, a, y0 + k * rise + 0.03), 1.1, 0.08, run * 0.55, { color: k % 2 ? SAND : STEEL, noOutline: true }, new THREE.Euler(0, a, 0));
      }
    }
    this.group.add(new THREE.Mesh(stairs.build(), celMaterial()));

    // sightscreens: louvred navy screens on each axis (white ball reads against them)
    for (const s of [1, -1]) {
      const sg = new GeoBuilder();
      const Z = 66.4 * s;
      sg.box(V(0, 4.6, Z + s * 0.35), 17, 8.4, 0.4, { color: 0x2c3680 });
      for (let i = 0; i < 19; i++) sg.box(V(0, 0.75 + i * 0.43, Z), 16.4, 0.27, 0.14, { color: 0x46549f, noOutline: true }, new THREE.Euler(s * 0.5, 0, 0));
      for (const x of [-8.5, 8.5]) sg.box(V(x, 4.4, Z), 0.3, 8.9, 0.6, { color: STEEL });
      sg.box(V(0, 8.95, Z), 17.4, 0.28, 0.6, { color: STEEL });
      for (const x of [-7, -2.3, 2.3, 7]) sg.box(V(x, 0.3, Z), 0.9, 0.6, 1.4, { color: CONC2 });
      this.group.add(celMesh(sg.build(), { outline: 1.2, max: 0.09, cast: false }));
    }
    // dugouts
    for (const a of [1.95, -1.95]) {
      const dg = new GeoBuilder();
      const rot = new THREE.Euler(0, a, 0);
      const at = (x: number, y: number, dr: number) => polar(66.8 + dr, a, y).add(V(Math.cos(a) * x, 0, -Math.sin(a) * x));
      dg.box(at(0, 2.45, 0.4), 11, 0.25, 2.6, { color: CORAL }, rot);
      dg.box(at(0, 1.2, 1.5), 11, 2.4, 0.2, { color: NAVY }, rot);
      for (let x = -5.4; x <= 5.5; x += 2.7) dg.box(at(x, 1.2, -0.6), 0.14, 2.4, 0.14, { color: STEEL }, rot);
      for (let x = -4.6; x <= 4.7; x += 1.15) {
        dg.box(at(x, 0.55, 0.8), 0.8, 0.16, 0.7, { color: TEAL }, rot);
        dg.box(at(x, 1.0, 1.2), 0.8, 0.8, 0.14, { color: TEAL }, rot);
      }
      this.group.add(celMesh(dg.build(), { outline: 1.2, max: 0.08, cast: false }));
    }
    // boundary cushions
    const cush = new THREE.CapsuleGeometry(0.2, 1.55, 4, 10);
    cush.rotateZ(Math.PI / 2);
    const cg = new GeoBuilder().add(cush, { color: 0xffffff }).build();
    const N = 200;
    const cushions = new THREE.InstancedMesh(cg, celMaterial(), N);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2;
      m.makeRotationY(a).setPosition(polar(PITCH.boundary, a, 0.2));
      cushions.setMatrixAt(i, m);
      cushions.setColorAt(i, col.setHex(Math.floor(i / 5) % 2 ? 0x3355b8 : i % 5 === 2 ? SAND : STEEL));
    }
    this.group.add(cushions);
    // LED perimeter ring
    const lc = document.createElement("canvas");
    lc.width = 2048; lc.height = 64;
    const x = lc.getContext("2d")!;
    const ads = ["WILLOW&CO", "SUNSTRIKE", "KINETIC COLA", "ARC AIRWAYS", "OVERDRIVE", "MERIDIAN BANK"];
    const cols = ["#ff6a4d", "#14a3a0", "#ffc24d", "#2b3f8c", "#d8486a", "#1b2150"];
    ads.forEach((ad, i) => {
      const w = 2048 / ads.length;
      x.fillStyle = cols[i]; x.fillRect(i * w, 0, w, 64);
      x.fillStyle = i === 2 ? "#1b2150" : "#fff";
      x.font = "italic 900 36px 'Arial Black', Impact, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText(ad, i * w + w / 2, 34, w - 24);
    });
    const lt = new THREE.CanvasTexture(lc);
    lt.wrapS = THREE.RepeatWrapping;
    lt.repeat.set(1, 1);
    this.led = flatMaterial(lt, 0xffffff, 0);
    this.led.side = THREE.DoubleSide;
    const ledGeo = new THREE.CylinderGeometry(64.6, 64.6, 0.85, 160, 1, true);
    const uv = ledGeo.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, -uv.getX(i) * 8);
    const ledMesh = new THREE.Mesh(ledGeo, this.led);
    ledMesh.position.y = 0.43;
    this.group.add(ledMesh);

    // floodlight towers
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      const tg = new GeoBuilder();
      const base = polar(117, a), top = polar(108, a, 52);
      for (const dx of [-1.4, 1.4]) tg.tube([base.clone().add(V(dx, 0, 0)), top.clone().add(V(dx * 0.4, 0, 0))], 0.35, 6, { color: STEEL }, 1);
      for (let k = 0; k < 10; k++) {
        const p0 = base.clone().lerp(top, k / 10).add(V(k % 2 ? 1.2 : -1.2, 0, 0)), p1 = base.clone().lerp(top, (k + 1) / 10).add(V(k % 2 ? -1.1 : 1.1, 0, 0));
        tg.tube([p0, p1], 0.14, 4, { color: STEEL }, 1);
      }
      tg.box(polar(107.5, a, 54.5), 12, 6.4, 0.8, { color: NAVY }, new THREE.Euler(0, a, 0));
      this.group.add(new THREE.Mesh(tg.build(), celMaterial()));
      const lamp = flatMaterial(null, 0xfff8e0, 0, false);
      this.lamps.push(lamp);
      const discs: THREE.BufferGeometry[] = [];
      const holder = new THREE.Object3D();
      for (let ix = 0; ix < 6; ix++)
        for (let iy = 0; iy < 3; iy++) {
          holder.position.copy(polar(107, a, 52.8 + iy * 1.7)).add(V(Math.cos(a) * (ix - 2.5) * 1.8, 0, -Math.sin(a) * (ix - 2.5) * 1.8));
          holder.rotation.set(0, a + Math.PI, 0);
          holder.updateMatrix();
          discs.push(new THREE.CircleGeometry(0.72, 12).applyMatrix4(holder.matrix));
        }
      this.group.add(new THREE.Mesh(mergeGeometries(discs)!, lamp));
    }

    // Jumbotron
    this.jumboCanvas.width = 768;
    this.jumboCanvas.height = 384;
    this.jumboTex = new THREE.CanvasTexture(this.jumboCanvas);
    for (const a of [0.55, Math.PI + 0.55]) {
      const fg = new GeoBuilder();
      fg.box(polar(92.4, a, 25), 23, 12.4, 1.2, { color: NAVY }, new THREE.Euler(0, a, 0));
      for (const dx of [-8, 8]) fg.box(polar(93, a, 17).add(V(Math.cos(a) * dx, 0, -Math.sin(a) * dx)), 0.8, 6, 0.8, { color: STEEL }, new THREE.Euler(0, a, 0));
      this.group.add(new THREE.Mesh(fg.build(), celMaterial()));
      const scr = new THREE.Mesh(new THREE.PlaneGeometry(21.6, 11), flatMaterial(this.jumboTex, 0xffffff, 0, false));
      scr.position.copy(polar(91.7, a, 25));
      scr.rotation.y = a + Math.PI;
      this.group.add(scr);
    }
    this.group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && o.name !== "hull") o.layers.disable(LAYER_CAST);
    });
    this.setBoard({ runs: "0/0", overs: "0.0", line1: "", line2: "", callout: "" });
  }

  setFlood(f: number) {
    for (const l of this.lamps) l.uniforms.uColor.value.setRGB(0.55 + f * 0.45, 0.58 + f * 0.42, 0.66 + f * 0.34);
  }

  setBoard(b: Board) {
    const key = JSON.stringify(b);
    if (key === this.lastKey) return;
    this.lastKey = key;
    const x = this.jumboCanvas.getContext("2d")!;
    x.fillStyle = "#10143a"; x.fillRect(0, 0, 768, 384);
    x.fillStyle = "#14a3a0"; x.fillRect(0, 0, 768, 58);
    x.fillStyle = "#fff"; x.font = "italic 900 34px 'Arial Black', Impact, sans-serif"; x.textBaseline = "middle"; x.textAlign = "left";
    x.fillText("SOLSTICE OVAL", 24, 31);
    if (b.callout) {
      x.fillStyle = "#ffc24d"; x.textAlign = "center"; x.font = "italic 900 150px 'Arial Black', Impact, sans-serif";
      x.fillText(b.callout, 384, 222, 720);
    } else {
      x.font = "900 140px 'Arial Black', Impact, sans-serif"; x.fillStyle = "#ffc24d"; x.fillText(b.runs, 30, 150, 500);
      x.textAlign = "right"; x.font = "700 56px 'Arial Narrow', sans-serif"; x.fillStyle = "#fff"; x.fillText(`${b.overs} OV`, 740, 160);
      x.textAlign = "left"; x.font = "700 40px 'Arial Narrow', sans-serif";
      x.fillText(b.line1, 30, 270, 710);
      x.fillStyle = "#8fe8df"; x.fillText(b.line2, 30, 328, 710);
    }
    this.jumboTex.needsUpdate = true;
  }

  update(time: number) {
    this.led.uniforms.uOffset.value.x = (time * 0.035) % 1;
  }
}
