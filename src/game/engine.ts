import * as THREE from "three";
import { V, clamp, lerp, rng, range, smooth, angleLerp, DEG } from "./math";
import type { UIState, Settings, ShotId, Intent, Foot, Special, Delivery, TimingGrade, Zone, Innings, Callout, DrsData, CameraMode, Phase } from "./types";
import { G, applyPreset } from "./render/materials";
import { Pipeline } from "./render/pipeline";
import { makeSky, turfMaterial, makeTufts, Pitch, PITCH, PITCH_INFO } from "./world/ground";
import { Stadium } from "./world/stadium";
import { Wicket, BallView, Trail, Vfx, BALL_R } from "./world/props";
import { Athlete } from "./players/athlete";
import { newPose, copyPose, mixPose, solve, BONES, B, type Pose, type Solved } from "./players/rig";
import type { Role, Kit, Look } from "./players/body";
import { SHOTS, stancePose, swingPose, planSwing, phaseAt, fitImpact, recoverPose, RECOVERY, STEP_WINDOW, type SwingPlan } from "./anim/batting";
import { RigDebug } from "./debug/rigDebug";
import { checkRig } from "./debug/rigCheck";
import * as A from "./anim/actions";
import { STEP, newBall, cloneBall, stepBall, predict, solveDelivery, sweepBat, faceFor, rebound, edgeRebound, hitCapsule, ZONE_EFF, type BallState, type BatFrame, type BatHit, type Sample, type Surface } from "./sim/ball";
import { TEAMS, newInnings, pickBowler, arsenal, isSpinner, maxOversPer, powerplayOvers, bouncerLimit, overStr, PRESETS_FIELD, validateField, aiDelivery, aiShot, type XZ } from "./sim/match";
import { CameraRig } from "./camera";
import { Sound } from "./audio";

const KEEPER_Z = 17.2, KEEPER_UP = 11.35, CREASE_Z = 9.05, POP = PITCH.popZ;

interface Fielder { ath: Athlete; home: XZ; pos: THREE.Vector3; yaw: number; dist: number; state: "ready" | "chase" | "dive" | "pickup" | "throw" | "hold" | "catch" | "slide" | "emote"; t: number; target: THREE.Vector3; eta: number; dir: number; air: boolean; emote: A.Emote; blend: Pose; blendT: number; lastState: string }

interface BallPlan { t: number; samples: Sample[] }
interface SwingState { plan: SwingPlan; t: number; rate: number; err: number; grade: TimingGrade; intent: Intent; prev: BatFrame | null; hit: boolean; shudder: number; P: number; dirOut: THREE.Vector3 }
interface Outcome { runsBat: number; byes: number; legByes: number; wicket: null | "bowled" | "caught" | "lbw" | "run out" | "stumped" | "hit wicket"; fielder?: string; outEnd?: number; wide: boolean; noBall: boolean; boundary: 0 | 4 | 6; done: boolean; dead: boolean }
interface Frame { a: Float32Array[]; ball: number[]; w: number[] }

export interface Harness { manual: boolean }

export class Engine {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  rig = new CameraRig();
  pipe: Pipeline;
  sound = new Sound();
  stadium = new Stadium();
  pitch = new Pitch();
  turf = turfMaterial();
  wickets = [new Wicket(PITCH.stumpZ), new Wicket(-PITCH.stumpZ)];
  ballView = new BallView();
  trail = new Trail();
  vfx = new Vfx();
  private timer = new THREE.Timer();
  private cache = new Map<string, Athlete>();
  private athletes: Athlete[] = [];

  striker!: Athlete;
  nonStriker!: Athlete;
  bowler!: Athlete;
  keeper!: Athlete;
  fielders: Fielder[] = [];
  umpires: Athlete[] = [];
  private keep = { x: 0, z: KEEPER_Z, take: null as THREE.Vector3 | null, amt: 0, shuffle: 0, state: "keep", t: 0, dir: 1 };

  ui: UIState;
  private listeners = new Set<() => void>();
  private snapshotUI: UIState;
  private dirty = true;

  ball: BallState = newBall();
  private prevBall = V();
  private surface: Surface;
  private acc = 0;
  time = 0;
  private pt = 0; // time in phase
  private bt = 0; // bowler clock relative to release
  private hitstop = 0;
  private swing: SwingState | null = null;
  private pending: { id: ShotId; intent: Intent; az: number | null; foot: Foot; advance: boolean } | null = null;
  private plan: BallPlan | null = null;
  private out: Outcome = blankOutcome();
  private delivery: Delivery = { type: "seam", lineX: 0.1, lengthZ: 6.2, effort: 0.8, around: false };
  private bowlStyle: A.BowlStyle = { pace: true, arm: -1, runSpeed: 6.2, runTime: 2.7 };
  private released = false;
  private releaseNoBall = false;
  private meterDir = 0;
  private dispersionSeed = rng(11);
  private aiR = rng(2024);
  private bouncersThisOver = 0;
  private holder: Fielder | "keeper" | null = null;
  private throwTo: { end: number; t: number; dur: number; from: THREE.Vector3; err: boolean } | null = null;
  private run = { active: false, progress: 0, dir: 1, count: 0, queued: false, ends: [1, -1], dive: false, back: false };
  private padHit: { point: THREE.Vector3; state: BallState; offered: boolean } | null = null;
  private edgeToKeeper = false;
  private padInfo = "";
  private drsCtx: { kind: "lbw" | "edge"; pitchX: number; impact: THREE.Vector3; atStumps: THREE.Vector3; onField: boolean; edge: boolean; path: THREE.Vector3[] } | null = null;
  private drsMesh: THREE.Group | null = null;
  private frames: Frame[] = [];
  private replay: { i: number; prevPhase: Phase; cam: number } | null = null;
  private calloutId = 0;
  private guardOffset = 0;
  private batterX = 0;
  private reticle: THREE.Mesh;
  private dispRing: THREE.Mesh;
  private keys = new Set<string>();
  private mouse = new THREE.Vector2();
  private mouseAim: number | null = null;
  private padPrev: boolean[] = [];
  private speedLines = 0;
  private stepAcc = 0;
  private emotes = new Map<Athlete, { e: A.Emote; t: number }>();
  private milestone = new Set<string>();
  private signal: A.Signal = "idle";
  private signalT = 0;
  manual = false;
  private disposed = false;
  private viewH = 900;
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    THREE.ColorManagement.enabled = false;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", preserveDrawingBuffer: false });
    if (!this.renderer.capabilities.isWebGL2) throw new Error("This game needs WebGL 2.");
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.info.autoReset = false;
    this.pipe = new Pipeline(this.renderer, this.scene, this.rig.camera);
    this.surface = { type: "flat", pitch: this.pitch };

