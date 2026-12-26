/** Teams, innings bookkeeping, laws, field presets and AI decisions. */
import type { Innings, PlayerInfo, Overs, ShotId, Intent, PitchType } from "../types";
import type { Kit } from "../players/body";
import { PACE, SPIN_LEG, SPIN_OFF, type DeliveryDef } from "./deliveries";
import { SHOTS } from "../anim/batting";
import { clamp } from "../math";

const P = (name: string, num: number, role: PlayerInfo["role"], bat: number, power: number, bowl: number, field: number, skin: number, hair: number, beard: 0 | 1 | 2, lefty = false): PlayerInfo => ({ name, num, role, bat, power, bowl, field, skin, hair, beard, lefty });

const S1 = 0xf0c29a, S2 = 0xd49a6a, S3 = 0xa86d45, S4 = 0x7a4a2e, S5 = 0xf6d3b3;
const H1 = 0x1d1620, H2 = 0x4a2b1a, H3 = 0x9a5a25, H4 = 0xd8a84e;

export interface Team { name: string; short: string; kit: Kit; players: PlayerInfo[] }

export const TEAMS: Team[] = [
  {
    name: "Sunfire Strikers", short: "SUN",
    kit: { shirt: 0xf0503c, trim: 0x1b2150, pants: 0xe8483a, cap: 0x1b2150, accent: 0xffc24d },
    players: [
      P("Arjun Vale", 18, "bat", 90, 72, 20, 80, S2, H1, 2),
      P("Kit Mercer", 7, "bat", 82, 85, 10, 75, S1, H3, 1, true),
      P("Dev Raman", 45, "bat", 86, 70, 30, 82, S3, H1, 1),
      P("Theo Banks", 33, "bat", 78, 90, 25, 70, S4, H1, 2),
      P("Sam Okafor", 12, "wk", 76, 74, 5, 90, S4, H1, 0),
      P("Luca Ferro", 9, "allr", 70, 84, 68, 78, S5, H2, 1),
      P("Imran Sadiq", 27, "allr", 62, 72, 74, 72, S2, H1, 2),
      P("Jai Pillai", 63, "spin", 40, 45, 82, 68, S3, H1, 0, true),
      P("Cole Whitaker", 90, "pace", 30, 60, 84, 66, S1, H4, 1),
      P("Niko Brandt", 4, "pace", 22, 50, 87, 62, S5, H2, 0, true),
      P("Ravi Menon", 55, "spin", 15, 30, 80, 60, S3, H1, 1),
    ],
  },
  {
    name: "Harbour Tide", short: "TIDE",
    kit: { shirt: 0x1f4fbf, trim: 0x14c2b4, pants: 0x1b3f9c, cap: 0x14a3a0, accent: 0xf4f7ff },
    players: [
      P("Finn Calloway", 11, "bat", 85, 78, 15, 84, S5, H3, 1),
      P("Omar Haddad", 23, "bat", 83, 80, 20, 76, S2, H1, 2),
      P("Reece Palmer", 8, "bat", 88, 68, 25, 86, S1, H2, 0, true),
      P("Zane Mokoena", 99, "bat", 75, 92, 40, 80, S4, H1, 1),
      P("Harvey Quill", 1, "wk", 74, 70, 5, 92, S1, H4, 1),
      P("Ishaan Roy", 17, "allr", 72, 76, 72, 80, S2, H1, 0),
      P("Marcus Hale", 36, "allr", 58, 82, 76, 74, S3, H2, 2),
      P("Yusuf Karim", 77, "spin", 35, 40, 84, 64, S3, H1, 2),
      P("Aiden Frost", 140, "pace", 28, 55, 88, 70, S5, H4, 0),
      P("Kofi Asante", 31, "pace", 25, 62, 85, 72, S4, H1, 1),
      P("Leo Marchetti", 50, "pace", 18, 35, 81, 58, S1, H2, 1, true),
    ],
  },
];

export const bowlerList = (team: Team) => team.players.map((p, i) => ({ p, i })).filter((x) => x.p.role === "pace" || x.p.role === "spin" || x.p.role === "allr").map((x) => x.i);
export const isSpinner = (p: PlayerInfo) => p.role === "spin" || (p.role === "allr" && p.num === 27);
export const arsenal = (p: PlayerInfo): DeliveryDef[] => (isSpinner(p) ? (p.lefty ? SPIN_LEG : p.num === 55 ? SPIN_LEG : SPIN_OFF) : PACE);
export const maxOversPer = (o: Overs) => (o === 2 ? 1 : o === 20 ? 4 : 2);
export const powerplayOvers = (o: Overs) => (o === 2 ? 1 : o === 5 ? 2 : o === 10 ? 3 : 6);
export const bouncerLimit = (o: Overs) => (o === 20 ? 2 : 1);

