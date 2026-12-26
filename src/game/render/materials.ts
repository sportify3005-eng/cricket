/**
 * NPR cel pipeline materials. Every surface writes two render targets:
 *   0: colour, 1: view normal (rgb) + edge class (a: 1 = take screen-space edges, 0 = ink/no edges)
 */
import * as THREE from "three";
import type { TimeOfDay } from "../types";

export const INK = new THREE.Color(0x17132e);

export const G = {
  uSunDir: { value: new THREE.Vector3(0.5, 0.6, -0.4).normalize() },
  uSun: { value: new THREE.Color() },
  uMid: { value: new THREE.Color() },
  uShade: { value: new THREE.Color() },
  uDeep: { value: new THREE.Color() },
  uRim: { value: new THREE.Color() },
  uFog: { value: new THREE.Color() },
  uSkyTop: { value: new THREE.Color() },
  uSkyHorizon: { value: new THREE.Color() },
  uFogDensity: { value: 0.0022 },
  uTime: { value: 0 },
  uNearMap: { value: null as THREE.Texture | null },
  uNearMatrix: { value: new THREE.Matrix4() },
  uFarMap: { value: null as THREE.Texture | null },
  uFarMatrix: { value: new THREE.Matrix4() },
  uPx: { value: 0.001 }, // world units per pixel at distance 1
  uLineScale: { value: 1 },
  uFlood: { value: 0 },
};

export interface Preset {
  sun: [number, number, number];
  sunCol: number; mid: number; shade: number; deep: number; rim: number;
  fog: number; top: number; horizon: number; flood: number;
}

export const PRESETS: Record<TimeOfDay, Preset> = {
  morning: { sun: [0.55, 0.52, -0.42], sunCol: 0xfff6e2, mid: 0xc9c4d8, shade: 0x8289be, deep: 0x62699f, rim: 0xfff1c4, fog: 0xc7e2f2, top: 0x2d6fd0, horizon: 0xcfeaf6, flood: 0 },
  afternoon: { sun: [0.3, 0.82, -0.35], sunCol: 0xfffaf0, mid: 0xcfc8d6, shade: 0x838cbc, deep: 0x636b9e, rim: 0xffffff, fog: 0xbfdcf2, top: 0x1d5cc4, horizon: 0xbfe2f7, flood: 0 },
  golden: { sun: [0.52, 0.45, -0.62], sunCol: 0xffecc4, mid: 0xdcb5a8, shade: 0x8d7db6, deep: 0x6b5e9c, rim: 0xffc46a, fog: 0xf2bf93, top: 0x3552a8, horizon: 0xffc987, flood: 0.25 },
  twilight: { sun: [0.3, 0.82, -0.42], sunCol: 0xdde6ff, mid: 0x9aa2d6, shade: 0x4f5596, deep: 0x353a74, rim: 0x8fd4ff, fog: 0x2e2a66, top: 0x0b0f33, horizon: 0x7a3f7e, flood: 1 },
};

export function applyPreset(t: TimeOfDay) {
  const p = PRESETS[t];
  G.uSunDir.value.set(...p.sun).normalize();
  G.uSun.value.setHex(p.sunCol);
  G.uMid.value.setHex(p.mid);
  G.uShade.value.setHex(p.shade);
  G.uDeep.value.setHex(p.deep);
  G.uRim.value.setHex(p.rim);
  G.uFog.value.setHex(p.fog);
  G.uSkyTop.value.setHex(p.top);
  G.uSkyHorizon.value.setHex(p.horizon);
  G.uFlood.value = p.flood;
}

export const COMMON = /* glsl */ `
uniform vec3 uSunDir, uSun, uMid, uShade, uDeep, uRim, uFog;
uniform float uFogDensity, uTime, uFlood;
uniform sampler2D uNearMap, uFarMap;
uniform mat4 uNearMatrix, uFarMatrix;

float shadowTap(sampler2D m, vec3 c, float bias, float texel){
  float s = 0.0;
  s += step(c.z - bias, texture(m, c.xy + vec2(-0.5,-0.5)*texel).r);
  s += step(c.z - bias, texture(m, c.xy + vec2( 0.5,-0.5)*texel).r);
  s += step(c.z - bias, texture(m, c.xy + vec2(-0.5, 0.5)*texel).r);
  s += step(c.z - bias, texture(m, c.xy + vec2( 0.5, 0.5)*texel).r);
  return smoothstep(0.35, 0.65, s*0.25);
}
float getShadow(vec3 wp){
  vec4 n = uNearMatrix * vec4(wp,1.0);
  vec3 c = n.xyz*0.5+0.5;
  if(c.x>0.005&&c.x<0.995&&c.y>0.005&&c.y<0.995&&c.z<1.0) return shadowTap(uNearMap,c,0.0006,1.0/2048.0);
  n = uFarMatrix * vec4(wp,1.0);
  c = n.xyz*0.5+0.5;
  if(c.x>0.0&&c.x<1.0&&c.y>0.0&&c.y<1.0&&c.z<1.0) return shadowTap(uFarMap,c,0.0012,1.0/2048.0);
  return 1.0;
}
/* 4-band hue-shifted ramp */
vec3 ramp(float ndl, float sh){
  float l = ndl*0.5+0.5;
  if(sh < 0.5) return l > 0.34 ? uShade : uDeep;
  if(l < 0.34) return uDeep;
  if(l < 0.52) return uShade;
  if(l < 0.68) return uMid;
  return uSun;
}
vec3 aerial(vec3 col, vec3 wp){
  float d = length(wp - cameraPosition);
  float f = 1.0 - exp(-max(0.0, d-55.0)*uFogDensity);
  return mix(col, uFog, clamp(f,0.0,0.62));
}
`;