    const turf = new THREE.Mesh(new THREE.CircleGeometry(70, 96), this.turf);
    turf.rotation.x = -Math.PI / 2;
    this.reticle = new THREE.Mesh(new THREE.RingGeometry(0.13, 0.19, 32), markerMat(0xffe14d, 1));
    this.dispRing = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 48), markerMat(0xffffff, 0.75));
    for (const m of [this.reticle, this.dispRing]) {
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      m.renderOrder = 4;
    }
    this.scene.add(makeSky(), turf, this.pitch.mesh, makeTufts(5200), this.stadium.group, this.wickets[0].group, this.wickets[1].group, this.ballView.group, this.trail.mesh, this.vfx.group, this.reticle, this.dispRing);

    this.ui = initialUI();
    this.snapshotUI = { ...this.ui };
    this.applySettings();
    this.buildCast(newInnings(0));
    this.ui.innings = [newInnings(0)];
    this.resetPositions();
    this.bindInput();
    this.resize();
    // warm every shader program up front so the first delivery never hitches
    this.renderer.compile(this.scene, this.rig.camera);
  }

  /* ================= public API (HUD) ================= */
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => void this.listeners.delete(l);
  };
  getSnapshot = () => this.snapshotUI;
  private emit() { this.dirty = true; }
  private flush() {
    if (!this.dirty) return;
    this.dirty = false;
    this.snapshotUI = { ...this.ui };
    this.listeners.forEach((l) => l());
  }

  setSettings(p: Partial<Settings>) {
    this.ui.settings = { ...this.ui.settings, ...p };
    this.applySettings();
    this.emit();
  }
  private applySettings() {
    const s = this.ui.settings;
    applyPreset(s.time);
    this.stadium.setFlood(G.uFlood.value);
    if (this.pitch.type !== s.pitch || this.ui.phase === "menu") this.pitch.paint(s.pitch);
    this.surface.type = s.pitch;
    this.sound.setBreeze(s.breeze);
  }

  startMatch() {
    this.sound.unlock();
    this.sound.click();
    this.sound.setBreeze(this.ui.settings.breeze);
    this.pitch.paint(this.ui.settings.pitch);
    const won = this.aiR() < 0.5 ? 0 : 1;
    this.ui.toss = { won, choice: won === 1 ? (this.aiR() < 0.5 ? "bat" : "bowl") : null };
    this.ui.userTeam = 0;
    this.ui.result = null;
    this.ui.target = null;
    this.ui.showPanel = "none";
    this.setPhase("toss");
  }
  chooseToss(choice: "bat" | "bowl") {
    if (!this.ui.toss) return;
    this.sound.click();
    if (this.ui.toss.won === this.ui.userTeam) this.ui.toss.choice = choice;
    const t = this.ui.toss;
    const battingFirst = t.choice === "bat" ? t.won : 1 - t.won;
    this.ui.innings = [newInnings(battingFirst)];
    this.ui.current = 0;
    this.startInnings();
  }
  private startInnings() {
    const inn = this.inn;
    this.ui.userBatting = inn.team === this.ui.userTeam;
    inn.bowler = pickBowler(inn, this.ui.settings.overs, this.ui.settings.pitch);
    this.milestone.clear();
    this.buildCast(inn);
    this.setFieldPreset("Powerplay Ring", true);
    this.resetPositions();
    this.updateBoard();
    this.setPhase("intro");
  }
  skip() {
    if (this.ui.phase === "intro") this.nextBall();
    else if (this.ui.phase === "replay") this.endReplay();
    else if (this.ui.phase === "dead" && this.pt > 0.6) this.finishBall();
    else if (this.ui.phase === "break") this.startInnings();
  }
  setCamera(c: CameraMode) {
    this.ui.camera = c;
    this.sound.click();
    this.emit();
  }
  setPanel(p: UIState["showPanel"]) {
    this.ui.showPanel = p;
    this.sound.click();
    this.emit();
  }
  quitToMenu() {
    this.ui.showPanel = "none";
    this.ui.drs = null;
    this.clearDrs();
    this.setPhase("menu");
  }
  setDelivery(p: Partial<Delivery>) {
    if (this.ui.phase !== "ready") return;
    Object.assign(this.delivery, p);
    if (p.type) {
      const def = this.def();
      this.delivery.lengthZ = def.z;
      this.sound.click();
    }
    this.delivery.lineX = clamp(this.delivery.lineX, -1.2, 1.4);
    this.delivery.lengthZ = clamp(this.delivery.lengthZ, -0.3, 11.5);
    if (p.around !== undefined || p.type || p.width !== undefined) this.placeBowler(-this.bowlStyle.runTime);
    this.publishBowl();
  }
  chooseBowler(i: number) {
    const inn = this.inn;
    if (this.ui.phase !== "ready" || inn.balls % 6 !== 0 || i === inn.lastBowler || inn.bowl[i].balls >= maxOversPer(this.ui.settings.overs) * 6) return;
    inn.bowler = i;
    this.sound.click();
    this.buildCast(inn);
    this.resetPositions();
    this.defaultDelivery();
  }
  setFieldPreset(name: string, silent = false) {
    const lefty = !!TEAMS[this.inn.team].players[this.inn.striker].lefty;
    this.ui.fieldPreset = name;
    this.ui.field = PRESETS_FIELD[name].map((p) => ({ x: lefty ? -p.x : p.x, z: p.z }));
    this.ui.fieldError = validateField(this.ui.field, this.ui.powerplay, lefty, true);
    this.placeFielders();
    if (!silent) this.sound.click();
    this.emit();
  }
  moveFielder(i: number, x: number, z: number) {
    if (this.ui.phase !== "ready" || this.ui.userBatting) return;
    this.ui.field = this.ui.field.map((f, k) => (k === i ? { x, z } : f));
    const lefty = !!TEAMS[this.inn.team].players[this.inn.striker].lefty;
    this.ui.fieldError = validateField(this.ui.field, this.ui.powerplay, lefty, true);
    this.ui.fieldPreset = "Custom";
    this.placeFielders();
    this.emit();
  }
  toggleKeeper() {
    this.ui.keeperUp = !this.ui.keeperUp;
    this.sound.click();
    if (this.ui.phase === "ready") this.resetPositions();
    this.emit();
  }

  /* ================= cast ================= */
  private get inn(): Innings {
    return this.ui.innings[this.ui.current];
  }
  private athlete(team: number, idx: number, role: Role): Athlete {
    const key = `${team}:${idx}:${role}`;
    let a = this.cache.get(key);
    if (!a) {
      if (team < 0) {
        const kit: Kit = { shirt: 0xf2ead8, trim: 0xd8486a, pants: 0x262a44, cap: 0xf4f1ea, accent: 0x1b2150 };
        a = new Athlete(role, kit, { skin: idx ? 0xc08a62 : 0xeab795, hair: idx ? 0x1d1620 : 0x9b9aa8, beard: idx ? 0 : 2, build: 1.08, height: 1, longSleeve: true, hairStyle: idx, sunglasses: idx === 0 }, "", 0);
      } else {
        const p = TEAMS[team].players[idx];
        const look: Look = {
          skin: p.skin, hair: p.hair, beard: p.beard, hairStyle: p.num % 3,
          build: role === "bowler" && !isSpinner(p) ? 0.95 : role === "batter" ? 1.03 : 1,
          height: role === "batter" ? 1 : role === "keeper" ? 0.98 : p.role === "pace" ? 1.05 : 1,
          longSleeve: p.num % 4 === 3,
        };
        a = new Athlete(role, TEAMS[team].kit, look, p.name.split(" ")[1], p.num);
      }
      this.cache.set(key, a);
    }
    return a;
  }
  private buildCast(inn: Innings) {
    for (const a of this.athletes) this.scene.remove(a.group);
    const bt = inn.team, ft = 1 - inn.team;
    this.striker = this.athlete(bt, inn.striker, "batter");
    this.nonStriker = this.athlete(bt, inn.nonStriker, "batter");
    this.bowler = this.athlete(ft, inn.bowler, "bowler");
    const wk = TEAMS[ft].players.findIndex((p) => p.role === "wk");
    this.keeper = this.athlete(ft, wk, "keeper");
    const others = TEAMS[ft].players.map((_, i) => i).filter((i) => i !== wk && i !== inn.bowler);
    this.fielders = others.map((i) => ({
      ath: this.athlete(ft, i, "fielder"), home: { x: 0, z: 0 }, pos: V(), yaw: 0, dist: 0, state: "ready" as const, t: 0, target: V(), eta: 0, dir: 1, air: false, emote: "cheer" as const, blend: newPose(), blendT: 1, lastState: "ready",
    }));
    this.umpires = [this.athlete(-1, 0, "umpire"), this.athlete(-1, 1, "umpire")];
    this.athletes = [this.striker, this.nonStriker, this.bowler, this.keeper, ...this.fielders.map((f) => f.ath), ...this.umpires];
    for (const a of this.athletes) {
      a.group.visible = true;
      a.setFade(1);
      this.scene.add(a.group);
    }
    const p = TEAMS[ft].players[inn.bowler];
    const pace = !isSpinner(p);
    this.bowlStyle = { pace, arm: p.lefty ? 1 : -1, runSpeed: pace ? 6.1 : 3.0, runTime: pace ? 2.6 : 1.5 };
  }

  private get lefty() { return !!TEAMS[this.inn.team].players[this.inn.striker].lefty; }
  private get s() { return this.lefty ? -1 : 1; }
  private def() {
    const p = TEAMS[1 - this.inn.team].players[this.inn.bowler];
    const list = arsenal(p);
    return list.find((d) => d.id === this.delivery.type) ?? list[0];
  }

  private placeFielders() {
    this.fielders.forEach((f, i) => {
      const h = this.ui.field[i] ?? { x: 20, z: 0 };
      f.home = h;
      f.pos.set(h.x, 0, h.z);
      f.yaw = Math.atan2(-h.x, CREASE_Z - h.z);
      f.state = "ready";
      f.ath.group.position.copy(f.pos);
      f.ath.group.rotation.y = f.yaw;
    });
  }

  private resetPositions() {
    const s = this.s;
    this.batterX = -s * (0.2 - this.guardOffset);
    this.striker.group.position.set(this.batterX, 0, CREASE_Z);
    this.striker.group.rotation.y = (s * Math.PI) / 2;
    this.striker.group.visible = true;
    this.run = { active: false, progress: 0, dir: 1, count: 0, queued: false, ends: [1, -1], dive: false, back: false };
    this.wickets.forEach((w) => w.reset());
    this.swing = null;
    this.pending = null;
    this.plan = null;
    this.released = false;
    this.holder = null;
    this.throwTo = null;
    this.padHit = null;
    this.edgeToKeeper = false;
    this.out = blankOutcome();
    this.emotes.clear();
    this.signal = "idle";
    this.manualIdx = -1;
    this.directHit = null;
    this.ui.throwMeter = -1;
    this.trail.clear();
    const spin = !this.bowlStyle.pace;
    const up = this.ui.keeperUp || spin;
    Object.assign(this.keep, { x: 0, z: up ? KEEPER_UP : KEEPER_Z, take: null, amt: 0, shuffle: 0, state: "keep", t: 0 });
    this.keeper.group.position.set(0, 0, this.keep.z);
    this.keeper.group.rotation.y = Math.PI;
    this.placeFielders();
    this.placeBowler(-this.bowlStyle.runTime);
    this.ball = newBall();
    this.ball.p.set(0, -5, 0);
  }

  private bowlSide() {
    return (this.bowlStyle.arm < 0 ? 1 : -1) * (this.delivery.around ? -1 : 1);
  }
  private placeBowler(t: number) {
    const side = this.bowlSide();
    const x = side * ((this.delivery.around ? 0.85 : 0.62) + (this.delivery.width ?? 0) * 0.3);
    this.bowler.group.position.set(x + side * range(t, 0.15, 1) * 1.1, 0, -8.85 + A.bowlerOffset(this.bowlStyle, t));
    this.bowler.group.rotation.y = 0;
    A.bowlerPose(this.bowler.pose, this.bowlStyle, t, 1 - this.inn.bowl[this.inn.bowler].stamina / 100);
    this.bowler.pose.look.set(0, 1.0, 16);
  }

  private defaultDelivery() {
    const def = this.def();
    this.delivery = { type: def.id, lineX: clamp(0.1 - def.turn * 0.13 - def.swing * 0.012, -0.1, 0.45) * this.s, lengthZ: def.z, effort: 0.8, around: this.delivery.around };
    this.publishBowl();
  }
  private dispersion() {
    const inn = this.inn;
    const p = TEAMS[1 - inn.team].players[inn.bowler];
    return (0.1 + (100 - p.bowl) * 0.004 + (100 - inn.bowl[inn.bowler].stamina) * 0.004) * (0.75 + this.delivery.effort * 0.4);
  }
  private publishBowl() {
    this.ui.bowl = { delivery: { ...this.delivery }, meter: this.ui.bowl.meter, dispersion: this.dispersion() };
    this.emit();
  }

  /* ================= flow ================= */
  private setPhase(p: Phase) {
    this.ui.phase = p;
    this.pt = 0;
    this.emit();
  }

  private raise = false;
  private nextBall() {
    const inn = this.inn;
    this.buildCast(inn);
    this.ui.powerplay = inn.balls < powerplayOvers(this.ui.settings.overs) * 6;
    // the AI captain sets the field when the user is batting
    if (this.ui.userBatting) {
      const over = Math.floor(inn.balls / 6);
      const spin = !this.bowlStyle.pace;
      const name = this.ui.powerplay ? (over === 0 && !spin ? "Attacking Slips" : "Powerplay Ring") : over >= this.ui.settings.overs - 2 ? "Death Defensive" : spin ? "Spin Close-In" : this.aiR() < 0.25 ? "Bouncer Trap" : "Off Side Packed";
      if (inn.balls % 6 === 0 || this.ui.fieldPreset !== name) this.setFieldPreset(name, true);
      else this.setFieldPreset(this.ui.fieldPreset, true);
      // field restrictions must be legal
      let n = 0;
      while (this.ui.fieldError && n++ < 9) {
        const f = this.ui.field.reduce((best, p, i) => (Math.hypot(p.x, p.z) > Math.hypot(this.ui.field[best].x, this.ui.field[best].z) ? i : best), 0);
        this.ui.field[f] = { x: this.ui.field[f].x * 0.42, z: this.ui.field[f].z * 0.42 };
        this.ui.fieldError = validateField(this.ui.field, this.ui.powerplay, this.lefty, true);
      }
    } else if (this.ui.fieldPreset !== "Custom") this.setFieldPreset(this.ui.fieldPreset, true);
    this.resetPositions();
    this.defaultDelivery();
    this.ui.timing = null;
    this.ui.drs = null;
    this.ui.canReview = false;
    this.ui.running = null;
    this.ui.special = "none";
    this.ui.speed = 0;
    this.ui.banner = this.ui.userBatting ? "Take guard" : "Set your delivery, then SPACE to run in";
    this.ui.bowl.meter = -1;
    this.updateBoard();
    if (this.ui.freeHit) { this.signal = "freehit"; this.signalT = 0; this.callout("FREE HIT!", "gold"); }
    this.setPhase("ready");
    if (this.raise) {
      this.emotes.set(this.striker, { e: "batraise", t: 0 });
      this.raise = false;
      this.pt = -2.2;
    }
  }

  startRunUp() {
    if (this.ui.phase !== "ready") return;
    if (!this.ui.userBatting) {
      if (this.ui.fieldError) {
        this.callout("ILLEGAL FIELD", "red", this.ui.fieldError);
        return;
      }
      this.ui.bowl.meter = 0;
      this.meterDir = 1;
    } else {
      const inn = this.inn;
      const bowler = TEAMS[1 - inn.team].players[inn.bowler];
      const legRuns = inn.wagon.filter((w) => w.x * this.s < 0).reduce((a, w) => a + w.runs, 0);
      const all = inn.wagon.reduce((a, w) => a + w.runs, 0) || 1;
      const d = aiDelivery({ bowler, spinner: isSpinner(bowler), confidence: inn.confidence[inn.striker], over: Math.floor(inn.balls / 6), overs: this.ui.settings.overs, bouncersThisOver: this.bouncersThisOver, limit: bouncerLimit(this.ui.settings.overs), r: this.aiR, wagonLegBias: legRuns / all, wear: inn.balls / (this.ui.settings.overs * 6) });
      this.delivery = { type: d.def.id, lineX: clamp(d.x - d.def.turn * 0.16 - d.def.swing * 0.012, -0.22, 0.5) * this.s, lengthZ: d.z, effort: d.effort, around: false };
      this.releaseNoBall = this.aiR() < 0.012;
    }
    this.bt = -this.bowlStyle.runTime;
    this.ui.banner = "";
    this.emotes.clear();
    this.stepAcc = 0;
    this.frames = [];
    this.setPhase("runup");
  }

  /** User release timing: sweet spot near 0.8 of the gauge, overstep beyond 0.92. */
  release() {
    if (this.ui.phase !== "runup" || this.ui.userBatting || this.meterDir === 0) return;
    this.meterDir = 0;
    this.releaseNoBall = this.ui.bowl.meter > 0.92;
    this.sound.click();
    this.emit();
  }

  private doRelease() {
    this.released = true;
    const inn = this.inn;
    const def = this.def();
    const b = inn.bowl[inn.bowler];
    const stam = b.stamina / 100;
    // release point = the actual hand of the posed bowler
    this.bowler.apply();
    const hand = this.bowlStyle.arm < 0 ? this.bowler.info.handR : this.bowler.info.handL;
    const from = this.bowler.toWorld(hand);
    const effort = this.delivery.effort;
    let kmh = lerp(def.speed[0], def.speed[1], effort) * (0.9 + stam * 0.1) * PITCH_INFO[this.surface.type].pace;
    let disp = this.dispersion();
    if (!this.ui.userBatting) {
      // no release press: the ball still comes out, just loose and inaccurate
      if (this.meterDir !== 0) { this.ui.bowl.meter = 0.45; this.meterDir = 0; }
      const q = Math.abs(this.ui.bowl.meter - 0.82);
      disp *= q < 0.06 ? 0.3 : 0.6 + q * 2.6;
      kmh *= q < 0.06 ? 1.01 : 1 - q * 0.08;
    } else disp *= 0.38;
    const a = this.dispersionSeed() * 6.283, rr = Math.sqrt(this.dispersionSeed()) * disp;
    const tx = this.delivery.lineX + Math.cos(a) * rr * 0.6;
    const tz = PITCH.stumpZ - clamp(this.delivery.lengthZ + Math.sin(a) * rr * 2.2, -0.4, 12);
    const proto = newBall();
    const s = this.s;
    const age = inn.balls / (this.ui.settings.overs * 6);
    const swingAge = def.id === "reverse" ? clamp((age - 0.3) * 2.2, 0.15, 1.15) : clamp(1.15 - age * 0.7, 0.35, 1);
    proto.swing = def.swing * s * swingAge * (def.kind === "pace" ? 1 : 0.8);
    proto.swing *= 1 + (this.delivery.seamAngle ?? 0) * 0.55;
    proto.late = def.late;
    proto.dip = def.dip;
    proto.turn = def.turn * s * (0.55 + effort * 0.15);
    proto.seam = def.seam * s * (this.dispersionSeed() < 0.5 && def.id === "seam" ? -1 : 1);
    proto.kick = def.kick;
    const speed = kmh / 3.6;
    this.ball = solveDelivery(from, tx, tz, speed, proto, this.surface, def.full);
    this.prevBall.copy(this.ball.p);
    this.ui.speed = Math.round(kmh);
    this.ballView.mat.uniforms.uRough.value = clamp(age * 1.4, 0, 1);
    this.ballView.setSeam(def.swing ? Math.sign(def.swing * s) * 0.35 : 0);
    this.trail.clear();
    this.trail.setColor(def.color, kmh > 140 ? 1 : 0.3);
    this.plan = { t: 0, samples: predict(this.ball, this.surface, 3, (c) => c.p.z > 20) };
    this.sound.whoosh(speed);
    if (speed > 39) this.rig.fovKick = 0.05;
    this.reticle.visible = false;
    this.dispRing.visible = false;
    this.clearRibbon();
    if (this.ui.userBatting && this.ui.settings.mode === "standard") {
      const landing = this.plan.samples.find((x) => x.bounces > 0);
      if (landing) {
        this.reticle.visible = true;
        this.reticle.position.set(landing.p.x, 0.02, landing.p.z);
        this.reticle.scale.setScalar(1.9);
      }
    }
    this.setPhase("flight");
    if (!this.ui.userBatting) this.planAiBat();
    if (this.releaseNoBall) {
      this.out.noBall = true;
      this.signal = "noball";
      this.signalT = 0;
      this.callout("NO BALL", "red", this.ui.userBatting ? "Front foot — free hit coming" : "Overstepped");
    }
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      this.triggerShot(p.id, p.intent, p.az, p.foot, p.advance);
    }
  }

  /* ---------------- batting ---------------- */
  private sampleAtZ(z: number): { t: number; p: THREE.Vector3; v: THREE.Vector3; bounces: number } | null {
    const sm = this.plan!.samples;
    for (let i = 1; i < sm.length; i++)
      if (sm[i].p.z >= z) {
        const a = sm[i - 1], b = sm[i];
        const k = clamp((z - a.p.z) / (b.p.z - a.p.z || 1), 0, 1);
        return { t: lerp(a.t, b.t, k), p: a.p.clone().lerp(b.p, k), v: a.v.clone().lerp(b.v, k), bounces: b.bounces };
      }
    return null;
  }

  /** Where the ball pitches, for footwork and shot auto-selection. */
  private readBall() {
    const bounce = this.plan?.samples.find((s) => s.bounces > 0);
    const at = this.sampleAtZ(POP - 0.1);
    return { length: bounce ? PITCH.stumpZ - bounce.p.z : 0, height: at?.p.y ?? 0.4, line: at?.p.x ?? 0 };
  }

  /** Map a direction + footwork + intent onto the shot library. */
  private chooseShot(az: number | null, intent: Intent, foot: Foot, special: Special): { id: ShotId; foot: "front" | "back" } {
    const r = this.released ? this.readBall() : { length: 5, height: 0.5, line: 0 };
    const lx = r.line * this.s;
    const auto: "front" | "back" = r.length > 7.4 || r.height > 0.98 ? "back" : "front";
    const f = foot === "auto" ? auto : foot;
    if (special === "leave") return { id: "leave", foot: "back" };
    if (special === "duck") return { id: "duck", foot: "back" };
    if (special === "soft") return { id: "soft", foot: f };
    if (special === "sweep") return { id: "sweep", foot: "front" };
    if (special === "paddle") return { id: "paddle", foot: "front" };
    if (special === "slogsweep") return { id: "slogsweep", foot: "front" };
    if (special === "reverse") return { id: "reverse", foot: "front" };
    if (special === "switch") return { id: "switch", foot: "front" };
    if (special === "scoop") return { id: "scoop", foot: "front" };
    if (special === "ramp") return { id: "ramp", foot: "back" };
    if (special === "heli") return { id: "heli", foot: "front" };
    const a = az ?? (lx > 0.3 ? 45 : lx < -0.12 ? -58 : 0);
    if (intent === "defend") return { id: this.released && r.length < 2.8 && r.height < 0.5 ? "block" : f === "front" ? "fdef" : "bdef", foot: f };
    let id: ShotId;
    if (f === "front") {
      if (a > 108) id = "latecut";
      else if (a > 68) id = "squaredrive";
      else if (a > 54) id = "xcover";
      else if (a > 30) id = "coverdrive";
      else if (a > 10) id = "offdrive";
      else if (a >= -10) id = "sdrive";
      else if (a >= -40) id = "ondrive";
      else if (a >= -105) id = "flick";
      else id = "glance";
      if (intent === "loft") id = a > 30 ? "insideout" : a < -45 ? "flick" : "loft";
    } else {
      if (a > 108) id = intent === "loft" || r.height > 1.45 ? "uppercut" : "latecut";
      else if (a > 50) id = "cut";
      else if (a >= -35) id = "punch";
      else if (a >= -125) id = r.height > 1.35 || intent === "loft" ? "hook" : "pull";
      else id = "bglance";
      if (intent === "loft" && a >= -35 && a <= 50) id = "loft";
    }
    return { id, foot: f };
  }

  /** User or AI asks for a shot now. */
  private triggerShot(id: ShotId, intent: Intent, az: number | null, foot: Foot, advance: boolean, forcedErr?: number) {
    if (this.swing) return;
    if (!this.released) {
      this.pending = { id, intent, az, foot, advance };
      return;
    }
    const inn = this.inn;
    const s = this.s;
    const player = TEAMS[inn.team].players[inn.striker];
    const conf = inn.confidence[inn.striker];
    const shot = SHOTS[id];
    const adv = advance ? 1.15 : 0;
    // contact plane in batter space (w = metres toward the bowler from the guard position)
    const nominalW = id === "scoop" ? 0.7 : id === "cut" ? -0.05 : id === "latecut" || id === "uppercut" || id === "bglance" ? -0.2 : shot.fam === "pull" ? 0.22 : shot.foot === "back" ? 0.15 : shot.fam === "sweep" || shot.fam === "reverse" ? 0.55 : 0.5;
    const zc = CREASE_Z - nominalW - adv;
    const at = this.sampleAtZ(zc);
    const swingPlanProbe = planSwing(id, s, null, V(1, 0, 0));
    const D = swingPlanProbe.D;
    const tc = at ? at.t - this.plan!.t : -1;
    // err > 0 = late
    const err = forcedErr ?? D - tc;
    const assist = this.ui.settings.mode === "standard" ? 1.25 : 1;
    const window = (0.8 + conf / 220 + player.bat / 500) * assist;
    const ae = Math.abs(err);
    const grade: TimingGrade = ae < 0.032 * window ? "Perfect" : ae < 0.07 * window ? "Good" : ae < 0.15 * window ? (err > 0 ? "Late" : "Early") : err > 0 ? "Too Late" : "Too Early";

    let target: THREE.Vector3 | null = null;
    let face = V(1, 0, 0);
    let P = 0;
    const outAz = clamp(az ?? shot.az, shot.az - 17, shot.az + 17);
    let el = shot.el;
    if (intent === "ground") el = Math.min(el, 1) - 3;
    if (intent === "loft") el = Math.max(el, 29);
    const mul = intent === "ground" ? 0.86 : intent === "loft" ? 1.17 : intent === "defend" ? 0.2 : 1;
    const dirOut = V(Math.sin(outAz * DEG) * s * Math.cos(el * DEG), Math.sin(el * DEG), -Math.cos(outAz * DEG) * Math.cos(el * DEG));
    P = shot.power * mul * (19 + player.power * 0.1);
    const meetable = at && ae < 0.17 && tc > 0.02 && id !== "leave" && id !== "duck";
    if (meetable) {
      const skill = (1.3 - conf / 220) * (1.25 - player.bat / 260) * (this.ui.settings.mode === "standard" ? 0.85 : 1.05);
      // timing rotates the face: early closes toward leg, late opens toward off
      const yaw = -clamp(err, -0.17, 0.17) * 3.2 * s * (shot.fam === "pull" ? -0.6 : 1);
      const nWorld = faceFor(at.v, dirOut, Math.max(P, 3)).applyAxisAngle(V(0, 1, 0), yaw);
      face = V(-nWorld.z, nWorld.y, nWorld.x * s).normalize();
      target = V(CREASE_Z - at.p.z, at.p.y, (at.p.x - this.batterX) * s);
      // deterministic mis-hit offsets from timing, footwork, height and line
      const lateral = Math.sign(err) * Math.max(0, ae - 0.028 * window) * 0.82 * skill;
      let along = 0;
      const h = at.p.y;
      if (h > shot.high) along -= (h - shot.high) * 0.55;
      if (h < shot.low) along += (shot.low - h) * 0.6;
      const r = this.readBall();
      const wantBack = r.length > 7.6 || r.height > 1.05, wantFront = r.length < 4.6 && r.height < 0.8;
      if ((shot.foot === "front" && wantBack) || (shot.foot === "back" && wantFront)) along += (shot.foot === "front" ? -0.13 : 0.16) * skill;
      const lx = r.line * s;
      let cramp = 0;
      if ((shot.fam === "pull" || shot.fam === "flick" || id === "slogsweep") && lx > 0.4) cramp = (lx - 0.4) * 0.22;
      if ((shot.fam === "cut" || shot.fam === "reverse") && lx < 0.12) cramp = -(0.12 - lx) * 0.3;
      const off = V(face.z, 0, -face.x).normalize(); // toward the off edge
      target.addScaledVector(off, -(lateral + cramp * skill));
      target.y += clamp(along, -0.3, 0.3);
    }
    const plan = planSwing(id, s, target, face, adv);
    this.startStance(plan);
    if (meetable && target) {
      // tilt the handle so the required face normal is achievable
      const k = plan.keys[3];
      const d = V(...k.d);
      d.addScaledVector(face, -d.dot(face)).normalize();
      const g = target.clone().addScaledVector(d, -0.66).addScaledVector(face, -0.048);
      k.d = [d.x, d.y, d.z];
      k.g = [g.x, g.y, g.z];
      plan.grip[3].v.copy(g);
      fitImpact(plan, target);
    }
    const rate = meetable ? clamp(D / tc, 0.55, 2.6) : 1;
    this.swing = { plan, t: 0, rate, err, grade, intent, prev: null, hit: false, shudder: 0, P, dirOut };
    const contactWorld = target ? V(this.batterX + target.z * s, target.y, CREASE_Z - target.x) : null;
    if (meetable && contactWorld) this.reachFor(plan, contactWorld);
    this.dbgShot = { name: shot.name, predicted: contactWorld, impact: null, path: [] };
    if (this.rigDebug) this.traceSwing();
    this.ui.timing = id === "leave" || id === "duck" ? null : { grade, ms: Math.round(err * 1000), shot: shot.name, zone: "miss" };
    this.sound.swish();
    this.emit();
  }

  /** Remember the pose and feet the swing starts from, so nothing snaps when the shot is triggered. */
  private startStance(plan: SwingPlan) {
    const s = this.s;
    copyPose(this.swingStart, this.striker.pose);
    const p = this.swingStart;
    const front = s > 0 ? p.footL : p.footR, back = s > 0 ? p.footR : p.footL;
    plan.from = { ff: [front.x * s, front.z], bf: [back.x * s, back.z], fy: (s > 0 ? p.yawL : p.yawR) * s, by: (s > 0 ? p.yawR : p.yawL) * s };
  }
  private swingStart = newPose();
  private feetKeep = newPose();

  private traceSwing() {
    const sw = this.swing!;
    for (let i = 0; i <= 36; i++) {
      const f = this.batFrameAt((sw.plan.D + 0.46) * (i / 36));
      this.dbgShot.path.push(f.pos.clone().addScaledVector(f.dir, 0.66));
    }
  }
  private rigDebug: RigDebug | null = null;
  private dbgShot: { name: string; predicted: THREE.Vector3 | null; impact: THREE.Vector3 | null; path: THREE.Vector3[] } = { name: "", predicted: null, impact: null, path: [] };
  private dbgTime = 0;
  toggleRigDebug(on = !this.rigDebug) {
    if (on && !this.rigDebug) this.rigDebug = new RigDebug(this.renderer.domElement);
    else if (!on && this.rigDebug) { this.rigDebug.dispose(); this.rigDebug = null; }
  }
  private drawRigDebug() {
    if (!this.rigDebug) return;
    const phase = this.ui.phase;
    if (phase === "replay" || phase === "menu" || phase === "toss") return this.rigDebug.clear();
    const sw = this.swing, t = sw?.t ?? 0, D = sw?.plan.D ?? 1;
    // which feet are in the air right now (index 0 = left)
    const p = this.striker.pose;
    const lifted: [boolean, boolean] = [p.footL.y > 0.093, p.footR.y > 0.093];
    if (sw && t < D * STEP_WINDOW.back[1] && this.s) {
      if (p.footL.y > 0.0901) lifted[0] = true;
      if (p.footR.y > 0.0901) lifted[1] = true;
    }
    const dt = Math.max(0, this.time - this.dbgTime);
    this.dbgTime = this.time;
    this.rigDebug.draw(this.striker, this.rig.camera, { ...this.dbgShot, name: sw ? this.dbgShot.name : "Guard", phase: sw ? phaseAt(D, t) : "Idle" }, dt, lifted);
  }

  /** Closed loop: move weight, feet and hands until the solved sweet spot arrives on the contact point. */
  private reachFor(plan: SwingPlan, want: THREE.Vector3) {
    const s = this.s;
    for (let it = 0; it < 9; it++) {
      const f = this.batFrameAt(plan.D);
      const err = want.clone().sub(f.pos.addScaledVector(f.dir, 0.66).addScaledVector(f.face, 0.048));
      if (err.length() < 0.012) break;
      const w = -err.z, off = err.x * s, up = err.y;
      for (let i = 2; i < plan.keys.length; i++) {
        const k = plan.keys[i];
        k.hip[0] += w * 0.3; k.hip[2] += off * 0.55; k.hip[1] = clamp(k.hip[1] + up * 0.45, 0.46, 0.95);
        k.lean = clamp(k.lean + off * 0.5, 0.05, 0.85);
        // full correction into impact; afterwards the hands only follow the torso
        const through = i < 4;
        k.g[0] += through ? w : w * 0.3;
        k.g[1] = clamp(k.g[1] + (through ? up : up * 0.45), 0.35, 1.75);
        k.g[2] += through ? off : off * 0.55;
        if (it < 2 && plan.shot.fam === "cut") k.bf[1] += off * 0.5;
      }
      // hands already as low (or high) as they go: angle the blade to make up the difference
      const cross = plan.shot.fam === "pull" || plan.shot.fam === "cut";
      if (it >= (cross ? 5 : 1) && Math.abs(up) > 0.05) {
        const k = plan.keys[3];
        const d = V(k.d[0], k.d[1], k.d[2]);
        const before = d.clone();
        d.y += clamp(up, -0.4, 0.4) * 1.4;
        d.normalize();
        k.d = [d.x, d.y, d.z];
        plan.face.addScaledVector(d, -plan.face.dot(d)).normalize();
        const shift = before.sub(d).multiplyScalar(0.66 * 0.5);
        k.g[0] += shift.x; k.g[1] += shift.y; k.g[2] += shift.z;
      }
      plan.grip.forEach((g, i) => i >= 2 && g.v.set(...plan.keys[i].g));
    }
  }

  private planAiBat() {
    const inn = this.inn;
    const player = TEAMS[inn.team].players[inn.striker];
    const r = this.readBall();
    const need = this.ui.target ? ((this.ui.target - inn.runs) * 6) / Math.max(1, this.ui.settings.overs * 6 - inn.balls) : 8;
    const aggr = clamp(0.2 + (need - 7) * 0.06 + (this.ui.settings.overs <= 5 ? 0.18 : 0) + (inn.balls >= (this.ui.settings.overs - 2) * 6 ? 0.2 : 0) - inn.wickets * 0.025, 0.08, 0.75);
    const c = aiShot({ player, height: r.height, line: r.line - this.batterX * 0.3, lengthZ: r.length, need, aggression: aggr, spin: !this.bowlStyle.pace, r: this.aiR, confidence: inn.confidence[inn.striker], field: this.ui.field });
    this.aiPlanned = c;
  }
  private aiPlanned: ReturnType<typeof aiShot> | null = null;

  private poseStriker(p: Pose, swingT: number | null) {
    this.poseStrikerRaw(p, swingT);
    if (this.swing && swingT !== null && swingT < 0.14) {
      // ease the upper body out of the pose held at the trigger; the feet are already stepping from there
      const k = this.feetKeep;
      copyPose(k, p);
      mixPose(p, this.swingStart, p, smooth(swingT / 0.14));
      p.footL.copy(k.footL); p.footR.copy(k.footR);
      p.yawL = k.yawL; p.yawR = k.yawR; p.heelL = k.heelL; p.heelR = k.heelR;
    }
  }
  private poseStrikerRaw(p: Pose, swingT: number | null) {
    const s = this.s;
    const look = this.striker.toLocal(this.released && this.ball.p.y > -1 ? this.ball.p : this.bowler.group.position.clone().setY(1.7));
    if (this.swing && swingT !== null) {
      swingPose(p, this.swing.plan, swingT, look);
    } else {
      const lift = this.ui.phase === "runup" ? smooth(range(this.bt, -0.75, -0.05)) : this.released ? 1 : 0;
      stancePose(p, s, this.time, lift, TEAMS[this.inn.team].players[this.inn.striker].num % 3, look);
    }
    return p;
  }

  private scratchM = Array.from({ length: BONES }, () => new THREE.Matrix4());
  private scratchInfo: Solved = { head: V(), chest: V(), handL: V(), handR: V(), batPos: V(), batDir: V(), batFace: V() };
  private scratchPose = newPose();
  private batFrameAt(swingT: number): BatFrame {
    this.poseStriker(this.scratchPose, swingT);
    solve(this.scratchPose, this.scratchM, this.scratchInfo);
    const yaw = this.striker.group.rotation.y, up = V(0, 1, 0);
    return {
      pos: this.striker.toWorld(this.scratchInfo.batPos),
      dir: this.scratchInfo.batDir.clone().applyAxisAngle(up, yaw),
      face: this.scratchInfo.batFace.clone().applyAxisAngle(up, yaw),
    };
  }

  private onBatContact(hit: BatHit, bat: BatFrame) {
    const sw = this.swing!;
    sw.hit = true;
    const b = this.ball;
    this.dbgShot.impact = b.p.clone();
    const vin = b.v.clone();
    let n = bat.face.clone();
    if (vin.dot(n) > 0) n.negate();
    const eff = ZONE_EFF[hit.zone];
    let zone: Zone = hit.zone;
    if (zone === "inside-edge" || zone === "outside-edge") {
      b.v.copy(edgeRebound(vin, hit, bat, n));
    } else {
      const soft = sw.intent === "defend" || sw.plan.id === "soft";
      rebound(vin, n, sw.P * eff, b.v);
      if (soft) b.v.multiplyScalar(0.36);
      else if (zone === "toe" || zone === "shoulder" || zone === "splice") b.v.multiplyScalar(0.72);
      if (zone === "shoulder" || zone === "splice") b.v.y += 3.5;
      if (zone === "toe") b.v.y -= 1;
    }
    b.p.copy(hit.point).addScaledVector(n, 0.02);
    b.hit = true;
    b.swing = b.turn = b.seam = 0;
    b.dip = 0;
    this.edgeToKeeper = zone === "inside-edge" || zone === "outside-edge";
    const sweet = zone === "sweet" && sw.intent !== "defend";
    const power = clamp(b.v.length() / 42, 0, 1);
    this.sound.bat(zone, power);
    this.hitstop = sweet ? 0.075 : zone === "middle" && power > 0.45 ? 0.045 : 0.02;
    sw.shudder = zone === "sweet" ? 0.25 : 1;
    if (sweet) {
      this.vfx.burst(hit.point, 40);
      this.rig.impulse(b.v, 0.07);
      this.speedLines = 1;
      if (sw.grade === "Perfect") this.callout("PERFECT!", "gold", sw.plan.shot.name);
    } else this.vfx.glint(hit.point);
    this.trail.setColor(sweet ? 0xffb02e : zone === "sweet" || zone === "middle" ? 0xfff2b0 : 0xbfd4ff, sweet ? 1 : 0.2);
    if (this.ui.timing) this.ui.timing = { ...this.ui.timing, zone };
    this.startFielding();
    this.setPhase("inplay");
  }

  private checkPads() {
    if (this.padHit || this.ball.hit || !this.released) return;
    const b = this.ball;
    if (b.p.z < CREASE_Z - 2.2 || b.p.z > 10.0) return;
    const world = (i: number) => this.striker.toWorld(V().setFromMatrixPosition(this.striker.bones[i].matrix));
    const legs: [number, number, number][] = [[B.shL, B.ftL, 0.085], [B.shR, B.ftR, 0.085], [B.thL, B.shL, 0.085], [B.thR, B.shR, 0.085]];
    const body: [number, number, number][] = [[B.pelvis, B.chest, 0.15], [B.chest, B.head, 0.12]];
    const legHit = legs.some(([a, c, r]) => hitCapsule(b.p, world(a), world(c), r));
    const bodyHit = !legHit && body.some(([a, c, r]) => hitCapsule(b.p, world(a), world(c), r));
    if (!legHit && !bodyHit) return;
    const offered = !!this.swing && this.swing.plan.id !== "leave" && this.swing.plan.id !== "duck";
    this.padInfo = `${legHit ? "leg" : "body"}${legHit ? legs.findIndex(([a, c, r]) => hitCapsule(b.p, world(a), world(c), r)) : ""} at ${b.p.toArray().map((q) => q.toFixed(2))}`;
    this.padHit = { point: b.p.clone(), state: cloneBall(b), offered };
    this.sound.pad();
    this.vfx.dust(b.p, 0xf4f1ea, 6, 0.8, 0.02);
    const incoming = cloneBall(b);
    b.hit = true;
    b.v.set(b.v.x * 0.15 - this.s * 1.2, Math.abs(b.v.y) * 0.2 + 1.2, -b.v.z * 0.12);
    b.swing = b.turn = b.seam = b.dip = 0;
    if (legHit) this.judgeLbw(incoming);
    this.startFielding();
    this.setPhase("inplay");
  }

  private judgeLbw(incoming: BallState) {
    const s = this.s;
    const impact = incoming.p.clone();
    const proj = predict(incoming, this.surface, 1, (c) => c.p.z >= PITCH.stumpZ, 1);
    const atStumps = proj[proj.length - 1].p;
    const bounce = this.plan?.samples.find((x) => x.bounces > 0 && x.p.z < impact.z);
    const pitchX = bounce ? bounce.p.x : impact.x;
    const margin = 0.114 + BALL_R;
    const hitting = Math.abs(atStumps.x) < margin && atStumps.y < 0.73 + BALL_R;
    const outsideLeg = bounce ? pitchX * s < -0.115 : false;
    const outsideOff = impact.x * s > 0.13;
    const couldBeOut = hitting && !outsideLeg && !(outsideOff && this.padHit!.offered) && !this.out.noBall;
    const plumb = Math.abs(atStumps.x) < 0.07 && atStumps.y < 0.6 && impact.z > 8.2 && !outsideOff;
    // umpires miss marginal ones: decided by the geometry, never a dice roll
    const marginal = Math.abs(atStumps.x) > 0.09 || atStumps.y > 0.66 || impact.z < 7.8;
    const onField = couldBeOut && (plumb || !marginal);
    const nearMiss = Math.abs(atStumps.x) < 0.28 && atStumps.y < 1.05;
    const path = this.frames.map((f) => V(f.ball[0], f.ball[1], f.ball[2])).filter((p) => p.y > -1);
    this.drsCtx = { kind: "lbw", pitchX, impact, atStumps, onField, edge: false, path: [...path, impact] };
    if (nearMiss && !this.out.noBall && !this.ui.freeHit) {
      this.callout(onField ? "OUT!" : "HOWZAT?", onField ? "red" : "white", onField ? "LBW" : "Not out");
      this.sound.chime(onField ? "bad" : "good");
      if (onField) {
        this.out.wicket = "lbw";
        this.out.dead = true;
        this.signal = "out";
        this.signalT = 0;
      }
      // the side that lost the decision may review
      const userLost = onField === this.ui.userBatting;
      if (userLost && (this.ui.userBatting ? this.inn.reviews.bat : this.inn.reviews.field) > 0) this.ui.canReview = true;
      else if (!userLost && couldBeOut !== onField && (this.ui.userBatting ? this.inn.reviews.field : this.inn.reviews.bat) > 0) this.pendingAiReview = true;
      this.emit();
    }
  }
  private pendingAiReview = false;

  /* ---------------- fielding ---------------- */
  private startFielding() {
    const samples = predict(this.ball, this.surface, 9, (c) => Math.hypot(c.p.x, c.p.z) > PITCH.boundary + 1 || Math.hypot(c.v.x, c.v.z) < 0.3);
    const options: { f: Fielder; t: number; p: THREE.Vector3; air: boolean }[] = [];
    for (const f of this.fielders) {
      const speed = 6.3 + TEAMS[1 - this.inn.team].players[0].field * 0.008;
      for (const sm of samples) {
        if (sm.p.y > 2.5 || Math.hypot(sm.p.x, sm.p.z) > PITCH.boundary - 0.3) continue;
        const reachT = Math.max(0, Math.hypot(sm.p.x - f.pos.x, sm.p.z - f.pos.z) - 1.2) / speed + 0.28;
        if (reachT <= sm.t + 0.02 && sm.t > 0.15) {
          options.push({ f, t: sm.t, p: sm.p.clone(), air: sm.bounces === 0 && sm.p.y > 0.2 });
          break;
        }
      }
    }
    options.sort((a, b) => a.t - b.t);
    const end = samples[samples.length - 1].p;
    const chosen = options.slice(0, 2);
    if (!chosen.length) {
      // nobody can cut it off: the two nearest give chase anyway
      const near = [...this.fielders].sort((a, b) => a.pos.distanceTo(end) - b.pos.distanceTo(end)).slice(0, 2);
      for (const f of near) chosen.push({ f, t: 9, p: end.clone(), air: false });
    }
    chosen.forEach((c, i) => {
      c.f.state = "chase";
      c.f.t = 0;
      c.f.target.copy(c.p).setY(c.p.y);
      c.f.eta = c.t;
      c.f.air = c.air && i === 0;
      if (i > 0) c.f.target.addScaledVector(V(c.p.x, 0, c.p.z).normalize(), 3);
    });
  }

  private setFielderState(f: Fielder, st: Fielder["state"]) {
    copyPose(f.blend, f.ath.pose);
    f.blendT = 0;
    f.state = st;
    f.t = 0;
  }

  /** Manual fielding when the user is bowling: Q switch, arrows move, Shift sprint, Space dive, J/K throw. */
  private manualIdx = -1;
  private throwMeter = 0;
  private marker: THREE.Mesh | null = null;
  private get userFielding() { return !this.ui.userBatting && this.ui.phase === "inplay"; }
  private activeFielder(): Fielder | null {
    if (!this.userFielding) return null;
    if (this.holder && this.holder !== "keeper") return this.holder;
    if (this.manualIdx < 0) {
      const chaser = this.fielders.findIndex((f) => f.state === "chase");
      this.manualIdx = chaser;
    }
    return this.fielders[this.manualIdx] ?? null;
  }
  switchFielder() {
    if (!this.userFielding) return;
    const order = this.fielders.map((f, i) => ({ i, d: Math.hypot(f.pos.x - this.ball.p.x, f.pos.z - this.ball.p.z) })).sort((a, b) => a.d - b.d).map((x) => x.i);
    this.manualIdx = order[(order.indexOf(this.manualIdx) + 1) % 3];
    this.sound.click();
  }
  diveFielder() {
    const f = this.activeFielder();
    if (!f || f.state === "dive" || f.state === "slide" || this.holder) return;
    const b = this.ball;
    f.dir = f.ath.toLocal(b.p).x >= 0 ? 1 : -1;
    const d = Math.hypot(b.p.x - f.pos.x, b.p.z - f.pos.z);
    if (d < 3.2 && b.bounces === 0 && b.hit && b.p.y < 2.2) { f.state = "chase"; this.attemptCatch(f, 3, true); }
    else if (b.p.y > 0.8) { this.setFielderState(f, "dive"); this.sound.slide(); }
    else { this.setFielderState(f, "slide"); this.sound.slide(); this.vfx.dust(f.pos.clone().setY(0.1), 0xa8c46a, 10, 2, 0.06); }
  }
  /** end: 1 = keeper's stumps, -1 = bowler's. A release in the green window is a direct hit. */
  manualThrow(end: 1 | -1) {
    const f = this.activeFielder();
    if (!f || this.holder !== f || f.state !== "hold") return;
    this.directHit = Math.abs(this.throwMeter - 0.5) < 0.14;
    f.yaw = Math.atan2(-f.pos.x, end * PITCH.stumpZ - f.pos.z);
    this.setFielderState(f, "throw");
    f.dir = end;
  }
  private directHit: boolean | null = null;
  private driveManual(f: Fielder, dt: number): boolean {
    const k = this.keys;
    let x = (k.has("ArrowRight") ? 1 : 0) - (k.has("ArrowLeft") ? 1 : 0), y = (k.has("ArrowUp") ? 1 : 0) - (k.has("ArrowDown") ? 1 : 0);
    const pad = navigator.getGamepads?.()[0];
    if (pad && Math.hypot(pad.axes[0], pad.axes[1]) > 0.3) { x = pad.axes[0]; y = -pad.axes[1]; }
    if (!x && !y) return false;
    const fwd = V();
    this.rig.camera.getWorldDirection(fwd).setY(0).normalize();
    const move = V().crossVectors(fwd, V(0, 1, 0)).multiplyScalar(x).addScaledVector(fwd, y).normalize();
    const speed = k.has("ShiftLeft") || k.has("ShiftRight") || pad?.buttons[5]?.pressed ? 7.4 : 5.6;
    f.pos.addScaledVector(move, speed * dt);
    f.dist += (speed * dt) / A.cycleLength(speed);
    f.yaw = Math.atan2(move.x, move.z);
    A.runPose(f.ath.pose, f.dist, speed);
    return true;
  }

  private updateFielder(f: Fielder, dt: number) {
    const p = f.ath.pose;
    f.t += dt;
    const b = this.ball;
    const inplay = this.ui.phase === "inplay";
    const toBall = V(b.p.x - f.pos.x, 0, b.p.z - f.pos.z);
    const dist = toBall.length();
    if (f.state === "ready") {
      const run = this.ui.phase === "runup" ? smooth(range(this.bt, -1.6, -0.1)) : this.released ? 1 : 0;
      const d = V(-f.home.x, 0, CREASE_Z - f.home.z).normalize();
      const walkIn = Math.hypot(f.home.x, f.home.z - CREASE_Z) > 14 ? 1.6 : 0.25;
      f.pos.set(f.home.x, 0, f.home.z).addScaledVector(d, run * walkIn);
      f.yaw = Math.atan2(d.x, d.z);
      if (this.ui.phase === "runup" && run > 0.02 && run < 0.9 && walkIn > 1) {
        f.dist += (dt * 1.6) / A.cycleLength(1.8);
        A.runPose(p, f.dist, 1.8);
      } else if (this.ui.phase === "runup" || this.released) {
        A.readyPose(p, 0.75, this.released ? range(this.pt, 0, 0.22) : 0);
      } else A.idlePose(p, this.time, f.home.x);
    } else if (f.state === "chase") {
      const goal = f.target;
      const dx = goal.x - f.pos.x, dz = goal.z - f.pos.z;
      let d = Math.hypot(dx, dz);
      const loose = b.hit && inplay && (b.bounces > 0 || f.t > f.eta + 0.3);
      if (loose) {
        // track the live ball once the first intercept has passed
        const lead = clamp(dist / 9, 0, 1);
        goal.set(b.p.x + b.v.x * lead, b.p.y, b.p.z + b.v.z * lead);
        const r = Math.hypot(goal.x, goal.z);
        if (r > PITCH.boundary - 0.5) goal.multiplyScalar((PITCH.boundary - 0.5) / r);
        d = Math.hypot(goal.x - f.pos.x, goal.z - f.pos.z);
      }
      const driven = f === this.activeFielder() && this.driveManual(f, dt);
      const react = f.t > 0.22;
      const speed = react ? Math.min(6.9, (f.t - 0.22) * 14) : 0;
      if (driven) {
        // the player is steering this fielder
      } else if (d > 0.35 && react) {
        const step = Math.min(d, speed * dt);
        const nx = (goal.x - f.pos.x) / d, nz = (goal.z - f.pos.z) / d;
        f.pos.x += nx * step;
        f.pos.z += nz * step;
        f.dist += step / A.cycleLength(speed);
        f.yaw = Math.atan2(nx, nz);
        A.runPose(p, f.dist, speed);
      } else if (!react) A.readyPose(p, 0.6, 0);
      else {
        f.yaw = Math.atan2(toBall.x, toBall.z);
        A.readyPose(p, 0.5, 0);
      }
      if (inplay && !this.holder && !this.throwTo && Math.hypot(b.p.x, b.p.z) < PITCH.boundary) {
        const catchable = b.bounces === 0 && b.hit && !this.padHit;
        if (dist < 1.0 && b.p.y < 2.5) {
          if (catchable && b.p.y > 0.12) this.attemptCatch(f, d, false);
          else {
            this.setFielderState(f, "pickup");
            this.holder = f;
            this.sound.glove();
          }
        } else if (catchable && dist < 3.0 && b.p.y < 2.2 && b.v.y < 1 && toBall.x * b.v.x + toBall.z * b.v.z < 0) {
          const local = f.ath.toLocal(b.p);
          f.dir = local.x >= 0 ? 1 : -1;
          if (b.p.y < 1.9) this.attemptCatch(f, 3, true);
        } else if (b.bounces > 0 && dist < 2.2 && Math.hypot(b.v.x, b.v.z) > 9 && b.p.y < 1) {
          f.dir = f.ath.toLocal(b.p).x >= 0 ? 1 : -1;
          this.setFielderState(f, "slide");
          this.sound.slide();
          this.vfx.dust(f.pos.clone().setY(0.1), 0xa8c46a, 14, 2.2, 0.09);
          this.vfx.divots(f.pos.clone().setY(0.1), 0x3f8a36, 14);
        }
      }
    } else if (f.state === "catch") {
      A.catchPose(p, f.ath.toLocal(this.ball.p), range(f.t, 0, 0.18));
      if (f.t > 0.7) { this.setFielderState(f, "emote"); f.emote = "cheer"; }
    } else if (f.state === "dive") {
      A.divePose(p, f.t / 0.75, f.dir, f.air ? 0.4 : 0);
      if (f.t > 1.7 && this.holder === f) { this.setFielderState(f, "emote"); f.emote = "cheer"; }
      if (f.t > 1.8 && this.holder !== f) this.setFielderState(f, "chase");
    } else if (f.state === "slide") {
      A.slidePose(p, f.t);
      if (f.t < 0.7) f.pos.addScaledVector(V(Math.sin(f.yaw), 0, Math.cos(f.yaw)), dt * 4 * (1 - f.t));
      if (inplay && !this.holder && f.t < 0.9 && dist < 1.6 && b.p.y < 1) { this.holder = f; this.sound.glove(); }
      if (f.t > 1.35) this.setFielderState(f, this.holder === f ? "pickup" : "chase");
    } else if (f.state === "pickup") {
      A.pickupPose(p, Math.sin(Math.PI * range(f.t, 0, 0.55)));
      if (f.t > 0.4 && this.userFielding && this.holder === f) this.setFielderState(f, "hold");
      else if (f.t > 0.4) {
        const end = this.pickThrowEnd(f);
        f.yaw = Math.atan2(-f.pos.x, end * PITCH.stumpZ - f.pos.z);
        this.setFielderState(f, "throw");
        f.dir = end;
      }
    } else if (f.state === "throw") {
      A.throwPose(p, f.t / 0.75);
      if (f.t > 0.41 && this.holder === f && !this.throwTo) this.startThrow(f, f.dir);
      if (f.t > 1.0) this.setFielderState(f, "hold");
    } else if (f.state === "hold" && this.holder === f && this.userFielding) {
      A.idlePose(p, this.time, 1);
      p.handR.set(-0.2, 1.25, 0.25);
      this.throwMeter = 0.5 - 0.5 * Math.cos(f.t * 5.2);
      this.ui.throwMeter = this.throwMeter;
      this.emit();
      if (f.t > 1.6) { const end = this.pickThrowEnd(f) as 1 | -1; this.directHit = null; this.setFielderState(f, "throw"); f.dir = end; f.yaw = Math.atan2(-f.pos.x, end * PITCH.stumpZ - f.pos.z); }
    } else if (f.state === "emote") {
      A.emotePose(p, f.emote, f.t, 1);
    } else A.idlePose(p, this.time, 1);
    if (f.blendT < 1) {
      f.blendT = Math.min(1, f.blendT + dt / 0.16);
      mixPose(p, f.blend, p, smooth(f.blendT));
    }
    f.ath.group.position.copy(f.pos);
    f.ath.group.rotation.y = f.yaw;
    p.look.copy(f.ath.toLocal(b.p.y > -1 ? b.p : V(0, 1, CREASE_Z)));
    if (this.holder === f && f.state !== "throw") {
      f.ath.apply();
      this.ball.p.copy(f.ath.toWorld(f.ath.info.handR));
    } else if (this.holder === f && !this.throwTo && f.state === "throw") {
      f.ath.apply();
      this.ball.p.copy(f.ath.toWorld(f.ath.info.handR));
    }
  }

  private attemptCatch(f: Fielder, difficulty: number, dive: boolean) {
    if (f.state !== "chase" || this.holder) return;
    const skill = TEAMS[1 - this.inn.team].players[0].field;
    const speed = this.ball.v.length();
    const chance = clamp(0.97 - (dive ? 0.4 : 0) - Math.max(0, speed - 18) * 0.015 - (difficulty > 2 ? 0.05 : 0) + (skill - 80) * 0.004, 0.2, 0.97);
    const caught = this.aiR() < chance;
    this.setFielderState(f, dive ? "dive" : "catch");
    f.air = this.ball.p.y > 0.8;
    if (dive) this.vfx.divots(f.pos.clone().setY(0.1), 0x3f8a36, 10);
    this.sound.glove();
    if (caught) {
      this.holder = f;
      this.ball.v.set(0, 0, 0);
      if (!this.out.noBall && !this.ui.freeHit) {
        this.out.wicket = "caught";
        this.out.fielder = this.fielderName(f);
        this.signal = "out";
        this.signalT = 0;
      } else this.callout("CAUGHT", "teal", "But it's a free hit / no ball");
      this.out.dead = true;
      this.run.active = false;
      this.callout("OUT!", "red", `Caught ${this.out.fielder ?? ""}`);
      this.sound.chime("bad");
    } else {
      this.ball.v.multiplyScalar(0.2);
      this.ball.v.y = 2;
      this.ball.bounces = 1;
      this.callout("DROPPED!", "teal", "Put down");
      this.striker && this.emotes.set(this.bowler, { e: "facepalm", t: 0 });
    }
  }
  private fielderName(f: Fielder) {
    const ft = 1 - this.inn.team;
    const key = [...this.cache.entries()].find(([, a]) => a === f.ath)?.[0] ?? `${ft}:0`;
    return TEAMS[ft].players[+key.split(":")[1]].name;
  }

  private pickThrowEnd(f: Fielder) {
    if (!this.run.active) return 1;
    // throw at whichever end the batters will reach later
    const remain = (1 - this.run.progress) * 17.7;
    const d1 = Math.hypot(f.pos.x, PITCH.stumpZ - f.pos.z), d2 = Math.hypot(f.pos.x, -PITCH.stumpZ - f.pos.z);
    return remain > 3 && d1 < d2 + 8 ? 1 : d2 < d1 ? -1 : 1;
  }
  private startThrow(f: Fielder, end: number) {
    f.ath.apply();
    const from = f.ath.toWorld(f.ath.info.handR);
    const d = Math.hypot(from.x, from.z - end * PITCH.stumpZ);
    this.throwTo = { end, t: 0, dur: Math.max(0.18, d / 27), from, err: this.directHit === null ? this.aiR() < 0.035 && d > 18 : !this.directHit && this.throwMeter < 0.08 && d > 18 };
    this.ui.throwMeter = -1;
    this.holder = null;
    this.ball.hit = true;
    this.ball.bounces = Math.max(1, this.ball.bounces);
  }

  private updateThrow(dt: number) {
    const th = this.throwTo;
    if (!th) return;
    th.t += dt;
    const k = Math.min(1, th.t / th.dur);
    const to = V(th.err ? 1.9 : 0, 0.6, th.end * PITCH.stumpZ);
    this.ball.p.lerpVectors(th.from, to, k);
    this.ball.p.y += Math.sin(Math.PI * k) * Math.min(3, th.dur * th.dur * 2.4);
    if (k < 1) return;
    this.throwTo = null;
    if (th.err) {
      // overthrow: ball runs on
      this.ball.v.subVectors(to, th.from).setY(0).normalize().multiplyScalar(12);
      this.callout("OVERTHROW!", "teal");
      const near = [...this.fielders].sort((a, b) => a.pos.distanceTo(to) - b.pos.distanceTo(to));
      const f = near.find((x) => x.state !== "hold" && x.state !== "throw") ?? near[0];
      this.setFielderState(f, "chase");
      f.target.copy(to);
      f.eta = 0;
      return;
    }
    this.sound.glove();
    this.holder = "keeper";
    // direct hit / run out
    const end = th.end;
    const runningTo = this.run.active;
    // an off-target manual throw costs the stumping of the crease: the batter gets an extra stride
    const short = runningTo && this.run.progress < (this.run.dive ? 0.9 : 0.965) - (this.directHit === false ? 0.14 : 0);
    if (short && !this.ui.freeHit && !this.out.wicket) {
      const direct = this.directHit ?? this.aiR() < 0.35;
      const wk = this.wickets[end > 0 ? 0 : 1];
      wk.hit(0, V(this.ball.p.x - th.from.x, 0, this.ball.p.z - th.from.z).normalize().multiplyScalar(18));
      this.sound.stumps();
      this.vfx.burst(V(0, 0.5, end * PITCH.stumpZ), 30);
      this.rig.impulse(V(1, 0.3, 0), 0.12);
      this.out.wicket = "run out";
      this.out.outEnd = this.run.ends[0] === end ? (this.run.dir > 0 ? 1 : 0) : this.run.dir > 0 ? 0 : 1;
      this.out.dead = true;
      this.run.active = false;
      this.signal = "out";
      this.signalT = 0;
      this.callout(direct ? "DIRECT HIT!" : "RUN OUT!", "red", "Short of the crease");
    } else if (!runningTo) this.out.dead = true;
  }

  /* ---------------- running ---------------- */
  callRun() {
    if (this.ui.phase !== "inplay" || this.out.wicket || this.out.boundary) return;
    if (this.run.active) this.run.queued = true;
    else if (!this.out.dead) {
      this.run.active = true;
      this.run.progress = 0;
      this.run.dive = false;
      this.run.back = false;
    }
    this.emit();
  }
  cancelRun() {
    if (this.run.active && this.run.progress < 0.5 && !this.run.back) {
      this.run.back = true;
      this.sound.click();
    }
    this.run.queued = false;
  }
  diveRun() {
    if (this.run.active && this.run.progress > 0.7 && !this.run.dive) {
      this.run.dive = true;
      this.sound.slide();
    }
  }
  private updateRunning(dt: number) {
    const r = this.run;
    if (!r.active) return;
    const prog = dt / 2.55;
    if (r.back) {
      r.progress -= prog;
      if (r.progress <= 0) { r.active = false; r.progress = 0; r.back = false; }
    } else {
      r.progress += prog * (r.dive ? 1.25 : 1);
      if (r.progress >= 1) {
        r.count++;
        r.progress = 0;
        r.ends.reverse();
        r.dir *= -1;
        this.sound.step(0.3);
        if (r.queued) r.queued = false;
        else r.active = false;
        r.dive = false;
      }
    }
    this.ui.running = { runs: r.count, running: r.active };
    this.emit();
  }
  /** Positions for both batters given run state. */
  private runFrom = [newPose(), newPose()];
  private runFromYaw = [0, 0];
  private runBlend = 1;
  private poseRunners(dt: number) {
    const r = this.run;
    const list = [this.striker, this.nonStriker];
    if (!r.active && r.count === 0) { this.runBlend = 1; this.runStarted = false; return false; }
    if (!this.runStarted) {
      this.runStarted = true;
      this.runBlend = 0;
      list.forEach((a, i) => { copyPose(this.runFrom[i], a.pose); this.runFromYaw[i] = a.group.rotation.y; });
    }
    this.runBlend = Math.min(1, this.runBlend + dt / 0.3);
    list.forEach((a, i) => {
      const end = r.ends[i]; // +1 striker end, -1 bowler end
      const fromZ = end * (POP + 0.35), toZ = -end * (POP + 0.35);
      const x = i === 0 ? -0.9 : 0.9;
      const z = r.active ? lerp(fromZ, toZ, r.progress) : fromZ;
      const prev = a.group.position.z;
      a.group.position.x = lerp(a.group.position.x, x, 1 - Math.exp(-dt * 6));
      a.group.position.z = z;
      const moving = r.active;
      const heading = (-end * (r.back ? -1 : 1)) > 0 ? 0 : Math.PI;
      if (moving) {
        a.group.rotation.y = heading;
        const sp = 7;
        A.runPose(a.pose, Math.abs(z) / A.cycleLength(sp), sp);
        if (r.dive && r.progress > 0.78) {
          a.pose.lean = 1.25;
          a.pose.hip.y = 0.45;
          a.pose.footL.z = -0.5; a.pose.footR.z = -0.75;
        }
        this.batInHand(a.pose, r.dive);
        if (Math.floor(prev / 1.3) !== Math.floor(z / 1.3) && i === 0) this.sound.step(0.16);
      } else {
        a.group.rotation.y = end > 0 ? Math.PI : 0;
        A.idlePose(a.pose, this.time, i);
        this.batInHand(a.pose, false);
      }
      if (this.runBlend < 1) {
        const k = smooth(this.runBlend);
        mixPose(a.pose, this.runFrom[i], a.pose, k);
        a.group.rotation.y = angleLerp(this.runFromYaw[i], a.group.rotation.y, k);
      }
    });
    return true;
  }
  private runStarted = false;
  private batInHand(p: Pose, reach: boolean) {
    p.onBat = 0;
    p.carry = 1;
    p.onBat = 0;
    p.bat.copy(p.handR);
    p.batDir.set(0.05, reach ? -0.35 : -0.6, reach ? 1 : 0.7).normalize();
    p.bat.addScaledVector(p.batDir, -0.1);
    p.batFace.set(1, 0, 0);
    p.gripR.copy(p.batDir);
  }

  /* ---------------- simulation step ---------------- */
  private stepFlight(dt: number) {
    const b = this.ball;
    this.plan!.t += dt;
    this.prevBall.copy(b.p);
    const sw = this.swing;
    let bat0: BatFrame | null = null;
    if (sw && !sw.hit) {
      bat0 = sw.prev ?? this.batFrameAt(sw.t);
      sw.t += dt * (sw.t < sw.plan.D ? sw.rate : 1);
    }
    const speed = stepBall(b, dt, this.surface);
    if (speed > 0) this.onBounce(speed);
    if (sw && !sw.hit && bat0) {
      const bat1 = this.batFrameAt(sw.t);
      sw.prev = bat1;
      const near = Math.abs(b.p.z - CREASE_Z) < 3.2;
      const live = sw.t > sw.plan.D * 0.55 && sw.t < sw.plan.D + 0.09 && sw.plan.id !== "duck";
      if (near && live && !this.padHit) {
        const hit = sweepBat(this.prevBall, b.p, bat0, bat1, this.s);
        if (hit) { this.onBatContact(hit, bat1); return; }
      }
    }
    this.checkPads();
    if (this.ui.phase !== "flight") return;
    // hit wicket: blade or back foot disturbing the stumps while playing the ball
    if (sw && !this.wickets[0].broken && !this.out.noBall && !this.ui.freeHit) {
      const f = sw.prev;
      const toe = f ? f.pos.clone().addScaledVector(f.dir, 0.84) : null;
      const feet = [this.striker.pose.footL, this.striker.pose.footR].map((p) => this.striker.toWorld(p));
      const clash = (p: THREE.Vector3) => Math.abs(p.x) < 0.12 && Math.abs(p.z - PITCH.stumpZ) < 0.06 && p.y < 0.72;
      if ((toe && clash(toe)) || feet.some(clash)) {
        this.wickets[0].hit(0, V(0, 0, 6));
        this.sound.stumps();
        this.out.wicket = "hit wicket";
        this.out.dead = true;
        this.signal = "out";
        this.signalT = 0;
        this.callout("OUT!", "red", "Hit wicket");
        this.setPhase("inplay");
        return;
      }
    }
    // stumps
    if (this.prevBall.z < PITCH.stumpZ && b.p.z >= PITCH.stumpZ) {
      if (Math.abs(b.p.x) < 0.114 + BALL_R && b.p.y < 0.72 + BALL_R) this.onBowled(b.p.x);
    }
    // wide / height calls at the popping crease
    if (this.prevBall.z < POP && b.p.z >= POP) this.judgeCrossing();
    // keeper take
    if (!this.holder && b.p.z >= this.keep.z - 0.55 && this.ui.phase === "flight") {
      if (Math.abs(b.p.x - this.keep.x) < 1.5 && b.p.y < 2.35) this.keeperTake();
      else {
        this.startFielding();
        this.setPhase("inplay");
      }
    }
    if (b.p.z > PITCH.boundary || Math.abs(b.v.z) < 0.5) { this.startFielding(); this.setPhase("inplay"); }
  }

  private onBounce(speed: number) {
    const b = this.ball;
    const onPitch = Math.abs(b.p.x) < 1.53 && Math.abs(b.p.z) < 11.5;
    const hard = PITCH_INFO[this.surface.type].rest;
    this.sound.bounce(onPitch ? hard : 0.15, speed);
    if (speed > 2.2) {
      this.vfx.dust(b.p.clone().setY(0.03), onPitch ? (this.surface.type === "green" ? 0xc9bd84 : 0xe7c795) : 0x8fc25e, Math.min(16, 4 + speed), 1.2, 0.035);
      this.vfx.divots(b.p.clone().setY(0.03), onPitch ? 0x9a6a3e : 0x3f8a36, Math.min(10, speed));
    }
    if (b.bounces === 1) this.reticle.visible = false;
    if (onPitch && !b.hit && b.bounces === 1) this.pitch.addScuff(b.p.x, b.p.z, speed / 8);
  }

  private judgeCrossing() {
    const b = this.ball, s = this.s;
    if (this.padHit) return;
    const lx = (b.p.x - (this.batterX + s * 0.2)) * s;
    let wide = lx > PITCH.wideX + 0.03 || lx < -0.6 || b.p.y > 2.05;
    if (!b.bounces && b.p.y > 1.05 && !this.out.noBall) {
      this.out.noBall = true;
      this.signal = "noball";
      this.signalT = 0;
      this.callout("NO BALL", "red", "Full toss above the waist");
    } else if (b.bounces && b.p.y > 1.45) {
      this.bouncersThisOver++;
      if (this.bouncersThisOver > bouncerLimit(this.ui.settings.overs) && !this.out.noBall) {
        this.out.noBall = true;
        this.signal = "noball";
        this.signalT = 0;
        this.callout("NO BALL", "red", "Bouncer limit exceeded");
      }
    }
    if (this.swing && this.swing.plan.id !== "leave" && this.swing.plan.id !== "duck" && Math.abs(lx) < 1.4 && b.p.y < 2.05) wide = false;
    if (wide && !this.out.noBall) {
      this.out.wide = true;
      this.signal = "wide";
      this.signalT = 0;
      this.callout("WIDE", "white");
    }
  }

  private onBowled(x: number) {
    const b = this.ball;
    this.wickets[0].hit(x, b.v.clone());
    this.sound.stumps();
    this.vfx.burst(V(x, 0.55, PITCH.stumpZ), 36);
    this.vfx.dust(V(x, 0.05, PITCH.stumpZ), 0xe7c795, 12, 1.6, 0.035);
    this.hitstop = 0.06;
    this.rig.impulse(V(0.3, 0.6, 1), 0.2);
    this.speedLines = 0.8;
    b.v.multiplyScalar(0.3);
    b.v.y = 2;
    b.hit = true;
    if (!this.out.noBall && !this.ui.freeHit) {
      this.out.wicket = "bowled";
      this.signal = "out";
      this.signalT = 0;
      this.callout("OUT!", "red", "Bowled him!");
      this.sound.chime("bad");
    } else this.callout("NOT OUT", "teal", "Free hit protection");
    this.out.dead = true;
    this.setPhase("inplay");
  }

  private keeperTake() {
    const b = this.ball;
    this.holder = "keeper";
    this.sound.glove();
    this.vfx.glint(b.p);
    b.v.set(0, 0, 0);
    this.setPhase("inplay");
    // stumping: batter left the crease and missed
    const sw = this.swing;
    if (sw && !sw.hit && this.keep.z < 12 && !this.out.noBall && !this.ui.freeHit) {
      const back = Math.max(this.striker.toWorld(this.striker.pose.footL).z, this.striker.toWorld(this.striker.pose.footR).z);
      if (back < POP && !this.out.wide) {
        this.wickets[0].hit(0, V(this.s * 4, 0, 6));
        this.sound.stumps();
        this.out.wicket = "stumped";
        this.signal = "out";
        this.signalT = 0;
        this.callout("STUMPED!", "red");
      }
    }
    this.out.dead = true;
  }

  private stepInplay(dt: number) {
    const b = this.ball;
    if (this.holder || this.throwTo) return;
    this.prevBall.copy(b.p);
    const before = b.bounces;
    const speed = stepBall(b, dt, this.surface);
    // thin edges carry to the keeper
    if (b.hit && !this.padHit && b.bounces === 0 && this.swing?.hit && !this.out.dead && this.prevBall.z < this.keep.z - 0.4 && b.p.z >= this.keep.z - 0.4 && Math.abs(b.p.x - this.keep.x) < (this.keep.z < 12 ? 0.9 : 2.3) && b.p.y > 0.1 && b.p.y < 2.5) {
      this.caughtBehind();
      return;
    }
    if (speed > 1.5 && before < 3) this.onBounce(speed);
    // played on / dragged onto the stumps
    if (!this.wickets[0].broken && this.prevBall.z < PITCH.stumpZ && b.p.z >= PITCH.stumpZ && Math.abs(b.p.x) < 0.114 + BALL_R && b.p.y < 0.75) { this.onBowled(b.p.x); return; }
    const d = Math.hypot(b.p.x, b.p.z);
    if (d >= PITCH.boundary && !this.out.boundary && !this.out.dead) {
      const six = b.bounces === 0 && b.hit && !this.padHit;
      this.out.boundary = six ? 6 : 4;
      this.run.active = false;
      this.out.dead = true;
      if (b.hit && !this.padHit) {
        this.signal = six ? "six" : "four";
        this.signalT = 0;
        this.callout(six ? "SIX!" : "FOUR!", "gold", this.swing?.plan.shot.name);
        this.sound.chime("good");
        const ripple = this.turf.uniforms.uRipple.value as THREE.Vector4;
        ripple.set(0, 0, G.uTime.value, six ? 0.9 : 0.6);
        if (six) {
          this.rig.fovKick = 0.08;
          this.vfx.fireworks(V(b.p.x, 0, b.p.z).multiplyScalar(0.9));
          this.sound.firework();
        }
        this.emotes.set(this.bowler, { e: "headshake", t: 0 });
      } else this.callout(this.padHit ? "LEG BYES" : "BYES", "white", "Four extras");
    }
    if (d > 68) b.v.multiplyScalar(Math.exp(-dt * 6));
  }

  private caughtBehind() {
    const impact = this.ball.p.clone();
    this.holder = "keeper";
    this.ball.v.set(0, 0, 0);
    this.sound.glove();
    this.vfx.glint(impact);
    this.out.dead = true;
    this.run.active = false;
    if (this.out.noBall || this.ui.freeHit) { this.callout("CAUGHT", "teal", "Free hit protection"); return; }
    this.out.wicket = "caught";
    const wk = TEAMS[1 - this.inn.team].players.find((p) => p.role === "wk")!;
    this.out.fielder = `†${wk.name}`;
    this.signal = "out";
    this.signalT = 0;
    this.callout("OUT!", "red", "Caught behind");
    this.sound.chime("bad");
    if (this.edgeToKeeper && this.ui.userBatting && this.inn.reviews.bat > 0) {
      const path = this.frames.map((f) => V(f.ball[0], f.ball[1], f.ball[2])).filter((p) => p.y > -1);
      const at = this.sampleAtZ(CREASE_Z)?.p ?? impact;
      this.drsCtx = { kind: "edge", pitchX: 0, impact: at, atStumps: V(at.x, 2, PITCH.stumpZ), onField: true, edge: true, path };
      this.ui.canReview = true;
    }
  }

  /* ---------------- resolve ---------------- */
  private finishBall() {
    const inn = this.inn;
    const o = this.out;
    if (o.done) return;
    o.done = true;
    const sw = this.swing;
    const contacted = !!sw?.hit;
    let batRuns = 0, byes = 0, legByes = 0;
    const running = this.run.count;
    if (o.boundary) {
      if (contacted) batRuns = o.boundary;
      else if (this.padHit) legByes = o.boundary;
      else byes = o.boundary;
    } else if (o.wicket !== "caught") {
      if (contacted) batRuns = running;
      else if (this.padHit) legByes = running;
      else byes = running;
    }
    const s = inn.bat[inn.striker], bw = inn.bowl[inn.bowler];
    const legal = !o.wide && !o.noBall;
    const extras = (o.wide ? 1 : 0) + (o.noBall ? 1 : 0);
    const total = batRuns + byes + legByes + extras;
    inn.runs += total;
    s.runs += batRuns;
    if (!o.wide) s.balls++;
    if (o.boundary === 4 && contacted) s.fours++;
    if (o.boundary === 6 && contacted) s.sixes++;
    if (o.wide) inn.extras.wd += 1 + byes;
    else inn.extras.b += byes;
    if (o.noBall) inn.extras.nb++;
    inn.extras.lb += legByes;
    const charged = batRuns + extras + (o.wide ? byes : 0);
    bw.runs += charged;
    bw.overRuns += charged;
    if (legal) { bw.balls++; inn.balls++; }
    bw.stamina = Math.max(30, bw.stamina - (this.bowlStyle.pace ? 2.4 + this.delivery.effort * 2.2 : 1.4));
    const wicket = o.wicket;
    let conf = inn.confidence[inn.striker];
    conf += contacted ? (sw!.grade === "Perfect" ? 9 : sw!.grade === "Good" ? 5 : -2) : sw && sw.plan.id !== "leave" && sw.plan.id !== "duck" ? -7 : 1.5;
    conf += batRuns >= 4 ? 7 : batRuns > 0 ? 2 : 0;
    inn.confidence[inn.striker] = clamp(conf, 5, 100);

    if (contacted) {
      const p = this.ball.p;
      inn.wagon.push({ x: p.x, z: p.z, runs: batRuns, batter: inn.striker });
    }
    const bounce = this.plan?.samples.find((x) => x.bounces > 0);
    if (bounce) inn.marks.push({ x: bounce.p.x, z: bounce.p.z, runs: batRuns, wicket: !!wicket });

    // milestones
    const name = TEAMS[inn.team].players[inn.striker].name;
    for (const m of [50, 100]) {
      const key = `${inn.striker}:${m}`;
      if (s.runs >= m && !this.milestone.has(key)) {
        this.milestone.add(key);
        this.raise = true;
        this.callout(m === 50 ? "FIFTY!" : "HUNDRED!", "gold", name);
        this.vfx.confetti(this.striker.group.position);
      }
    }

    let outIndex = inn.striker;
    let strikerEndIsNon = running % 2 === 1; // strike rotates on odd runs
    if (wicket) {
      if (wicket === "run out") outIndex = o.outEnd === 1 ? inn.nonStriker : inn.striker;
      const bowlerName = TEAMS[1 - inn.team].players[inn.bowler].name;
      const text = wicket === "bowled" ? `b ${bowlerName}` : wicket === "caught" ? (o.fielder === bowlerName ? `c&b ${bowlerName}` : `c ${o.fielder} b ${bowlerName}`) : wicket === "lbw" ? `lbw b ${bowlerName}` : wicket === "stumped" ? `st b ${bowlerName}` : wicket === "run out" ? "run out" : `hit wicket b ${bowlerName}`;
      inn.bat[outIndex].out = text;
      inn.wickets++;
      if (wicket !== "run out") bw.wickets++;
      inn.fow.push({ wicket: inn.wickets, runs: inn.runs, balls: inn.balls, name: TEAMS[inn.team].players[outIndex].name });
      if (inn.wickets < 10) {
        const nxt = inn.nextIn++;
        inn.bat[nxt].batted = true;
        if (outIndex === inn.striker) inn.striker = nxt;
        else inn.nonStriker = nxt;
      }
    }
    if (strikerEndIsNon) [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];

    const label = wicket ? "W" : o.wide ? `${1 + byes}wd` : o.noBall ? `${total}nb` : byes ? `${byes}b` : legByes ? `${legByes}lb` : batRuns === 0 ? "•" : `${batRuns}`;
    inn.log.push({ over: Math.floor((inn.balls - (legal ? 1 : 0)) / 6), label, runs: total, wicket: !!wicket, legal });
    const overIdx = Math.floor((inn.balls - (legal ? 1 : 0)) / 6);
    inn.overRuns[overIdx] = (inn.overRuns[overIdx] ?? 0) + total;
    this.ui.freeHit = o.noBall ? true : this.ui.freeHit && !legal;

    // over complete
    const maxBalls = this.ui.settings.overs * 6;
    const chased = this.ui.target !== null && inn.runs >= this.ui.target;
    const done = inn.wickets >= 10 || inn.balls >= maxBalls || chased;
    if (legal && inn.balls % 6 === 0) {
      if (bw.overRuns === 0) bw.maidens++;
      bw.overRuns = 0;
      this.bouncersThisOver = 0;
      [inn.striker, inn.nonStriker] = [inn.nonStriker, inn.striker];
      inn.lastBowler = inn.bowler;
      if (!done) inn.bowler = pickBowler(inn, this.ui.settings.overs, this.ui.settings.pitch);
      inn.bowl.forEach((x, i) => i !== inn.lastBowler && (x.stamina = Math.min(100, x.stamina + 5)));
    }
    this.updateBoard();
    if (done) this.endInnings();
    else this.nextBall();
  }

  private endInnings() {
    const inn = this.inn;
    if (this.ui.current === 0) {
      this.ui.target = inn.runs + 1;
      this.ui.innings = [inn, newInnings(1 - inn.team)];
      this.ui.current = 1;
      this.ui.freeHit = false;
      this.bouncersThisOver = 0;
      this.setPhase("break");
      return;
    }
    const first = this.ui.innings[0], second = inn;
    let text: string, winner: number;
    if (second.runs >= this.ui.target!) {
      winner = second.team;
      text = `${TEAMS[winner].name} win by ${10 - second.wickets} wickets`;
    } else if (second.runs === first.runs) {
      winner = -1;
      text = "Match tied!";
    } else {
      winner = first.team;
      text = `${TEAMS[winner].name} win by ${first.runs - second.runs} runs`;
    }
    // player of the match: runs + strike-rate bonus + wickets
    const score = new Map<string, number>(), line = new Map<string, string[]>();
    this.ui.innings.forEach((it) => {
      it.bat.forEach((b, i) => {
        if (!b.balls) return;
        const n = TEAMS[it.team].players[i].name;
        score.set(n, (score.get(n) ?? 0) + b.runs + Math.max(0, b.runs - b.balls) * 0.4 + (it.team === winner ? 6 : 0));
        line.set(n, [...(line.get(n) ?? []), `${b.runs} (${b.balls})`]);
      });
      it.bowl.forEach((b, i) => {
        if (!b.balls) return;
        const n = TEAMS[1 - it.team].players[i].name;
        score.set(n, (score.get(n) ?? 0) + b.wickets * 22 + Math.max(0, b.balls * 1.3 - b.runs) + (1 - it.team === winner ? 6 : 0));
        line.set(n, [...(line.get(n) ?? []), `${b.wickets}/${b.runs}`]);
      });
    });
    const potm = [...score.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";
    this.ui.result = { text, potm, potmLine: (line.get(potm) ?? []).join(" & ") };
    if (winner === this.ui.userTeam) this.vfx.confetti(V(0, 0, 0));
    this.setPhase("result");
  }

  private updateBoard(callout = "") {
    const inn = this.inn;
    if (!inn) return;
    const bt = TEAMS[inn.team];
    this.stadium.setBoard({
      runs: `${inn.runs}/${inn.wickets}`, overs: overStr(inn.balls),
      line1: `${bt.players[inn.striker].name} ${inn.bat[inn.striker].runs}*  ·  ${bt.players[inn.nonStriker].name} ${inn.bat[inn.nonStriker].runs}`,
      line2: this.ui.target ? `TARGET ${this.ui.target}` : `${bt.name.toUpperCase()} BATTING`, callout,
    });
  }

  callout(text: string, tone: Callout["tone"], sub?: string) {
    const c = { id: ++this.calloutId, text, tone, sub };
    this.ui.callouts = [...this.ui.callouts.slice(-1), c];
    if (/SIX|FOUR|OUT!|FIFTY|HUNDRED/.test(text)) this.updateBoard(text);
    this.emit();
    setTimeout(() => {
      this.ui.callouts = this.ui.callouts.filter((x) => x.id !== c.id);
      this.emit();
      if (this.manual) this.flush();
    }, 1900);
  }

  /* ---------------- DRS ---------------- */
  review(byAi = false) {
    const c = this.drsCtx;
    if (!c || (!byAi && !this.ui.canReview)) return;
    const inn = this.inn;
    const byBat = c.onField; // batter reviews an out decision
    const margin = 0.114 + BALL_R;
    const ax = Math.abs(c.atStumps.x), ay = c.atStumps.y;
    const wickets: DrsData["wickets"] = ax < margin - BALL_R * 1.4 && ay < 0.71 - BALL_R ? "HITTING" : ax < margin && ay < 0.73 + BALL_R ? "UMPIRE'S CALL" : "MISSING";
    const s = this.s;
    const pitching: DrsData["pitching"] = c.pitchX * s < -0.115 ? "OUTSIDE LEG" : c.pitchX * s > 0.115 ? "OUTSIDE OFF" : "IN LINE";
    const off = c.impact.x * s;
    const impact: DrsData["impact"] = Math.abs(off) < 0.1 ? "IN LINE" : Math.abs(off) < 0.15 ? "UMPIRE'S CALL" : "OUTSIDE";
    const offered = !!this.padHit?.offered;
    let outcome: boolean;
    if (c.kind === "edge") outcome = c.edge;
    else if (pitching === "OUTSIDE LEG" || wickets === "MISSING" || (impact === "OUTSIDE" && offered)) outcome = false;
    else if (wickets === "UMPIRE'S CALL" || impact === "UMPIRE'S CALL") outcome = c.onField;
    else outcome = true;
    const wave = Array.from({ length: 60 }, (_, i) => Math.sin(i * 2.7) * 0.06 + Math.sin(i * 7.1) * 0.04 + (c.edge && Math.abs(i - 31) < 3 ? Math.sin(i * 2.2) * 0.9 : i === 46 || i === 47 ? 0.45 : 0));
    this.ui.drs = { kind: c.kind, onField: c.onField, step: 0, edge: c.edge, pitching, impact, wickets, out: outcome, wave };
    if (outcome === c.onField && !(wickets === "UMPIRE'S CALL")) {
      if (byBat) inn.reviews.bat--;
      else inn.reviews.field--;
    }
    this.ui.canReview = false;
    this.pendingAiReview = false;
    this.signal = "review";
    this.signalT = 0;
    this.buildDrsMesh(c);
    this.sound.chime("drs");
    this.setPhase("drs");
  }
  private buildDrsMesh(c: NonNullable<Engine["drsCtx"]>) {
    this.clearDrs();
    const g = new THREE.Group();
    const tube = (pts: THREE.Vector3[], color: number) => {
      if (pts.length < 2) return;
      const m = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.035, 8), markerMat(color, 0.9));
      m.name = "trk";
      g.add(m);
    };
    tube(c.path.filter((p) => p.z > -9), 0xff4b5c);
    tube([c.impact, c.impact.clone().lerp(c.atStumps, 0.5), c.atStumps], 0x45d7ff);
    for (const p of [c.impact, c.atStumps]) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), markerMat(p === c.impact ? 0xffd36a : 0x45d7ff, 1));
      s.position.copy(p);
      g.add(s);
    }
    this.drsMesh = g;
    this.scene.add(g);
  }
  private clearDrs() {
    if (!this.drsMesh) return;
    this.scene.remove(this.drsMesh);
    this.drsMesh.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.drsMesh = null;
  }
  private updateDrs() {
    const d = this.ui.drs!;
    const step = this.pt < 2.2 ? 0 : this.pt < 5 ? 1 : 2;
    if (step !== d.step) {
      this.ui.drs = { ...d, step };
      if (step === 1) this.sound.sonar();
      if (step === 2) {
        this.sound.chime(d.out ? "bad" : "good");
        this.callout(d.wickets === "UMPIRE'S CALL" && d.out === d.onField ? "UMPIRE'S CALL!" : d.out ? "OUT!" : "NOT OUT", d.out ? "red" : "teal");
        this.signal = d.out ? "out" : "deadball";
        this.signalT = 0;
      }
      this.emit();
    }
    if (this.pt > 7.2) {
      const c = this.drsCtx!;
      if (d.out && !this.out.wicket) { this.out.wicket = c.kind === "lbw" ? "lbw" : "caught"; this.run.count = 0; }
      else if (!d.out && this.out.wicket === "lbw") this.out.wicket = null;
      this.clearDrs();
      this.ui.drs = null;
      this.drsCtx = null;
      this.finishBall();
    }
  }

  /* ---------------- replay ---------------- */
  startReplay() {
    if (this.ui.phase !== "dead" || this.frames.length < 30) return;
    this.replay = { i: Math.max(0, this.frames.findIndex((f) => f.ball[1] > -1) - 50), prevPhase: "dead", cam: 0 };
    this.trail.clear();
    const path = this.frames.map((f) => V(f.ball[0], f.ball[1], f.ball[2])).filter((p) => p.y > -1);
    if (path.length > 4) {
      const arc = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), Math.min(400, path.length * 2), 0.018, 6), markerMat(0xff4b7d, 0.75));
      arc.geometry.setDrawRange(0, 0);
      this.arc = arc;
      this.arcStart = this.frames.findIndex((f) => f.ball[1] > -1);
      this.arcLen = path.length;
      this.scene.add(arc);
    }
    this.setPhase("replay");
  }
  private arc: THREE.Mesh | null = null;
  private arcStart = 0;
  private arcLen = 1;
  private updateReplay(dt: number) {
    const r = this.replay!;
    r.i += dt * 60 * (this.pt < 0.3 ? 1 : 0.38);
    const i = Math.floor(r.i);
    if (i >= this.frames.length) { this.endReplay(); return; }
    const f = this.frames[i];
    this.athletes.forEach((a, k) => f.a[k] && a.restore(f.a[k]));
    this.ball.p.set(f.ball[0], f.ball[1], f.ball[2]);
    this.wickets[0].restore(f.w);
    this.trail.push(this.ball.p);
    if (this.arc) {
      const n = this.arc.geometry.index!.count;
      this.arc.geometry.setDrawRange(0, Math.floor((n * clamp((r.i - this.arcStart) / this.arcLen, 0, 1)) / 36) * 36);
    }
    const close = this.ball.p.z > 3 && Math.hypot(this.ball.p.x, this.ball.p.z) < 14;
    this.rig.cut(close ? "side" : "chase");
  }
  private endReplay() {
    const last = this.frames[this.frames.length - 1];
    if (last) {
      this.athletes.forEach((a, k) => last.a[k] && a.restore(last.a[k]));
      this.ball.p.set(last.ball[0], last.ball[1], last.ball[2]);
    }
    this.replay = null;
    if (this.arc) { this.scene.remove(this.arc); this.arc.geometry.dispose(); this.arc = null; }
    this.ui.phase = "dead";
    this.pt = 1.6;
    this.emit();
  }

  /* ================= frame ================= */
  start() {
    const loop = (ts: number) => {
      if (this.disposed) return;
      requestAnimationFrame(loop);
      if (this.manual) return;
      this.timer.update(ts);
      const raw = this.timer.getDelta();
      if (this.pipe.adapt(raw)) this.resize();
      this.tick(Math.min(raw, 1 / 12) * (this.rigDebug?.slow ? 0.25 : 1));
    };
    requestAnimationFrame(loop);
  }

  tick(dt: number, render = true) {
    this.pollPad();
    this.update(dt);
    if (render) {
      this.draw();
      this.flush();
      this.drawRigDebug();
    }
  }

  private update(dt: number) {
    if (this.ui.showPanel === "pause" || this.ui.showPanel === "help") {
      this.rig.update(0, this.ball.p, this.bowler.group.position, this.s);
      return;
    }
    this.time += dt;
    G.uTime.value = this.time;
    this.stadium.update(this.time);
    let sim = dt;
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      sim = 0;
      // bat recoil vibration while frozen
      if (this.swing) this.striker.pose.batDir.x += Math.sin(this.time * 190) * 0.008 * (0.5 + this.swing.shudder);
      this.striker.apply();
    }
    this.pt += sim;
    this.speedLines *= Math.exp(-dt * 4.5);
    const phase = this.ui.phase;

    if (phase === "replay") {
      this.updateReplay(dt);
      this.finishFrame(dt);
      return;
    }

    if (phase === "intro") {
      this.rig.subject.copy(this.striker.group.position).setY(1);
      if (this.pt > 3.6) this.nextBall();
    } else if (phase === "ready") {
      this.updateReady(dt);
    } else if (phase === "runup") {
      const before = this.bt;
      this.bt += sim;
      if (!this.ui.userBatting && this.meterDir) {
        this.ui.bowl = { ...this.ui.bowl, meter: clamp((this.bt + this.bowlStyle.runTime) / this.bowlStyle.runTime, 0, 1) };
        this.emit();
      }
      if (before < -0.05) {
        this.stepAcc += sim * (this.bowlStyle.pace ? 3.6 : 2.6);
        if (this.stepAcc > 1) { this.stepAcc = 0; this.sound.step(0.1 + range(before, -2, 0) * 0.14); }
      }
      this.placeBowler(Math.min(this.bt, 0));
      if (this.bt >= 0 && !this.released) this.doRelease();
    } else if (phase === "flight" || phase === "inplay") {
      this.bt += sim;
      this.acc += sim;
      while (this.acc >= STEP) {
        this.acc -= STEP;
        if (this.ui.phase === "flight") this.stepFlight(STEP);
        else if (this.ui.phase === "inplay") this.stepInplay(STEP);
        if (this.swing && (this.swing.hit || this.ui.phase !== "flight")) this.swing.t += STEP * (this.swing.t < this.swing.plan.D ? this.swing.rate : 1);
        if (this.hitstop > 0) { this.acc = 0; break; }
      }
      if (this.aiPlanned && this.ui.phase === "flight" && !this.swing && !this.ui.userBatting) {
        const c = this.aiPlanned;
        const nominal = c.foot === "back" ? 0.1 : 0.5;
        const at = this.sampleAtZ(CREASE_Z - nominal);
        const D = SHOTS[c.shot].fam === "sweep" || SHOTS[c.shot].fam === "reverse" ? 0.28 : 0.23;
        if (at && at.t - this.plan!.t <= D - c.timing) {
          this.aiPlanned = null;
          this.triggerShot(c.shot, c.intent, null, c.foot, false);
        }
      }
      this.updateThrow(sim);
      this.updateRunning(sim);
      if (this.ui.phase === "inplay") this.checkDead(sim);
    } else if (phase === "dead") {
      this.bt += sim;
      this.updateThrow(sim);
      if (!this.holder && !this.throwTo && this.ball.p.y > -1) stepBall(this.ball, sim, this.surface);
      const wait = this.out.wicket ? 3.4 : this.out.boundary ? 2.8 : 1.5;
      if (this.pendingAiReview && this.pt > 0.8) this.review(true);
      else if (this.pt > (this.ui.canReview ? 4.5 : wait)) this.finishBall();
    } else if (phase === "drs") {
      this.updateDrs();
    }

    if (this.ui.phase !== "menu" && this.ui.phase !== "toss") this.animate(sim);
    else this.animateAmbient(sim);
    this.finishFrame(sim);
  }

  private deadT = 0;
  private checkDead(dt: number) {
    const o = this.out;
    const settled = this.holder !== null && !this.throwTo && !this.run.active && (this.holder === "keeper" || (this.holder.state !== "pickup" && this.holder.state !== "throw" && this.holder.state !== "slide"));
    const b = this.ball;
    const stopped = !this.holder && !this.throwTo && Math.hypot(b.v.x, b.v.z) < 0.15 && b.p.y < 0.1 && this.pt > 4;
    // AI running judgement
    if (!this.ui.userBatting && !o.dead && !this.run.active && b.hit && this.pt > 0.45 && !this.throwTo && this.run.count < 3) {
      const chaser = this.fielders.find((f) => f.state === "chase");
      const fieldTime = this.holder ? 0.5 : chaser ? chaser.pos.distanceTo(V(b.p.x, 0, b.p.z)) / 6.5 + 0.5 : 4;
      const throwTime = Math.hypot(b.p.x, b.p.z) / 27 + 0.75;
      if (fieldTime + throwTime > (this.run.count ? 3.9 : 3.3)) this.callRun();
    }
    if (o.dead || (settled && this.pt > 0.7) || stopped || this.pt > 14) this.deadT += dt;
    else this.deadT = 0;
    if (this.deadT > (this.run.active ? 0.1 : o.boundary ? 0.9 : 0.55) && !this.run.active) {
      this.deadT = 0;
      this.ui.running = null;
      if (!this.swing?.hit && !o.wicket && (this.run.count > 0 || (o.boundary && !o.wide))) { this.signal = this.padHit ? "legbye" : "bye"; this.signalT = 0; }
      if (o.wicket) {
        const hero = this.holder && this.holder !== "keeper" ? this.holder.ath : this.bowler;
        this.emotes.set(this.bowler, { e: hero === this.bowler ? "fistpump" : "cheer", t: 0 });
        this.fielders.forEach((f) => {
          if (f.state === "ready" || f.state === "chase" || f.state === "hold") {
            // huddle toward the hero
            this.setFielderState(f, "chase");
            f.target.copy(this.bowler.group.position).add(V((f.home.x % 3) - 1.5, 0, (f.home.z % 3) - 1.5));
            f.eta = 99;
          }
        });
      } else if (!o.boundary && this.swing && !this.swing.hit && this.swing.plan.id !== "leave" && !o.wide) this.emotes.set(this.bowler, { e: "headshake", t: 0 });
      this.setPhase("dead");
    }
  }

  private updateReady(dt: number) {
    if (this.ui.userBatting) {
      if (this.pt > 2.1) this.startRunUp();
    } else {
      const sp = dt * 1.6;
      let moved = false;
      const x0 = this.delivery.lineX, z0 = this.delivery.lengthZ;
      if (this.keys.has("ArrowLeft")) { this.delivery.lineX += sp * 0.6; moved = true; }
      if (this.keys.has("ArrowRight")) { this.delivery.lineX -= sp * 0.6; moved = true; }
      if (this.keys.has("ArrowUp")) { this.delivery.lengthZ -= sp * 3; moved = true; }
      if (this.keys.has("ArrowDown")) { this.delivery.lengthZ += sp * 3; moved = true; }
      if (moved && (x0 !== this.delivery.lineX || z0 !== this.delivery.lengthZ)) this.setDelivery({});
      const rz = PITCH.stumpZ - this.delivery.lengthZ;
      this.reticle.visible = this.dispRing.visible = true;
      this.reticle.position.set(this.delivery.lineX, 0.02, rz);
      this.reticle.scale.setScalar(1 + Math.sin(this.time * 6) * 0.08);
      this.dispRing.position.set(this.delivery.lineX, 0.021, rz);
      this.updateRibbon();
      const d = this.dispersion();
      this.dispRing.scale.set(d * 0.65, d * 2.2, 1);
    }
  }

  private ribbon: THREE.Mesh | null = null;
  private ribbonKey = "";
  ribbonOn = false;
  toggleRibbon() {
    this.ribbonOn = !this.ribbonOn;
    this.sound.click();
    this.emit();
  }
  /** Predicted nominal path (no dispersion) of the chosen delivery. */
  private updateRibbon() {
    const key = this.ribbonOn ? JSON.stringify(this.delivery) : "";
    if (key === this.ribbonKey) return;
    this.ribbonKey = key;
    this.clearRibbon(false);
    if (!key) return;
    const def = this.def(), s = this.s;
    const from = V(this.bowler.group.position.x + this.bowlStyle.arm * 0.25, 2.2, -8.7);
    const proto = newBall();
    Object.assign(proto, { swing: def.swing * s, late: def.late, dip: def.dip, turn: def.turn * s, seam: def.seam * s, kick: def.kick });
    const b = solveDelivery(from, this.delivery.lineX, PITCH.stumpZ - this.delivery.lengthZ, lerp(def.speed[0], def.speed[1], this.delivery.effort) / 3.6, proto, this.surface, def.full);
    const pts = predict(b, this.surface, 2, (c) => c.p.z > PITCH.stumpZ, 6).map((x) => x.p);
    this.ribbon = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 90, 0.022, 6), markerMat(def.color, 0.7));
    this.scene.add(this.ribbon);
  }
  private clearRibbon(reset = true) {
    if (this.ribbon) { this.scene.remove(this.ribbon); this.ribbon.geometry.dispose(); this.ribbon = null; }
    if (reset) this.ribbonKey = "";
  }

  private animateAmbient(dt: number) {
    for (const a of this.athletes) a.group.visible = this.ui.phase !== "menu" || a === this.striker || a === this.bowler || a === this.keeper;
    const s = this.s;
    stancePose(this.striker.pose, s, this.time, 0, 0, V(0, 1.6, 9));
    this.striker.group.position.set(-s * 0.2, 0, CREASE_Z);
    this.striker.group.rotation.y = (s * Math.PI) / 2;
    A.keeperPose(this.keeper.pose, 0, null, 0, 0, 0);
    A.idlePose(this.bowler.pose, this.time);
    this.poseSupport(dt);
    for (const a of this.athletes) this.commit(a, dt);
  }

  private commit(a: Athlete, dt: number) {
    a.apply();
    a.secondary(dt || 1 / 60);
    a.lod(this.rig.camera);
  }

  private poseSupport(dt: number) {
    // non-striker (when not running)
    if (!this.run.active && this.run.count === 0) {
      const ns = this.nonStriker;
      const backing = this.released ? smooth(range(this.pt, 0, 0.8)) * 1.2 : 0;
      ns.group.position.set(-this.bowlSide() * 1.6, 0, -POP + 0.25 + backing);
      ns.group.rotation.y = 0;
      A.idlePose(ns.pose, this.time, 4);
      this.batInHand(ns.pose, false);
      ns.pose.look.copy(ns.toLocal(this.bowler.group.position.clone().setY(1.6)));
    }
    const [u0, u1] = this.umpires;
    this.signalT += dt;
    u0.group.position.set(-this.bowlSide() * 0.42, 0, -12.6);
    u0.group.rotation.y = 0;
    const side = this.released ? smooth(range(this.pt, 0.2, 1)) * -this.bowlSide() * 0.3 : 0;
    A.umpirePose(u0.pose, this.signal, this.signalT, side);
    u0.pose.look.set(0, 1.3, 20);
    u1.group.position.set(-this.s * 23, 0, CREASE_Z - 0.2);
    u1.group.rotation.y = (this.s * Math.PI) / 2;
    A.umpirePose(u1.pose, this.signal === "six" || this.signal === "four" ? this.signal : "idle", this.signalT, 0);
    u1.pose.look.copy(u1.toLocal(this.ball.p.y > -1 ? this.ball.p : V(0, 1, CREASE_Z)));
  }

  /** Both batters stride out to the middle, bats in hand. */
  private walkIn() {
    const k = clamp(this.pt / 3.6, 0, 1);
    [this.striker, this.nonStriker].forEach((a, i) => {
      const toZ = i ? -POP : CREASE_Z, x0 = i ? -9 : 8.5;
      const remain = (1 - k) * 7;
      a.group.position.set(lerp(x0, i ? -1.6 : -this.s * 0.2, k), 0, toZ);
      a.group.rotation.y = i ? Math.PI / 2 : -Math.PI / 2;
      A.runPose(a.pose, (7 - remain) / A.cycleLength(2), 2);
      this.batInHand(a.pose, false);
      a.pose.look.set(0, 1.5, 10);
    });
  }

  private animate(dt: number) {
    for (const a of this.athletes) a.group.visible = true;
    const b = this.ball;
    const s = this.s;
    // striker
    if (this.ui.phase === "intro") {
      this.walkIn();
    } else if (!this.poseRunners(dt)) {
      const sw = this.swing;
      const sp = this.striker.pose;
      this.poseStriker(sp, sw ? sw.t : null);
      if (sw && sw.t > sw.plan.D + RECOVERY.at) {
        stancePose(this.scratchPose, s, this.time, 0, 0, this.striker.toLocal(b.p));
        copyPose(this.feetKeep, sp);
        recoverPose(sp, this.feetKeep, this.scratchPose, s, range(sw.t, sw.plan.D + RECOVERY.at, sw.plan.D + RECOVERY.at + RECOVERY.len));
      }
      this.striker.group.rotation.y = (s * Math.PI) / 2;
      this.striker.group.position.set(this.batterX, 0, CREASE_Z);
      if (this.emotes.has(this.striker)) {
        const e = this.emotes.get(this.striker)!;
        A.emotePose(sp, e.e, (e.t += dt), s);
        this.batInHand(sp, false);
      }
    }
    // bowler
    if (this.released) {
      const e = this.emotes.get(this.bowler);
      if (e && this.bt > 1.1) {
        A.emotePose(this.bowler.pose, e.e, (e.t += dt), 1);
      } else {
        this.placeBowler(this.bt);
        this.bowler.pose.look.copy(this.bowler.toLocal(b.p.y > -1 ? b.p : V(0, 1, 9)));
      }
    } else if (this.ui.phase === "ready") this.placeBowler(-this.bowlStyle.runTime);
    this.updateKeeper(dt);
    for (const f of this.fielders) this.updateFielder(f, dt);
    this.poseSupport(dt);
    if (this.ui.phase === "intro") this.walkIn();
    // ball-tracking view: clear the sightline like a broadcast graphic
    if (this.ui.phase === "drs") for (const a of this.athletes) a.group.visible = a === this.striker;
    for (const a of this.athletes) this.commit(a, dt);
  }

  private updateKeeper(dt: number) {
    const k = this.keep;
    const b = this.ball;
    const kp = this.keeper;
    const up = k.z < 12;
    let rise = 0;
    if (this.ui.phase === "runup") rise = smooth(range(this.bt, -0.9, -0.1)) * 0.35;
    if (this.ui.phase === "flight") {
      rise = 0.35 + smooth(range(b.p.z, -2, 9)) * 0.65;
      const at = this.sampleAtZ(k.z - 0.55);
      if (at) {
        const want = clamp(at.p.x, -2.4, 2.4);
        const step = clamp(want - k.x, -dt * (up ? 2.4 : 4.2), dt * (up ? 2.4 : 4.2));
        k.x += step;
        k.shuffle += Math.abs(step) * 1.6;
        k.take = at.p;
        k.amt = smooth(range(b.p.z, up ? 3 : 6, k.z - 1));
        if (k.state === "keep" && Math.abs(want - k.x) > 0.85 && at.t - this.plan!.t < 0.35) {
          k.state = "dive";
          k.t = 0;
          k.dir = kp.toLocal(at.p).x > 0 ? 1 : -1;
        }
      }
    }
    if (this.ui.phase === "inplay" && this.holder === "keeper") rise = 1;
    if (this.ui.phase === "inplay" && this.holder !== "keeper") {
      rise = 1;
      k.take = null;
      k.amt = 0;
      if (up === false && this.run.active) {
        k.z = Math.max(12, k.z - dt * 6);
      }
    }
    kp.group.position.set(0, 0, k.z);
    if (k.state === "dive") {
      k.t += dt;
      kp.group.position.x = k.x;
      A.divePose(kp.pose, k.t / 0.6, k.dir, 0.15);
      if (k.t > 1.6) k.state = "keep";
    } else {
      const local = k.take ? kp.toLocal(k.take) : null;
      if (local) local.z = Math.min(0.55, Math.max(0.3, local.z));
      A.keeperPose(kp.pose, rise, local, k.amt, -k.x, k.shuffle);
      if (this.out.wicket === "stumped") {
        kp.pose.handL.lerp(kp.toLocal(V(0.05, 0.75, PITCH.stumpZ + 0.3)), smooth(range(this.pt, 0, 0.12)));
      }
      if (this.out.wicket && this.ui.phase === "dead") A.emotePose(kp.pose, "cheer", this.pt, 1);
    }
    kp.pose.look.copy(kp.toLocal(b.p.y > -1 ? b.p : V(0, 1.5, -8)));
    if (this.holder === "keeper" && !this.throwTo && !this.run.active) {
      kp.apply();
      b.p.copy(kp.toWorld(kp.info.handL.clone().lerp(kp.info.handR, 0.5)));
    }
  }

  private finishFrame(dt: number) {
    const b = this.ball;
    const phase = this.ui.phase;
    // ball view: in the bowler's hand before release
    if (!this.released && phase !== "replay" && phase !== "menu" && phase !== "toss") {
      const hand = this.bowlStyle.arm < 0 ? this.bowler.info.handR : this.bowler.info.handL;
      this.bowler.toWorld(hand, this.ballView.group.position);
    } else this.ballView.group.position.copy(b.p);
    this.ballView.group.visible = this.ballView.group.position.y > -1 && phase !== "menu" && phase !== "toss";
    if (dt > 0 && (phase === "flight" || phase === "inplay")) {
      this.ballView.roll(V(1, 0, 0.2).normalize(), dt * b.v.length() * 3);
      if (!this.holder) this.trail.push(b.p);
      else this.trail.clear();
      if (this.frames.length < 900) this.frames.push({ a: this.athletes.map((a) => a.snapshot()), ball: b.p.toArray(), w: this.wickets[0].state() });
    } else if (dt > 0 && phase === "runup") {
      this.frames.push({ a: this.athletes.map((a) => a.snapshot()), ball: [0, -5, 0], w: this.wickets[0].state() });
      if (this.frames.length > 70) this.frames.shift();
    } else if (dt > 0 && phase === "dead" && this.frames.length < 900 && this.pt < 1.2) {
      this.frames.push({ a: this.athletes.map((a) => a.snapshot()), ball: b.p.toArray(), w: this.wickets[0].state() });
      this.trail.clear();
    }
    for (const w of this.wickets) if (phase !== "replay") w.update(dt);
    this.vfx.update(dt, this.rig.camera);
    this.updateMarker();
    this.updateCamera(dt || 0.0001);
  }

  private updateMarker() {
    const f = this.activeFielder();
    if (!this.marker) {
      this.marker = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.75, 32), markerMat(0xffe14d, 1));
      this.marker.rotation.x = -Math.PI / 2;
      this.scene.add(this.marker);
    }
    this.marker.visible = !!f;
    if (f) this.marker.position.set(f.pos.x, 0.05, f.pos.z);
  }

  private updateCamera(dt: number) {
    const phase = this.ui.phase;
    const rig = this.rig;
    const b = this.ball;
    if (phase === "menu") { rig.subject.copy(this.striker.group.position); rig.cut("hero"); }
    else if (phase === "toss" || phase === "break") rig.cut("orbit");
    else if (phase === "result") { rig.subject.copy(this.striker.group.position); rig.cut("celebrate"); }
    else if (phase === "intro") { if (this.pt < 2.9) { rig.subject.copy(this.striker.group.position); rig.cut("celebrate"); } else rig.cut(this.ui.camera); }
    else if (phase === "drs") rig.cut("track");
    else if (phase === "ready" || phase === "runup" || phase === "flight") rig.cut(this.ui.camera);
    else if (phase === "inplay") {
      const d = Math.hypot(b.p.x, b.p.z - 9);
      const hit = this.swing?.hit || this.padHit;
      const far = hit && (d > 9 || (b.p.y > 4 && b.hit)) && b.v.length() + (this.holder ? 9 : 0) > 4;
      if (far && this.pt > 0.28) rig.cut("chase");
      else if (rig.shot !== "chase") rig.cut(this.ui.camera === "bowler" ? "broadcast" : this.ui.camera);
    } else if (phase === "dead") {
      if (this.out.wicket && this.pt > 1.3) {
        rig.subject.copy(this.bowler.group.position);
        rig.cut("celebrate");
      }
    }
    rig.update(dt, b.p.y > -1 ? b.p : V(0, 1, 0), this.bowler.group.position, this.s);
    // semi-transparent batter and keeper on the behind-the-batter camera
    const ghost = (rig.shot === "batter" && this.ui.settings.ghostBatter) || phase === "drs";
    this.striker.setFade(ghost ? 0.4 : 1);
    this.keeper.setFade(ghost ? 0.4 : 1);
  }

  private draw() {
    const cam = this.rig.camera;
    this.ballView.update(cam, this.viewH);
    this.trail.update(cam, BALL_R * 1.5 * this.ballView.group.scale.x);
    // tight shadow cascade follows the subject of the current shot
    const f = this.pipe.scenePass.focus;
    if (this.rig.shot === "chase") f.set(this.ball.p.x, 0.5, this.ball.p.z);
    else if (this.rig.shot === "celebrate") f.copy(this.rig.subject).setY(1);
    else if (this.rig.shot === "hero") f.copy(this.rig.subject).setY(1);
    else if (this.rig.shot === "free") f.copy(this.rig.free.look).setY(1);
    else f.set(0, 0.8, 9);
    const u = this.pipe.final.uniforms;
    u.uSpeed.value = this.speedLines;
    u.uTime.value = this.time;
    u.uDesat.value = this.ui.phase === "drs" ? 0.35 : 0;
    const sun = V().copy(cam.position).addScaledVector(G.uSunDir.value, 300).project(cam);
    u.uSunScreen.value.set((sun.x + 1) / 2, (sun.y + 1) / 2, sun.z < 1 && Math.abs(sun.x) < 1.6 && Math.abs(sun.y) < 1.6 ? 1 : 0);
    const c = V().copy(this.ball.p).project(cam);
    u.uCenter.value.set((c.x + 1) / 2, (c.y + 1) / 2);
    this.renderer.info.reset();
    this.pipe.render();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    this.rig.camera.aspect = w / h;
    this.rig.camera.updateProjectionMatrix();
    this.pipe.resize(w, h);
    this.viewH = h;
  }

  /* ================= input ================= */
  private onResize = () => this.resize();
  private bindInput() {
    window.addEventListener("resize", this.onResize);
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", () => this.keys.clear());
    this.canvas.addEventListener("pointermove", this.onMove);
    this.canvas.addEventListener("pointerdown", this.onDown);
    this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());
  }
  dispose() {
    this.disposed = true;
    this.toggleRigDebug(false);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKeyUp);
    this.renderer.dispose();
  }

  private groundPoint(): THREE.Vector3 | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.mouse, this.rig.camera);
    return ray.ray.intersectPlane(new THREE.Plane(V(0, 1, 0), 0), V());
  }
  private onMove = (e: PointerEvent) => {
    const r = this.canvas.getBoundingClientRect();
    this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
    // aim direction: screen vector from the batter to the cursor
    const bat = V(this.batterX, 0.9, CREASE_Z).project(this.rig.camera);
    const dx = (this.mouse.x - bat.x) * (r.width / r.height), dy = this.mouse.y - bat.y;
    this.mouseAim = Math.hypot(dx, dy) > 0.07 ? this.azFromScreen(dx, dy) : null;
    if (e.buttons & 1 && this.ui.phase === "ready" && !this.ui.userBatting) this.aimBowl();
  };
  private aimBowl() {
    const p = this.groundPoint();
    if (p && p.z > -3 && p.z < 11) this.setDelivery({ lineX: p.x, lengthZ: PITCH.stumpZ - p.z });
  }
  private onDown = (e: PointerEvent) => {
    this.sound.unlock();
    if (this.ui.userBatting && (this.ui.phase === "runup" || this.ui.phase === "flight")) {
      this.playShot(e.button === 2 ? "loft" : e.button === 1 ? "defend" : "normal", true);
    } else if (!this.ui.userBatting && this.ui.phase === "ready") this.aimBowl();
    else if (this.ui.phase === "runup") this.release();
    else this.skip();
  };

  /** Screen-space direction -> shot azimuth (degrees, + toward off side), camera relative. */
  private azFromScreen(dx: number, dy: number) {
    const fwd = V();
    this.rig.camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = V().crossVectors(fwd, V(0, 1, 0)).normalize();
    const w = right.multiplyScalar(dx).addScaledVector(fwd, dy);
    return (Math.atan2(w.x * this.s, -w.z) * 180) / Math.PI;
  }
  private keyAim(): number | null {
    const k = this.keys;
    let x = 0, y = 0;
    if (k.has("ArrowLeft") || k.has("KeyA")) x -= 1;
    if (k.has("ArrowRight") || k.has("KeyD")) x += 1;
    if (k.has("ArrowUp")) y += 1;
    if (k.has("ArrowDown")) y -= 1;
    return x || y ? this.azFromScreen(x, y) : null;
  }

  /** live batting input, for the footwork/aim indicator */
  aimState() {
    const foot: Foot = this.keys.has("KeyE") || this.keys.has("KeyW") ? "front" : this.keys.has("KeyQ") || this.keys.has("KeyS") ? "back" : this.ui.foot;
    return { az: this.keyAim() ?? this.padAim ?? (this.ui.settings.mode === "pro" ? this.mouseAim : null), foot, intent: this.ui.intent, lefty: this.ui.innings.length ? this.lefty : false };
  }
  private padAim: number | null = null;

  private playShot(intent: Intent, fromMouse = false, special?: Special) {
    const sp = special ?? this.ui.special;
    const az = this.keyAim() ?? this.padAim ?? (fromMouse || this.ui.settings.mode === "pro" ? this.mouseAim : null);
    let foot: Foot = this.keys.has("KeyE") || this.keys.has("KeyW") ? "front" : this.keys.has("KeyQ") || this.keys.has("KeyS") ? "back" : this.ui.foot;
    const pro = this.ui.settings.mode === "pro";
    if (pro && foot === "auto") foot = "front"; // pro: footwork is manual, default is a front-foot press
    this.ui.intent = intent;
    if (!this.released) {
      this.pending = { id: this.chooseShot(az, intent, foot, sp).id, intent, az, foot, advance: sp === "advance" };
      return;
    }
    const c = this.chooseShot(az, intent, foot, sp === "advance" ? "none" : sp);
    this.triggerShot(c.id, intent, az, c.foot, sp === "advance");
  }

  setGuard(g: number) {
    if (this.ui.phase !== "ready") return;
    this.ui.guard = g;
    this.guardOffset = g * 0.11;
    this.batterX = -this.s * (0.2 - this.guardOffset);
    this.sound.click();
    this.emit();
  }

  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code);
  private onKey = (e: KeyboardEvent) => {
    if (e.code.startsWith("Arrow") || e.code === "Space" || e.code === "Tab") e.preventDefault();
    this.keys.add(e.code);
    if (e.repeat) return;
    this.sound.unlock();
    const ph = this.ui.phase;
    // developer rig view
    if (e.code === "Backquote") return void this.toggleRigDebug();
    if (e.code === "Backslash" && this.rigDebug) return void (this.rigDebug.slow = !this.rigDebug.slow);
    if (e.code === "Escape") {
      if (ph !== "menu") this.setPanel(this.ui.showPanel === "none" ? "pause" : "none");
      return;
    }
    if (e.code === "Tab") return void this.setPanel(this.ui.showPanel === "card" ? "none" : "card");
    if (e.code === "KeyC") return void this.setCamera(this.ui.camera === "broadcast" ? "batter" : this.ui.camera === "batter" ? "bowler" : "broadcast");
    if (this.ui.showPanel !== "none") return;
    if (ph === "intro" || ph === "break" || ph === "replay") {
      if (e.code === "Space" || e.code === "Enter") this.skip();
      return;
    }
    if (ph === "dead") {
      if (e.code === "KeyP") this.startReplay();
      else if (e.code === "KeyV" && this.ui.canReview) this.review();
      else if (e.code === "Space" || e.code === "Enter") this.skip();
      return;
    }
    if (e.code === "KeyV" && this.ui.canReview) return void this.review();
    if (ph === "inplay" && !this.ui.userBatting) {
      if (e.code === "KeyQ") this.switchFielder();
      if (e.code === "Space") this.diveFielder();
      if (e.code === "KeyJ") this.manualThrow(1);
      if (e.code === "KeyK") this.manualThrow(-1);
      return;
    }
    if (!this.ui.userBatting) {
      if (ph === "ready") {
        if (e.code === "Space" || e.code === "Enter") this.startRunUp();
        const n = /^Digit(\d)$/.exec(e.code);
        if (n) {
          const list = arsenal(TEAMS[1 - this.inn.team].players[this.inn.bowler]);
          const d = list[(+n[1] + 9) % 10];
          if (d) this.setDelivery({ type: d.id });
        }
        if (e.code === "KeyQ") this.setDelivery({ effort: clamp(this.delivery.effort - 0.1, 0, 1) });
        if (e.code === "KeyE") this.setDelivery({ effort: clamp(this.delivery.effort + 0.1, 0, 1) });
        if (e.code === "KeyX") this.setDelivery({ around: !this.delivery.around });
        if (e.code === "KeyF") this.setPanel("field");
      } else if (ph === "runup" && e.code === "Space") this.release();
      return;
    }
    // batting
    if (ph === "ready") {
      if (e.code === "Digit1") this.setGuard(-1);
      if (e.code === "Digit2") this.setGuard(0);
      if (e.code === "Digit3") this.setGuard(1);
      if (e.code === "Enter" || e.code === "Space") this.startRunUp();
      return;
    }
    if (ph === "inplay") {
      if (e.code === "KeyR") this.callRun();
      if (e.code === "KeyF") this.cancelRun();
      if (e.code === "Space") this.diveRun();
      return;
    }
    if (ph !== "runup" && ph !== "flight") return;
    const specials: Record<string, Special> = { KeyU: "sweep", KeyN: "paddle", KeyM: "slogsweep", KeyO: "reverse", KeyG: "switch", KeyY: "scoop", KeyT: "ramp", KeyH: "heli", KeyB: "soft" };
    if (e.code === "Space" || e.code === "KeyK") this.playShot("normal");
    else if (e.code === "KeyJ") this.playShot("defend");
    else if (e.code === "KeyI") this.playShot("ground");
    else if (e.code === "KeyL") this.playShot("loft");
    else if (e.code === "KeyX") this.playShot("defend", false, "leave");
    else if (e.code === "KeyZ") this.playShot("defend", false, "duck");
    else if (e.code === "KeyV") { this.ui.special = "advance"; this.emit(); }
    else if (specials[e.code]) this.playShot("normal", false, specials[e.code]);
  };

  private pollPad() {
    const pad = navigator.getGamepads?.()[0];
    if (!pad) return;
    const now = pad.buttons.map((b) => b.pressed);
    const hit = (i: number) => now[i] && !this.padPrev[i];
    const x = pad.axes[0] ?? 0, y = -(pad.axes[1] ?? 0);
    const rx = pad.axes[2] ?? 0, ry = -(pad.axes[3] ?? 0);
    const az = Math.hypot(rx, ry) > 0.35 ? this.azFromScreen(rx, ry) : Math.hypot(x, y) > 0.35 ? this.azFromScreen(x, y) : null;
    this.padAim = az;
    const ph = this.ui.phase;
    if (this.ui.userBatting && (ph === "runup" || ph === "flight")) {
      const foot: Foot = now[4] ? "back" : now[5] ? "front" : "auto";
      const go = (intent: Intent, special: Special = "none") => {
        const c = this.chooseShot(az, intent, foot, special);
        this.triggerShot(c.id, intent, az, c.foot, now[7]);
      };
      if (hit(0)) go("normal");
      if (hit(1)) go("defend");
      if (hit(2)) go("ground");
      if (hit(3)) go("loft");
      if (hit(6)) go("normal", "sweep");
    } else if (ph === "inplay" && !this.ui.userBatting) {
      if (hit(4)) this.switchFielder();
      if (hit(1)) this.diveFielder();
      if (hit(0)) this.manualThrow(1);
      if (hit(2)) this.manualThrow(-1);
    } else if (ph === "inplay") {
      if (hit(0)) this.callRun();
      if (hit(1)) this.cancelRun();
      if (hit(2)) this.diveRun();
    } else if (!this.ui.userBatting && ph === "ready") {
      if (Math.hypot(x, y) > 0.25) this.setDelivery({ lineX: this.delivery.lineX - x * 0.012, lengthZ: this.delivery.lengthZ - y * 0.06 });
      if (hit(0)) this.startRunUp();
      if (hit(4) || hit(5)) {
        const list = arsenal(TEAMS[1 - this.inn.team].players[this.inn.bowler]);
        const i = list.findIndex((d) => d.id === this.delivery.type);
        this.setDelivery({ type: list[(i + (hit(5) ? 1 : list.length - 1)) % list.length].id });
      }
    } else if (ph === "runup" && hit(0)) this.release();
    else if (hit(0)) this.skip();
    if (hit(9)) this.setPanel(this.ui.showPanel === "none" ? "pause" : "none");
    this.padPrev = now;
  }

  /* ================= capture harness ================= */
  debug = {
    step: (seconds: number, fps = 60) => {
      const n = Math.max(1, Math.round(seconds * fps));
      for (let i = 0; i < n; i++) this.tick(1 / fps, i === n - 1);
    },
    match: (userBats: boolean, settings: Partial<Settings> = {}) => {
      this.setSettings(settings);
      this.pipe.adaptive = false;
      this.aiR = rng(5);
      this.dispersionSeed = rng(3);
      this.startMatch();
      this.ui.toss = { won: 0, choice: userBats ? "bat" : "bowl" };
      this.chooseToss(userBats ? "bat" : "bowl");
      this.nextBall();
    },
    ball: (type: string, lineX: number, lengthZ: number) => {
      this.nextBall();
      this.startRunUp();
      this.delivery = { type, lineX, lengthZ, effort: 0.7, around: false };
      this.releaseNoBall = false;
      if (!this.ui.userBatting) { this.ui.bowl.meter = 0.82; this.meterDir = 0; }
    },
    /** advance until release, then queue a perfectly timed shot (offset in seconds, + = late) */
    shot: (id: ShotId, intent: Intent = "normal", offset = 0) => {
      let n = 0;
      while (!this.released && n++ < 600) this.tick(1 / 60, false);
      const sh = SHOTS[id];
      const nominalW = id === "scoop" ? 0.7 : id === "cut" ? -0.05 : sh.fam === "pull" ? 0.22 : sh.foot === "back" ? 0.15 : sh.fam === "sweep" || sh.fam === "reverse" ? 0.55 : 0.5;
      const at = this.sampleAtZ(CREASE_Z - nominalW);
      const D = planSwing(id, this.s, null, V(1, 0, 0)).D;
      while (at && at.t - this.plan!.t > D - offset + 0.004 && n++ < 1200) this.tick(1 / 240, false);
      this.triggerShot(id, intent, null, sh.foot, false);
    },
    until: (what: "hit" | "release", max = 2) => {
      for (let i = 0; i < max * 240; i++) {
        if (what === "hit" ? !!this.swing?.hit || this.ui.phase !== "flight" : this.released) break;
        this.tick(1 / 240, false);
      }
      this.tick(0, true);
    },
    probe: (id: ShotId, x: number, len: number, offset = 0) => {
      this.debug.ball("seam", x, len);
      this.debug.shot(id, id === "fdef" || id === "bdef" ? "defend" : "normal", offset);
      const sw = this.swing!;
      const f = this.batFrameAt(sw.plan.D);
      const sweet = f.pos.clone().addScaledVector(f.dir, 0.66).addScaledVector(f.face, 0.048);
      const at = this.sampleAtZ(sweet.z);
      let n = 0;
      while (n++ < 240 && this.ui.phase === "flight") this.tick(1 / 240, false);
      return { id, hit: sw.hit, zone: this.ui.timing?.zone, pad: this.padHit ? this.padInfo : 0, v: +this.ball.v.length().toFixed(1), miss: at ? sweet.sub(at.p).toArray().map((q) => +q.toFixed(2)) : null };
    },
    /** play whole matches headlessly with scripted user input; reports stalls */
    soak: (overs: 2 | 5, seed: number, userBats: boolean) => {
      const r = rng(seed);
      this.debug.match(userBats, { overs, pitch: (["flat", "turner", "green", "worn"] as const)[seed % 4] });
      this.aiR = rng(seed * 7 + 1);
      const ids: ShotId[] = ["sdrive", "coverdrive", "pull", "cut", "flick", "fdef", "loft", "sweep", "leave", "glance", "punch", "scoop"];
      const tally: Record<string, number> = {};
      let last: string = "", same = 0, decided = -1;
      for (let i = 0; i < 400000; i++) {
        const u = this.ui;
        if (u.phase === "result") break;
        if (u.phase === "intro" || u.phase === "break") this.skip();
        else if (u.phase === "ready" && !u.userBatting) { if (this.pt > 0.2) this.startRunUp(); }
        else if (u.phase === "runup" && !u.userBatting) { if (this.bt > -0.5 && this.meterDir) this.release(); }
        else if (u.userBatting && u.phase === "flight" && !this.swing && this.plan) {
          if (decided !== this.frames.length && this.ball.p.z > 1 + r() * 4) {
            const id = ids[Math.floor(r() * ids.length)];
            this.triggerShot(id, r() < 0.3 ? "loft" : "normal", null, SHOTS[id].foot, false);
          }
        } else if (u.phase === "inplay" && u.userBatting && this.swing?.hit && !this.run.active && r() < 0.004) this.callRun();
        if (u.phase === "dead" && u.canReview && r() < 0.01) this.review();
        this.tick(1 / 60, false);
        const sig = `${u.phase}:${this.inn.balls}:${this.inn.runs}:${u.current}`;
        same = sig === last ? same + 1 : 0;
        last = sig;
        if (u.phase === "dead" && this.pt < 0.02) {
          const k = this.out.wicket ?? (this.out.boundary ? `b${this.out.boundary}` : this.out.wide ? "wide" : this.out.noBall ? "noball" : this.swing?.hit ? "contact" : this.padHit ? "pad" : "miss");
          tally[k] = (tally[k] ?? 0) + 1;
        }
        if (same > 3600) return { stalled: sig, info: this.debug.info(), tally };
      }
      return { phase: this.ui.phase, result: this.ui.result?.text, potm: this.ui.result?.potm, innings: this.ui.innings.map((n) => `${n.runs}/${n.wickets} (${n.balls}b) wd${n.extras.wd} nb${n.extras.nb} b${n.extras.b} lb${n.extras.lb}`), tally };
    },
    poseFielder: (f: Fielder, kind: Fielder["state"] | "run" | "ready", t: number) => {
      f.pos.set(-9, 0, 4);
      f.yaw = Math.PI - 0.5;
      const p = f.ath.pose;
      if (kind === "run") A.runPose(p, 0.3, 6.5);
      else if (kind === "ready") A.readyPose(p, 0.8, 0.4);
      else if (kind === "pickup") A.pickupPose(p, 1);
      else if (kind === "slide") A.slidePose(p, t);
      else if (kind === "dive") A.divePose(p, t / 0.75, 1, 0.4);
      else if (kind === "throw") A.throwPose(p, t / 0.75);
      else if (kind === "catch") A.catchPose(p, V(0.1, 1.9, 0.3), 1);
      else A.emotePose(p, "cheer", t, 1);
      f.ath.group.position.copy(f.pos);
      f.ath.group.rotation.y = f.yaw;
      p.look.set(0, 1.2, 5);
      f.ath.apply();
    },
    cam: (pos: [number, number, number] | null, look?: [number, number, number], fov = 30) => {
      if (!pos) { this.rig.shot = "orbit"; this.ui.camera = "broadcast"; this.rig.cut("broadcast"); return; }
      this.rig.free.pos.set(...pos);
      this.rig.free.look.set(...look!);
      this.rig.free.fov = fov;
      this.rig.cut("free");
      this.rig.update(0.016, this.ball.p, this.bowler.group.position, this.s);
      this.draw();
      this.flush();
      this.drawRigDebug();
    },
    /** rig regression checks on the batter as currently posed */
    rig: () => ({ ...checkRig(this.striker.info, this.striker.pose.top), top: this.striker.pose.top }),
    info: () => ({
      phase: this.ui.phase, ball: this.ball.p.toArray().map((v) => +v.toFixed(2)), v: +this.ball.v.length().toFixed(1), timing: this.ui.timing,
      runs: this.inn?.runs, wickets: this.inn?.wickets, balls: this.inn?.balls, calls: this.renderer.info.render.calls, tris: this.renderer.info.render.triangles,
      swingT: this.swing?.t, D: this.swing?.plan.D, hit: this.swing?.hit,
    }),
  };
}

