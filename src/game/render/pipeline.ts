/** Shadow passes + MRT scene pass + Sobel ink composite + FXAA/grade, on EffectComposer. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { Pass, FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { G, INK } from "./materials";

export const LAYER_CAST = 1;

class ShadowCascade {
  cam: THREE.OrthographicCamera;
  rt: THREE.WebGLRenderTarget;
  half: number;
  constructor(half: number, size: number) {
    this.half = half;
    this.cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 160);
    this.cam.layers.set(LAYER_CAST);
    this.rt = new THREE.WebGLRenderTarget(size, size, { depthTexture: new THREE.DepthTexture(size, size), minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  }
  update(focus: THREE.Vector3, matrix: THREE.Matrix4) {
    this.cam.position.copy(focus).addScaledVector(G.uSunDir.value, 70);
    this.cam.lookAt(focus);
    this.cam.updateMatrixWorld();
    // texel snapping to stop shadow shimmer
    const texel = (this.half * 2) / this.rt.width;
    const p = focus.clone().applyMatrix4(this.cam.matrixWorldInverse);
    const dx = p.x - Math.round(p.x / texel) * texel, dy = p.y - Math.round(p.y / texel) * texel;
    this.cam.position.add(new THREE.Vector3(dx, dy, 0).applyQuaternion(this.cam.quaternion));
    this.cam.updateMatrixWorld();
    matrix.multiplyMatrices(this.cam.projectionMatrix, this.cam.matrixWorldInverse);
  }
}

const QUAD_VERT = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`;

class CelScenePass extends Pass {
  gbuf: THREE.WebGLRenderTarget;
  quad: FullScreenQuad;
  mat: THREE.ShaderMaterial;
  near = new ShadowCascade(5.5, 2048);
  far = new ShadowCascade(34, 2048);
  depthMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });
  focus = new THREE.Vector3(0, 1, 9);
  frame = 0;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = true;
    this.gbuf = new THREE.WebGLRenderTarget(4, 4, { count: 2, depthTexture: new THREE.DepthTexture(4, 4, THREE.FloatType) });
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        tColor: { value: this.gbuf.textures[0] }, tNormal: { value: this.gbuf.textures[1] }, tDepth: { value: this.gbuf.depthTexture },
        uTexel: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 900 }, uInk: { value: INK }, uW: { value: 1 },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor, tNormal, tDepth;
        uniform vec2 uTexel; uniform float uNear, uFar, uW; uniform vec3 uInk;
        varying vec2 vUv;
        float lin(float d){ return uNear*uFar/(uFar - d*(uFar-uNear)); }
        void main(){
          vec4 col = texture2D(tColor, vUv);
          vec4 c = texture2D(tNormal, vUv);
          float dc = lin(texture2D(tDepth, vUv).x);
          vec2 o = uTexel*uW;
          vec3 n[4]; float d[4]; float cls = c.a;
          vec2 off[4];
          off[0]=vec2(o.x,0.0); off[1]=vec2(-o.x,0.0); off[2]=vec2(0.0,o.y); off[3]=vec2(0.0,-o.y);
          float inkNear = c.a;
          for(int i=0;i<4;i++){
            vec4 s = texture2D(tNormal, vUv+off[i]);
            n[i] = s.xyz*2.0-1.0; d[i] = lin(texture2D(tDepth, vUv+off[i]).x);
            inkNear = min(inkNear, s.a);
            inkNear = min(inkNear, texture2D(tNormal, vUv+off[i]*2.0).a);
          }
          /* never double the hull ink: screen-space lines only where no hull/no-edge pixel is adjacent */
          float e = 0.0;
          if(inkNear > 0.4 && cls > 0.4){
            vec3 cn = c.xyz*2.0-1.0;
            float ne = 0.0;
            for(int i=0;i<4;i++) ne = max(ne, 1.0-dot(cn,n[i]));
            float lap = abs(d[0]+d[1]-2.0*dc) + abs(d[2]+d[3]-2.0*dc);
            float de = smoothstep(0.012, 0.03, lap/dc);
            float fade = 1.0 - smoothstep(60.0, 120.0, dc);
            e = max(smoothstep(0.22,0.4,ne)*(1.0-smoothstep(35.0,70.0,dc)), de*fade);
          }
          gl_FragColor = vec4(mix(col.rgb, mix(uInk, col.rgb*0.3, 0.35), e*0.82), 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
    G.uNearMap.value = this.near.rt.depthTexture;
    G.uFarMap.value = this.far.rt.depthTexture;
  }
  setSize(w: number, h: number) {
    this.gbuf.setSize(w, h);
    this.mat.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.mat.uniforms.uW.value = Math.max(1, Math.round(h / 900));
  }
  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget) {
    const scene = this.scene;
    // shadows: tight cascade each frame, wide cascade every other frame
    scene.overrideMaterial = this.depthMat;
    this.near.update(this.focus, G.uNearMatrix.value);
    const saveNear = G.uNearMap.value, saveFar = G.uFarMap.value;
    renderer.setRenderTarget(this.near.rt);
    renderer.clear();
    renderer.render(scene, this.near.cam);
    if (this.frame++ % 2 === 0) {
      this.far.update(new THREE.Vector3(0, 0, 2), G.uFarMatrix.value);
      renderer.setRenderTarget(this.far.rt);
      renderer.clear();
      renderer.render(scene, this.far.cam);
    }
    scene.overrideMaterial = null;
    G.uNearMap.value = saveNear;
    G.uFarMap.value = saveFar;

    G.uPx.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / this.gbuf.height / this.camera.zoom;
    renderer.setRenderTarget(this.gbuf);
    renderer.clear();
    renderer.render(scene, this.camera);
    this.mat.uniforms.uNear.value = this.camera.near;
    this.mat.uniforms.uFar.value = this.camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2() }, uSpeed: { value: 0 }, uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    uSunScreen: { value: new THREE.Vector3(0, 0, 0) }, uTime: { value: 0 }, uFade: { value: 0 }, uDesat: { value: 0 },
  },
  vertexShader: QUAD_VERT,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 uTexel, uCenter; uniform float uSpeed, uTime, uFade, uDesat; uniform vec3 uSunScreen;
    varying vec2 vUv;
    float luma(vec3 c){ return dot(c, vec3(0.299,0.587,0.114)); }
    void main(){
      vec3 m = texture2D(tDiffuse, vUv).rgb;
      float lm = luma(m);
      float nw = luma(texture2D(tDiffuse, vUv+vec2(-1.0,-1.0)*uTexel).rgb), ne = luma(texture2D(tDiffuse, vUv+vec2(1.0,-1.0)*uTexel).rgb);
      float sw = luma(texture2D(tDiffuse, vUv+vec2(-1.0,1.0)*uTexel).rgb), se = luma(texture2D(tDiffuse, vUv+vec2(1.0,1.0)*uTexel).rgb);
      float mn = min(lm, min(min(nw,ne),min(sw,se))), mx = max(lm, max(max(nw,ne),max(sw,se)));
      vec3 col = m;
      if(mx-mn > 0.06){
        vec2 dir = vec2(-((nw+ne)-(sw+se)), ((nw+sw)-(ne+se)));
        float r = 1.0/(min(abs(dir.x),abs(dir.y)) + max((nw+ne+sw+se)*0.03, 0.0078));
        dir = clamp(dir*r, -6.0, 6.0)*uTexel;
        vec3 a = 0.5*(texture2D(tDiffuse, vUv-dir*0.1667).rgb + texture2D(tDiffuse, vUv+dir*0.1667).rgb);
        vec3 b = a*0.5 + 0.25*(texture2D(tDiffuse, vUv-dir*0.5).rgb + texture2D(tDiffuse, vUv+dir*0.5).rgb);
        float lb = luma(b);
        col = (lb<mn||lb>mx) ? a : b;
      }
      /* sports-broadcast grade: gentle contrast + saturation */
      float l = luma(col);
      col = mix(vec3(l), col, 1.1 - uDesat);
      col = (col-0.5)*1.045+0.5;
      /* graphic sun glare */
      if(uSunScreen.z > 0.0){
        vec2 p = (vUv - uSunScreen.xy)*vec2(uTexel.y/uTexel.x, 1.0);
        col += vec3(1.0,0.8,0.45)*exp(-length(p)*4.0)*0.22*uSunScreen.z;
      }
      vec2 q = vUv-0.5;
      col *= 1.0 - dot(q,q)*0.34;
      /* radial speed lines */
      if(uSpeed > 0.001){
        vec2 p = (vUv-uCenter)*vec2(uTexel.y/uTexel.x, 1.0);
        float a = atan(p.y,p.x);
        float k = fract(sin(floor(a*60.0)*91.7 + floor(uTime*24.0)*7.3)*4375.5);
        float line = step(0.9,k)*smoothstep(0.45+k*0.2, 0.95, length(p));
        col = mix(col, vec3(1.0,0.98,0.92), line*uSpeed*0.4);
      }
      col = mix(col, vec3(0.06,0.05,0.13), uFade);
      gl_FragColor = vec4(col,1.0);
    }`,
};

export class Pipeline {
  composer: EffectComposer;
  scenePass: CelScenePass;
  final: ShaderPass;
  dpr: number;
  maxDpr: number;
  private acc = 0;
  private n = 0;
  fps = 60;
  adaptive = true;
  private ceiling = 4;
  renderer: THREE.WebGLRenderer;
  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.renderer = renderer;
    this.maxDpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = this.maxDpr;
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4));
    this.scenePass = new CelScenePass(scene, camera);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.scenePass);
    this.composer.addPass(this.final);
  }
  resize(w: number, h: number) {
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.dpr);
    this.composer.setSize(w, h);
    this.final.uniforms.uTexel.value.set(1 / (w * this.dpr), 1 / (h * this.dpr));
    G.uLineScale.value = Math.max(0.6, (h * this.dpr) / 900);
  }
  /** Adaptive resolution: step DPR down if frame time exceeds budget, back up when there is headroom. */
  adapt(dt: number) {
    if (!this.adaptive) return false;
    this.acc += Math.min(dt, 0.1);
    if (++this.n < 45) return false;
    this.fps = this.n / this.acc;
    this.acc = 0;
    this.n = 0;
    const old = this.dpr;
    if (this.fps < 55 && this.dpr > 0.75) {
      this.dpr = Math.max(0.75, this.dpr - 0.2);
      this.ceiling = this.dpr + 0.1; // don't bounce straight back into a frame drop
    }
    else if (this.fps > 58.5 && this.dpr < Math.min(this.maxDpr, this.ceiling)) this.dpr = Math.min(this.maxDpr, this.ceiling, this.dpr + 0.1);
    return old !== this.dpr;
  }
  render() {
    this.composer.render();
  }
}
