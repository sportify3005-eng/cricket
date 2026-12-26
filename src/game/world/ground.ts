/** Sky dome, mow-striped outfield, grass tufts and the wearing 22-yard strip. */
import * as THREE from "three";
import { G, COMMON, MRT_OUT } from "../render/materials";
import { rng } from "../math";
import type { PitchType } from "../types";

export const PITCH = { stumpZ: 10.06, popZ: 8.84, halfW: 1.525, returnX: 1.32, wideX: 0.89, boundary: 62 };

export function makeSky() {
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G },
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.0); gl_Position = p.xyww; }`,
    fragmentShader: /* glsl */ `
      precision highp float; ${MRT_OUT} ${COMMON}
      uniform vec3 uSkyTop, uSkyHorizon;
      varying vec3 vD;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ return n(p)*0.55 + n(p*2.13)*0.3 + n(p*4.7)*0.15; }
      void main(){
        vec3 d = normalize(vD);
        float y = max(d.y, 0.0);
        float t = pow(y, 0.55);
        vec3 col = mix(uSkyHorizon, uSkyTop, floor(t*14.0 + h(gl_FragCoord.xy)*0.3)/14.0);
        float s = dot(d, uSunDir);
        col += uSun*(step(0.9994, s) + step(0.9975, s)*0.28 + pow(max(s,0.0), 24.0)*0.3) * (1.0-uFlood*0.6);
        /* flat cel clouds with sunlit rims */
        if(d.y > 0.015){
          vec2 uv = d.xz/(d.y+0.16)*1.5 + vec2(uTime*0.006, 0.0);
          float c = fbm(uv*vec2(0.8,1.5));
          float c2 = fbm(uv*vec2(0.8,1.5) - uSunDir.xz*0.11);
          if(c > 0.6){
            vec3 base = mix(uSkyHorizon, vec3(1.0), 0.55*(1.0-uFlood*0.7));
            vec3 shade = mix(base, uSkyTop, 0.34);
            vec3 cc = c2 < 0.6 ? mix(uSun,vec3(1.0),0.35) : (c > 0.69 ? shade : base);
            col = mix(col, cc, smoothstep(0.015,0.08,d.y));
          }
        }
        if(uFlood > 0.5 && d.y > 0.2){
          vec2 sp = d.xz/(d.y+0.3)*90.0; vec2 c = floor(sp);
          if(h(c) > 0.985 && length(fract(sp)-0.5) < 0.16) col += 0.6;
        }
        outColor = vec4(col,1.0); outNormal = vec4(0.5,0.5,1.0,0.0);
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), mat);
  m.frustumCulled = false;
  m.renderOrder = -10;
  return m;
}

const GROUND_VERT = `varying vec3 vW; varying vec2 vUv; void main(){ vUv=uv; vec4 wp=modelMatrix*vec4(position,1.0); vW=wp.xyz; gl_Position=projectionMatrix*viewMatrix*wp; }`;