function blankOutcome(): Outcome {
  return { runsBat: 0, byes: 0, legByes: 0, wicket: null, wide: false, noBall: false, boundary: 0, done: false, dead: false };
}

function markerMat(color: number, alpha: number) {
  return new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { uColor: { value: new THREE.Color(color) }, uA: { value: alpha } },
    vertexShader: `void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `precision highp float; layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; uniform vec3 uColor; uniform float uA; void main(){ o0=vec4(uColor,uA); o1=vec4(0.0); }`,
    transparent: alpha < 1, depthWrite: false, side: THREE.DoubleSide,
  });
}

function initialUI(): UIState {
  return {
    phase: "menu",
    settings: { overs: 2, pitch: "flat", time: "golden", mode: "standard", breeze: true, ghostBatter: true },
    innings: [], current: 0, userTeam: 0, userBatting: true, target: null, freeHit: false, powerplay: true, callouts: [], timing: null, speed: 0,
    intent: "normal", foot: "auto", special: "none", guard: 0, camera: "broadcast",
    throwMeter: -1, bowl: { delivery: { type: "seam", lineX: 0.1, lengthZ: 6, effort: 0.8, around: false }, meter: -1, dispersion: 0.3 },
    drs: null, canReview: false, running: null, banner: "", result: null, toss: null, fieldPreset: "Powerplay Ring", field: PRESETS_FIELD["Powerplay Ring"].map((p) => ({ ...p })), fieldError: null, keeperUp: false, showPanel: "none",
  };
}