export const MRT_OUT = /* glsl */ `
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outNormal;
`;

export const SKIN_VERT_PARS = /* glsl */ `
#include <skinning_pars_vertex>
attribute float aBlink;
attribute float aSway;
uniform float uBlink;
uniform vec3 uSway;
`;

const CEL_VERT = /* glsl */ `
#include <common>
${SKIN_VERT_PARS}
attribute vec3 aColor;
attribute float aMat;
varying vec3 vColor; varying float vMat; varying vec3 vW; varying vec3 vN; varying vec3 vVN; varying vec2 vUv; varying vec3 vObj;
void main(){
  vec3 objectNormal = normal;
  vec3 transformed = position;
  transformed.y -= aBlink * uBlink;
  transformed += uSway * aSway;
  vObj = position;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 wp = vec4(transformed,1.0);
  vec3 wn = objectNormal;
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
    wn = mat3(instanceMatrix) * wn;
  #endif
  wp = modelMatrix * wp;
  wn = normalize(mat3(modelMatrix) * wn);
  vW = wp.xyz; vN = wn;
  vVN = normalize(mat3(viewMatrix) * wn);
  vColor = aColor;
  #ifdef USE_INSTANCING_COLOR
    vColor *= instanceColor;
  #endif
  vMat = aMat; vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const CEL_FRAG = /* glsl */ `