export function turfMaterial() {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G, uRipple: { value: new THREE.Vector4(0, 0, -10, 0) } },
    vertexShader: GROUND_VERT,
    fragmentShader: /* glsl */ `
      precision highp float; ${MRT_OUT} ${COMMON}
      uniform vec4 uRipple;
      varying vec3 vW;
      float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
      void main(){
        float r = length(vW.xz);
        /* crossed mow bands + concentric outer rings */
        float aa = fwidth(vW.z)*0.5 + 0.001;
        float bz = smoothstep(-aa/4.2, aa/4.2, abs(fract(vW.z/8.4)-0.5)-0.25);
        float bx = step(0.5, fract(vW.x/8.4+0.25));
        vec3 a = vec3(0.235,0.600,0.270), b = vec3(0.320,0.690,0.290);
        vec3 col = mix(a,b,bz);
        col *= bx>0.5 ? 1.035 : 0.97;
        if(r > 29.0) col = mix(a,b, step(0.5, fract((r-29.0)/8.0)))*0.99;
        /* painted blade flecks near the camera only */
        float near = 1.0 - smoothstep(20.0, 55.0, length(cameraPosition - vW));
        vec2 g = vW.xz*vec2(30.0, 7.0);
        g.y += h(vec2(floor(g.x), 3.0))*7.0;
        float k = h(floor(g));
        vec2 fq = fract(g)-0.5;
        float blade = 1.0 - smoothstep(0.55, 0.95, abs(fq.x)*2.2 + abs(fq.y)*1.7);
        col *= 1.0 + near*blade*(step(0.82,k)*0.11 - step(k,0.14)*0.1);
        /* inner circle + rope */
        float ic = abs(r - 27.4);
        if(ic < 0.11 && fract(atan(vW.z,vW.x)*44.0/6.2831) < 0.45) col = vec3(0.94);
        if(r > 63.2) col = vec3(0.18,0.47,0.27);
        float sh = getShadow(vW);
        vec3 light = ramp(max(uSunDir.y,0.55), sh);
        vec3 c = col*light;
        float rd = r - (uTime - uRipple.z)*26.0 - 48.0;
        if(uTime - uRipple.z < 1.6 && r > 45.0 && r < 63.0) c += vec3(1.0,0.82,0.3)*step(abs(rd),1.1)*uRipple.w;
        c += uFlood*col*0.07;
        outColor = vec4(aerial(c,vW),1.0);
        outNormal = vec4(0.5,1.0,0.5,0.0);
      }`,
  });
}