export function newInnings(team: number): Innings {
  const bowlingTeam = TEAMS[1 - team];
  return {
    team, runs: 0, wickets: 0, balls: 0,
    extras: { wd: 0, nb: 0, b: 0, lb: 0 },
    bat: TEAMS[team].players.map((_, i) => ({ runs: 0, balls: 0, fours: 0, sixes: 0, out: null, batted: i < 2 })),
    bowl: bowlingTeam.players.map(() => ({ balls: 0, maidens: 0, runs: 0, wickets: 0, overRuns: 0, stamina: 100 })),
    striker: 0, nonStriker: 1, nextIn: 2,
    bowler: bowlingTeam.players.findIndex((p) => p.role === "pace"), lastBowler: -1,
    log: [], fow: [], overRuns: [], wagon: [], marks: [],
    confidence: TEAMS[team].players.map(() => 35),
    reviews: { bat: 1, field: 1 },
  };
}

export const overStr = (balls: number) => `${Math.floor(balls / 6)}.${balls % 6}`;

export function pickBowler(inn: Innings, overs: Overs, pitch: PitchType = "flat"): number {
  const team = TEAMS[1 - inn.team];
  const max = maxOversPer(overs) * 6;
  const over = Math.floor(inn.balls / 6);
  // read the surface: dry pitches bring spin on early, green ones keep the quicks going
  const dry = pitch === "turner" || pitch === "worn";
  const want = pitch === "green" || over >= overs - 2 || (over < powerplayOvers(overs) && !(dry && over > 0)) ? "pace" : "spin";
  const list = bowlerList(team).filter((i) => i !== inn.lastBowler && inn.bowl[i].balls < max);
  list.sort((a, b) => score(b) - score(a));
  function score(i: number) {
    const p = team.players[i];
    return p.bowl + (p.role === want ? 14 : 0) + inn.bowl[i].stamina * 0.1 - inn.bowl[i].balls * 0.3;
  }
  return list[0] ?? bowlerList(team).find((i) => i !== inn.lastBowler)!;
}

/* ---------------- fielding ---------------- */
export type XZ = { x: number; z: number };
const F = (a: number[][]): XZ[] => a.map(([x, z]) => ({ x, z }));
/** Positions for a right-hander (+x = off side, striker at z=+10). */
export const PRESETS_FIELD: Record<string, XZ[]> = {
  "Powerplay Ring": F([[3.4, 17.5], [23, 9.5], [20, -3], [10, -19], [-10, -19], [-21, -2], [-23, 9.5], [27, 47], [-27, 47]]),
  "Attacking Slips": F([[2.6, 17.8], [3.9, 17.4], [5.3, 16.8], [9.5, 14], [22, 8], [18, -5], [9, -18], [-9, -18], [-30, 46]]),
  "Bouncer Trap": F([[3.2, 17.6], [10, 14], [23, 8], [10, -20], [-8, -20], [-23, 52], [-52, 16], [-44, -18], [32, 46]]),
  "Spin Close-In": F([[1.5, 12.2], [-3.4, 8.2], [3.6, 7.6], [7.5, 12.5], [18, -2], [8, -18], [-8, -18], [-19, 0], [-52, 8]]),
  "Death Defensive": F([[22, -52], [-22, -52], [-48, -24], [-56, 12], [-28, 49], [34, 46], [50, -22], [55, 12], [21, -4]]),
  "Off Side Packed": F([[24, 9], [22, -4], [15, -15], [48, -28], [56, 8], [34, 46], [8, -20], [-12, -19], [-46, -26]]),
  "Leg Side Packed": F([[-24, 9], [-21, -3], [-14, -15], [-49, -26], [-56, 10], [-30, 47], [-9, -20], [12, -19], [24, 6]]),
};

export const outsideCircle = (p: XZ) => Math.hypot(p.x, p.z - clamp(p.z, -10, 10)) > 27.4;

export function validateField(field: XZ[], powerplay: boolean, lefty: boolean, t20Like: boolean): string | null {
  const out = field.filter(outsideCircle).length;
  const max = powerplay ? 2 : 5;
  if (t20Like && out > max) return `${out} fielders outside the circle (max ${max}${powerplay ? " in the Powerplay" : ""})`;
  const legBehind = field.filter((f) => (lefty ? f.x : -f.x) > 0 && f.z > 8.84).length;
  if (legBehind > 2) return `${legBehind} fielders behind square on the leg side (max 2)`;
  if (field.some((f) => Math.hypot(f.x, f.z) > 61)) return "A fielder is outside the boundary";
  if (field.some((f) => Math.abs(f.x) < 1.6 && Math.abs(f.z) < 11)) return "A fielder is standing on the pitch";
  return null;
}

