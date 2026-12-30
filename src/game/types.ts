/** Shared state contract between engine, simulation and HUD. */
export type TimeOfDay = "morning" | "afternoon" | "golden" | "twilight";
export type PitchType = "green" | "bouncy" | "turner" | "flat" | "worn";
export type Overs = 2 | 5 | 10 | 20;
export type ControlMode = "standard" | "pro";
export type CameraMode = "broadcast" | "batter" | "bowler";
export type Intent = "defend" | "ground" | "normal" | "loft";
export type Foot = "front" | "back" | "auto";
export type Special = "none" | "sweep" | "paddle" | "slogsweep" | "reverse" | "switch" | "scoop" | "ramp" | "heli" | "leave" | "duck" | "advance" | "soft";
export type ShotId =
  | "fdef" | "sdrive" | "offdrive" | "coverdrive" | "xcover" | "squaredrive" | "ondrive" | "flick" | "glance"
  | "bdef" | "punch" | "cut" | "latecut" | "uppercut" | "pull" | "hook" | "bglance"
  | "loft" | "insideout" | "sweep" | "paddle" | "slogsweep" | "reverse" | "switch" | "scoop" | "ramp" | "heli" | "leave" | "duck" | "soft" | "block";
export type Zone = "sweet" | "middle" | "toe" | "shoulder" | "splice" | "inside-edge" | "outside-edge" | "pad" | "miss";
export type TimingGrade = "Too Early" | "Early" | "Good" | "Perfect" | "Late" | "Too Late";

export interface Settings {
  overs: Overs;
  pitch: PitchType;
  time: TimeOfDay;
  mode: ControlMode;
  breeze: boolean;
  ghostBatter: boolean;
}

export interface PlayerInfo {
  name: string;
  num: number;
  role: "bat" | "allr" | "wk" | "pace" | "spin";
  lefty?: boolean;
  bat: number; // 0..100
  power: number;
  bowl: number;
  field: number;
  skin: number;
  hair: number;
  beard: 0 | 1 | 2;
}

export interface BatStat { runs: number; balls: number; fours: number; sixes: number; out: string | null; batted: boolean }
export interface BowlStat { balls: number; maidens: number; runs: number; wickets: number; overRuns: number; stamina: number }
export interface BallLog { over: number; label: string; runs: number; wicket: boolean; legal: boolean }
export interface WagonShot { x: number; z: number; runs: number; batter: number }
export interface PitchMark { x: number; z: number; runs: number; wicket: boolean }

export interface Innings {
  team: number; // batting team index
  runs: number;
  wickets: number;
  balls: number;
  extras: { wd: number; nb: number; b: number; lb: number };
  bat: BatStat[];
  bowl: BowlStat[];
  striker: number;
  nonStriker: number;
  nextIn: number;
  bowler: number;
  lastBowler: number;
  log: BallLog[];
  fow: { wicket: number; runs: number; balls: number; name: string }[];
  overRuns: number[];
  wagon: WagonShot[];
  marks: PitchMark[];
  confidence: number[];
  reviews: { bat: number; field: number };
}

export interface Callout { id: number; text: string; sub?: string; tone: "gold" | "red" | "teal" | "white" }

export interface DrsData {
  kind: "lbw" | "edge";
  onField: boolean; // given out on field
  step: number; // 0 ultraedge, 1 tracking, 2 verdict
  edge: boolean;
  pitching: "IN LINE" | "OUTSIDE LEG" | "OUTSIDE OFF";
  impact: "IN LINE" | "UMPIRE'S CALL" | "OUTSIDE";
  wickets: "HITTING" | "UMPIRE'S CALL" | "MISSING";
  out: boolean;
  wave: number[];
}

export type Phase = "menu" | "toss" | "intro" | "ready" | "runup" | "flight" | "inplay" | "dead" | "drs" | "replay" | "break" | "result";

export interface Delivery {
  type: string;
  lineX: number; // metres at pitching point, +x = right-hander's off side
  lengthZ: number; // metres in front of striker stumps
  effort: number; // 0..1
  around: boolean;
  width?: number; // crease position -1 (tight) .. 1 (wide)
  seamAngle?: number; // -1 (scrambled) .. 1 (canted hard): scales swing and seam
}

export interface BowlUI {
  delivery: Delivery;
  meter: number; // -1 idle, 0..1 release gauge
  dispersion: number;
}

export interface UIState {
  phase: Phase;
  settings: Settings;
  innings: Innings[];
  current: number;
  userTeam: number;
  userBatting: boolean;
  target: number | null;
  freeHit: boolean;
  powerplay: boolean;
  callouts: Callout[];
  timing: { grade: TimingGrade; ms: number; shot: string; zone: Zone } | null;
  speed: number;
  intent: Intent;
  foot: Foot;
  special: Special;
  guard: number;
  camera: CameraMode;
  bowl: BowlUI;
  throwMeter: number; // -1 idle, else 0..1 direct-hit timing while fielding
  drs: DrsData | null;
  canReview: boolean;
  running: { runs: number; running: boolean } | null;
  banner: string;
  result: { text: string; potm: string; potmLine: string } | null;
  toss: { won: number; choice: "bat" | "bowl" | null } | null;
  fieldPreset: string;
  field: { x: number; z: number }[];
  fieldError: string | null;
  keeperUp: boolean;
  showPanel: "none" | "card" | "field" | "help" | "pause";
}