/** Instanced wind-swayed tufts hugging the strip; they shrink into the painted turf at range. */
export function makeTufts(count: number) {
  const blade = new THREE.BufferGeometry();
  const v: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i * 1.7, x = Math.cos(a) * 0.03, z = Math.sin(a) * 0.03;
    v.push(x - 0.012, 0, z, x + 0.012, 0, z, x + Math.cos(a) * 0.028, 0.055 + (i % 2) * 0.03, z + Math.sin(a) * 0.028);
  }
  blade.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  const mat = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      uniform float uTime; varying vec3 vW; varying float vH;
      void main(){
        vec3 p = position;
        vec4 o = modelMatrix*instanceMatrix*vec4(0,0,0,1);
        float fade = 1.0 - smoothstep(14.0, 38.0, length(cameraPosition-o.xyz));
        p *= fade;
        float w = sin(uTime*2.1 + o.x*1.7 + o.z*0.9)*0.5 + sin(uTime*3.7+o.z*2.3)*0.25;
        p.x += w*p.y*0.45;
        vec4 wp = modelMatrix*instanceMatrix*vec4(p,1.0);
        vW = wp.xyz; vH = position.y;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float; ${MRT_OUT} ${COMMON} varying vec3 vW; varying float vH;
      void main(){
        float bz = step(0.25, abs(fract(vW.z/8.4)-0.5));
        vec3 col = mix(vec3(0.235,0.600,0.270), vec3(0.320,0.690,0.290), bz) * (0.95 + vH*2.4);
        vec3 c = col*ramp(max(uSunDir.y,0.55), getShadow(vW));
        outColor = vec4(c + uFlood*col*0.07,1.0); outNormal = vec4(0.5,1.0,0.5,0.0);
      }`,
  });
  const mesh = new THREE.InstancedMesh(blade, mat, count);
  const r = rng(77);
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    let x = 0, z = 0;
    do { x = (r() - 0.5) * 16; z = (r() - 0.5) * 34; } while (Math.abs(x) < 1.75 && Math.abs(z) < 11.9);
    m.makeRotationY(r() * 6.28).scale(new THREE.Vector3(1, 0.7 + r() * 0.7, 1)).setPosition(x, 0, z);
    mesh.setMatrixAt(i, m);
  }
  mesh.frustumCulled = false;
  return mesh;
}

export const PITCH_INFO: Record<PitchType, { name: string; desc: string; base: string; alt: string; rest: number; fric: number; turn: number; seam: number; var: number; pace: number }> = {
  green: { name: "Green Seamer", desc: "Grass left on. Big seam movement.", base: "#bfae6c", alt: "#98a855", rest: 0.55, fric: 0.82, turn: 0.55, seam: 1.5, var: 0.2, pace: 1.02 },
  bouncy: { name: "Hard Bouncy", desc: "Extra carry, true pace.", base: "#d8b376", alt: "#c99f66", rest: 0.65, fric: 0.86, turn: 0.7, seam: 0.8, var: 0.15, pace: 1.05 },
  turner: { name: "Dry Turner", desc: "Dusty. Spin grips and bites.", base: "#d6a063", alt: "#b9804f", rest: 0.52, fric: 0.74, turn: 1.6, seam: 0.6, var: 0.5, pace: 0.97 },
  flat: { name: "Flat Road", desc: "A batter's paradise.", base: "#e0c089", alt: "#d3b07a", rest: 0.56, fric: 0.86, turn: 0.55, seam: 0.4, var: 0.05, pace: 1.0 },
  worn: { name: "Worn Day-5", desc: "Cracked, uneven and turning.", base: "#c99a6c", alt: "#a87752", rest: 0.5, fric: 0.76, turn: 1.45, seam: 1.0, var: 0.9, pace: 0.96 },
};

const TW = 512, TH = 2048, ZR = 11.6, XR = 1.62;
const px = (x: number) => ((x + XR) / (2 * XR)) * TW;
const pz = (z: number) => ((z + ZR) / (2 * ZR)) * TH;

export class Pitch {
  mesh: THREE.Mesh;
  canvas = document.createElement("canvas");
  ctx: CanvasRenderingContext2D;
  tex: THREE.CanvasTexture;
  type: PitchType = "flat";
  private wear: { x: number; z: number; r: number }[] = [];
  constructor() {
    this.canvas.width = TW;
    this.canvas.height = TH;
    this.ctx = this.canvas.getContext("2d")!;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.flipY = false;
    this.tex.anisotropy = 8;
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...G, uMap: { value: this.tex } },
      vertexShader: GROUND_VERT,
      fragmentShader: /* glsl */ `
        precision highp float; ${MRT_OUT} ${COMMON} uniform sampler2D uMap; varying vec3 vW; varying vec2 vUv;
        void main(){
          vec3 col = texture(uMap, vUv).rgb;
          vec3 c = col*ramp(max(uSunDir.y,0.55), getShadow(vW));
          outColor = vec4(aerial(c + uFlood*col*0.07, vW),1.0);
          outNormal = vec4(0.5,1.0,0.5,0.0);
        }`,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-XR, 0.004, -ZR, XR, 0.004, -ZR, -XR, 0.004, ZR, XR, 0.004, ZR], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    g.setIndex([0, 2, 1, 1, 2, 3]);
    this.mesh = new THREE.Mesh(g, mat);
  }
  paint(type: PitchType) {
    this.type = type;
    this.wear = [];
    const c = this.ctx, info = PITCH_INFO[type], r = rng(type.length * 913);
    c.clearRect(0, 0, TW, TH);
    c.fillStyle = info.base;
    c.fillRect(0, 0, TW, TH);
    // rolled bands and patches in flat tones
    c.fillStyle = info.alt;
    for (let i = 0; i < (type === "green" ? 2600 : 260); i++) {
      c.globalAlpha = type === "green" ? 0.55 : 0.2;
      const x = r() * TW, y = r() * TH;
      if (type === "green") c.fillRect(x, y, 2 + r() * 3, 5 + r() * 9);
      else { c.beginPath(); c.ellipse(x, y, 6 + r() * 26, 10 + r() * 40, 0, 0, 7); c.fill(); }
    }
    c.globalAlpha = 0.09;
    c.fillStyle = "#fff6d8";
    c.fillRect(TW * 0.2, 0, TW * 0.6, TH);
    c.globalAlpha = 1;
    // edge of the strip
    c.fillStyle = "rgba(70,110,50,.55)";
    for (let y = 0; y < TH; y += 9) { c.fillRect(0, y, 5 + r() * 12, 10); c.fillRect(TW - 5 - r() * 12, y, 20, 10); }
    // cracks
    const cracks = type === "worn" ? 46 : type === "turner" ? 20 : type === "bouncy" ? 7 : 0;
    c.strokeStyle = "rgba(90,52,32,.65)";
    for (let i = 0; i < cracks; i++) {
      let x = 60 + r() * (TW - 120), y = r() * TH, a = r() * 6.28;
      c.lineWidth = 2.4;
      c.beginPath(); c.moveTo(x, y);
      for (let k = 0; k < 9; k++) {
        a += (r() - 0.5) * 1.5; x += Math.cos(a) * 13; y += Math.sin(a) * 17; c.lineTo(x, y);
        if (r() < 0.18) { c.lineTo(x + (r() - 0.5) * 40, y + (r() - 0.5) * 40); c.moveTo(x, y); }
      }
      c.stroke();
    }
    // footmarks
    const rough = type === "worn" ? 1 : type === "turner" ? 0.7 : 0.25;
    for (const [fx, fz] of [[0.55, 7.9], [-0.55, -7.9], [0.3, 8.9], [-0.3, -8.9]]) {
      for (let i = 0; i < 70 * rough; i++) this.blot(fx + (r() - 0.5) * 0.5, fz + (r() - 0.5) * 1.1, 4 + r() * 10, 0.2);
    }
    this.creases();
    this.tex.needsUpdate = true;
  }
  private creases() {
    const c = this.ctx;
    const line = (x0: number, z0: number, x1: number, z1: number) => {
      c.beginPath(); c.moveTo(px(x0), pz(z0)); c.lineTo(px(x1), pz(z1)); c.stroke();
    };
    c.strokeStyle = "#fffaf0";
    c.lineCap = "butt";
    for (const s of [1, -1]) {
      c.lineWidth = 9;
      line(-1.62, s * PITCH.popZ, 1.62, s * PITCH.popZ);
      line(-PITCH.returnX, s * PITCH.stumpZ, PITCH.returnX, s * PITCH.stumpZ);
      line(-PITCH.returnX, s * PITCH.popZ, -PITCH.returnX, s * ZR);
      line(PITCH.returnX, s * PITCH.popZ, PITCH.returnX, s * ZR);
      c.lineWidth = 5;
      line(-PITCH.wideX, s * PITCH.popZ, -PITCH.wideX, s * PITCH.stumpZ);
      line(PITCH.wideX, s * PITCH.popZ, PITCH.wideX, s * PITCH.stumpZ);
    }
  }
  private blot(x: number, z: number, rad: number, a: number) {
    this.ctx.fillStyle = `rgba(92,55,34,${a})`;
    this.ctx.beginPath();
    this.ctx.ellipse(px(x), pz(z), rad, rad * 1.3, 0, 0, 7);
    this.ctx.fill();
  }
  /** Ball scuff + divot; accumulates and feeds back into bounce physics. */
  addScuff(x: number, z: number, power: number) {
    if (Math.abs(x) > XR || Math.abs(z) > ZR) return;
    this.wear.push({ x, z, r: 0.16 });
    this.blot(x, z, 9 + power * 5, 0.32);
    this.blot(x + 0.02, z - 0.05, 4, 0.5);
    const r = rng(this.wear.length * 31);
    for (let i = 0; i < 6; i++) this.blot(x + (r() - 0.5) * 0.18, z + (r() - 0.5) * 0.3, 1.5 + r() * 2.5, 0.45);
    this.tex.needsUpdate = true;
  }
  roughnessAt(x: number, z: number) {
    let n = 0;
    for (const w of this.wear) if ((w.x - x) ** 2 + (w.z - z) ** 2 < w.r * w.r) n++;
    // bowler footmark rough outside the batter's off / leg stump
    const foot = Math.hypot(Math.abs(x) - 0.5, Math.abs(z) - 8.0) < 0.55 ? (this.type === "worn" ? 2 : 0.8) : 0;
    return Math.min(4, n + foot);
  }
}