precision highp float;
${MRT_OUT}
${COMMON}
uniform sampler2D uDecal;
uniform float uFade, uEdge, uShine, uRough, uFlash;
varying vec3 vColor; varying float vMat; varying vec3 vW; varying vec3 vN; varying vec3 vVN; varying vec2 vUv; varying vec3 vObj;
float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
void main(){
  if(uFade < 0.999){
    ivec2 q = ivec2(gl_FragCoord.xy) % 2;
    float th = float(q.x*2 + q.y*3 - q.x*q.y*4)*0.25+0.125;
    if(uFade < th) discard;
  }
  int m = int(vMat+0.5);
  vec3 N = normalize(vN);
  if(!gl_FrontFacing) N = -N;
  vec3 Vd = normalize(cameraPosition - vW);
  float ndl = dot(N, uSunDir);
  float sh = getShadow(vW + N*0.018);
  vec3 alb = vColor;
  if(m==6){ vec4 d = texture(uDecal, vUv); alb = mix(alb, d.rgb, step(0.5,d.a)); }
  if(m==1){
    float g = sin((vObj.x*190.0) + sin(vObj.y*11.0)*2.6 + sin(vObj.y*37.0)*0.5);
    alb *= g > 0.82 ? 0.84 : (g < -0.9 ? 1.06 : 1.0);
  }
  if(m==5){
    float wear = uRough * step(0.55, hash(floor(vObj.xy*520.0)+floor(vObj.z*520.0))) * step(0.0, vObj.x);
    alb = mix(alb, vec3(0.62,0.54,0.4), wear*0.8);
    alb *= 1.0 - uRough*0.12*step(0.0,vObj.x);
  }
  vec3 light = ramp(ndl, sh);
  /* skin keeps warm, clean shadow bands instead of picking up the cool slate */
  if(m==3) light = max(light, vec3(0.80,0.56,0.55) + (light-uDeep)*0.25);
  if(m==4) light = ramp(max(ndl,0.05)+0.12, max(sh,step(0.9,0.0)));
  vec3 col = alb * light;
  /* hard crescent speculars + stylised matcap band for gloss / willow / ball */
  if(m==2 || m==5 || m==1 || m==7){
    vec3 H = normalize(uSunDir + Vd);
    float nh = max(dot(N,H),0.0);
    float shine = m==5 ? uShine : 1.0;
    float tight = m==1 ? 0.975 : (m==7 ? 0.93 : 0.955);
    col = mix(col, vec3(1.0,0.97,0.9), step(tight, nh)*sh*shine*(m==1?0.55:0.9));
    if(m!=1){
      vec3 r = normalize(mat3(viewMatrix)*reflect(-Vd,N));
      float band = step(0.28, r.y) * step(r.y, 0.55) * step(-0.75,r.x) * step(r.x,0.35);
      col += band * vec3(0.20,0.27,0.38) * shine;
      col *= r.y < -0.45 ? 0.82 : 1.0;
    }
  }
  /* crisp fresnel rim, stronger back-lit */
  float fr = 1.0 - max(dot(N,Vd),0.0);
  float back = clamp(0.55 - dot(Vd,uSunDir)*0.45 + ndl*0.3, 0.0, 1.0);
  float rim = smoothstep(0.66,0.70,fr) * step(0.35, back);
  if(m!=4) col = mix(col, col*0.5 + uRim*0.72, rim*(m==3?0.45:0.7));
  col += uFlood*alb*0.07;
  col = mix(col, vec3(1.0), uFlash);
  col = aerial(col, vW);
  outColor = vec4(col, 1.0);
  outNormal = vec4(normalize(vVN)*0.5+0.5, uEdge);
}
`;

let blank: THREE.Texture | null = null;
export function blankTex() {
  if (!blank) {
    blank = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    blank.needsUpdate = true;
  }
  return blank;
}

export interface CelOpts { side?: THREE.Side; decal?: THREE.Texture; edge?: number }

export function celMaterial(o: CelOpts = {}) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...G,
      uDecal: { value: o.decal ?? blankTex() },
      uFade: { value: 1 }, uEdge: { value: o.edge ?? 1 }, uShine: { value: 1 }, uRough: { value: 0 }, uFlash: { value: 0 },
      uBlink: { value: 0 }, uSway: { value: new THREE.Vector3() },
    },
    vertexShader: CEL_VERT,
    fragmentShader: CEL_FRAG,
    side: o.side ?? THREE.FrontSide,
  });
}

/** Inverted hull along smoothed normals; screen-constant width, capped in world units. */
export function outlineMaterial(width = 1.5, maxWorld = 0.014) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: {
      ...G,
      uWidth: { value: width }, uMax: { value: maxWorld }, uInk: { value: INK },
      uBlink: { value: 0 }, uSway: { value: new THREE.Vector3() }, uFade: { value: 1 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      ${SKIN_VERT_PARS}
      attribute vec3 aOut; attribute vec3 aColor;
      uniform float uWidth, uMax, uPx, uLineScale;
      varying vec3 vC; varying vec3 vW;
      void main(){
        vec3 objectNormal = aOut;
        vec3 transformed = position;
        transformed.y -= aBlink * uBlink;
        transformed += uSway * aSway;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        vec4 lp = vec4(transformed,1.0); vec3 ln = objectNormal;
        #ifdef USE_INSTANCING
          lp = instanceMatrix*lp; ln = mat3(instanceMatrix)*ln;
        #endif
        vec4 wp = modelMatrix*lp;
        vec3 wn = mat3(modelMatrix)*ln;
        float wl = length(wn); wn = wl > 0.001 ? wn/wl : vec3(0.0);
        float d = length(cameraPosition - wp.xyz);
        float w = min(uWidth*uLineScale*d*uPx, uMax);
        wp.xyz += wn*w;
        vC = aColor; vW = wp.xyz;
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${MRT_OUT}
      ${COMMON}
      uniform vec3 uInk; uniform float uFade;
      varying vec3 vC; varying vec3 vW;
      void main(){
        if(uFade < 0.999) discard;
        vec3 c = mix(uInk, vC*uDeep*0.5, 0.32);
        outColor = vec4(aerial(c,vW),1.0);
        outNormal = vec4(0.5,0.5,1.0,0.0);
      }`,
    side: THREE.BackSide,
  });
}

/** Flat unlit (LED boards, screens, decals, lamps) with optional texture. */
export function flatMaterial(map: THREE.Texture | null, color = 0xffffff, edge = 1, fog = true) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...G, uMap: { value: map ?? blankTex() }, uHas: { value: map ? 1 : 0 }, uColor: { value: new THREE.Color(color) }, uOffset: { value: new THREE.Vector2() }, uEdge: { value: edge }, uFogOn: { value: fog ? 1 : 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv; varying vec3 vW; varying vec3 vVN;
      void main(){
        vec4 wp = modelMatrix*vec4(position,1.0);
        vUv = uv; vW = wp.xyz; vVN = normalize(normalMatrix*normal);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: /* glsl */ `
      precision highp float;
      ${MRT_OUT}
      ${COMMON}
      uniform sampler2D uMap; uniform float uHas, uEdge, uFogOn; uniform vec3 uColor; uniform vec2 uOffset;
      varying vec2 vUv; varying vec3 vW; varying vec3 vVN;
      void main(){
        vec3 c = uColor;
        if(uHas>0.5) c *= texture(uMap, vUv+uOffset).rgb;
        if(uFogOn>0.5) c = aerial(c,vW);
        outColor = vec4(c,1.0);
        outNormal = vec4(vVN*0.5+0.5, uEdge);
      }`,
  });
}