/* ---------------- AI ---------------- */
export interface AiBowlCtx { bowler: PlayerInfo; spinner: boolean; confidence: number; over: number; overs: number; bouncersThisOver: number; limit: number; r: () => number; wagonLegBias: number; wear: number }
export function aiDelivery(c: AiBowlCtx): { def: DeliveryDef; x: number; z: number; effort: number } {
  const list = arsenal(c.bowler);
  const death = c.over >= c.overs - 2;
  const weights = list.map((d) => {
    let w = 1;
    if (d.id === "seam" || d.id === "offbreak" || d.id === "legbreak") w = 3.4;
    if (d.id === "bouncer") w = c.bouncersThisOver < c.limit ? 0.7 : 0;
    if (death && (d.id === "yorker" || d.id === "slowyork" || d.id === "knuckle")) w = 2.6;
    if (d.id === "reverse") w = c.wear > 0.45 ? 1.6 : 0;
    if (d.id === "dipper") w = 0.25;
    return w;
  });
  let pick = c.r() * weights.reduce((a, b) => a + b, 0), i = 0;
  while (pick > weights[i] && i < list.length - 1) pick -= weights[i++];
  const def = list[i];
  const spray = (100 - c.bowler.bowl) / 100;
  // attack the stumps / outside off, and cover the batter's hot side
  let x = (c.r() < 0.7 ? 0.12 : -0.05) + (c.wagonLegBias > 0.55 ? 0.18 : 0) + (c.r() - 0.5) * (0.3 + spray);
  const z = def.z + (c.r() - 0.5) * (0.8 + spray * 2.2);
  if (def.id === "yorker" || def.id === "slowyork") x *= 0.5;
  return { def, x, z, effort: 0.55 + c.r() * 0.45 };
}

export interface AiBatCtx { player: PlayerInfo; height: number; line: number; lengthZ: number; need: number; aggression: number; spin: boolean; r: () => number; confidence: number; field: XZ[] }
export function aiShot(c: AiBatCtx): { shot: ShotId; intent: Intent; timing: number; foot: "front" | "back" } {
  const { height: h, line: x, lengthZ: z, r } = c;
  const s = c.player.lefty ? -1 : 1;
  const lx = x * s; // + = off side
  if (lx > 0.75 || h > 1.95) return { shot: h > 1.75 ? "duck" : "leave", intent: "defend", timing: 0, foot: "back" };
  const attack = r() < c.aggression;
  const short = h > 0.95 || z > 8, full = z < 4.5;
  let opts: ShotId[];
  if (short) {
    if (lx > 0.25) opts = h > 1.45 ? ["uppercut", "punch"] : ["cut", "cut", "punch", "latecut"];
    else opts = h > 1.4 ? ["hook", "duck"] : ["pull", "pull", "punch", "bglance"];
  } else if (full) {
    if (lx > 0.3) opts = ["coverdrive", "coverdrive", "xcover", "offdrive"];
    else if (lx < -0.14) opts = ["flick", "flick", "ondrive", "glance"];
    else opts = ["sdrive", "offdrive", "ondrive", "flick"];
    if (attack) opts = opts.concat(lx > 0.25 ? ["insideout"] : ["loft", "loft"]);
    if (z < 2.2 && attack) opts = ["heli", "scoop", "sdrive"];
  } else {
    opts = lx > 0.2 ? ["punch", "coverdrive", "cut"] : ["flick", "sdrive", "bdef", "glance"];
    if (attack) opts = lx > 0.2 ? ["insideout", "xcover", "cut"] : ["loft", "pull", "flick"];
  }
  if (c.spin && h < 0.75 && r() < 0.3) opts = attack ? ["slogsweep", "sweep", "reverse"] : ["sweep", "paddle"];
  // prefer gaps: score each option by distance to the nearest fielder along its azimuth
  const gap = (id: ShotId) => {
    const a = (SHOTS[id].az * Math.PI) / 180;
    const dx = Math.sin(a) * s, dz = -Math.cos(a);
    let best = 1;
    for (const f of c.field) {
      const vx = f.x, vz = f.z - 9;
      const d = Math.hypot(vx, vz) || 1;
      best = Math.min(best, 1 - (vx * dx + vz * dz) / d);
    }
    return best;
  };
  const scored = opts.map((id) => ({ id, v: gap(id) * 2 + r() }));
  scored.sort((a, b) => b.v - a.v);
  let shot = scored[0].id;
  let intent: Intent = attack ? (SHOTS[shot].el > 20 ? "loft" : "normal") : "ground";
  if (!attack && r() < (c.need > 10 ? 0.02 : 0.22) && lx < 0.4) { shot = short ? "bdef" : "fdef"; intent = "defend"; }
  // human imperfection: timing spread shrinks with skill and confidence
  const sigma = 0.02 + ((100 - c.player.bat) / 100) * 0.075 + ((100 - c.confidence) / 100) * 0.02;
  const g = (r() + r() + r() - 1.5) / 1.5;
  return { shot, intent, timing: g * sigma * 2.2, foot: SHOTS[shot].foot };
}
