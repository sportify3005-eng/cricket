/** The bowling arsenal. */
export interface DeliveryDef {
  id: string; name: string; kind: "pace" | "spin";
  speed: [number, number]; // km/h at min/max effort
  swing: number; dip: number; turn: number; seam: number; kick: number; late: number;
  z: number; // default pitching point (metres short of the striker's stumps)
  full?: number; // full-toss height at the crease
  color: number;
}
const D = (id: string, name: string, kind: "pace" | "spin", speed: [number, number], o: Partial<DeliveryDef> = {}): DeliveryDef => ({
  id, name, kind, speed, swing: 0, dip: 0, turn: 0, seam: 0, kick: 0, late: -20, z: kind === "pace" ? 6.2 : 4.6, color: kind === "pace" ? 0x9fe8ff : 0xc99bff, ...o,
});

/** swing/turn signs are for a right-handed batter: + moves toward off (+x). */
export const PACE: DeliveryDef[] = [
  D("seam", "Seam Up", "pace", [128, 143], { seam: 0.12 }),
  D("inswing", "Inswinger", "pace", [126, 139], { swing: -3.6, z: 5, color: 0x7dffb0 }),
  D("outswing", "Outswinger", "pace", [126, 139], { swing: 3.6, z: 5.4, color: 0x7dffb0 }),
  D("reverse", "Reverse Swing", "pace", [134, 147], { swing: -5, late: -1, z: 3.6, color: 0xffd36a }),
  D("offcut", "Off Cutter", "pace", [116, 130], { turn: -0.85, z: 5.8 }),
  D("legcut", "Leg Cutter", "pace", [116, 130], { turn: 0.85, z: 5.8 }),
  D("cross", "Cross Seam", "pace", [125, 140], { kick: 0.04, seam: -0.22, z: 7.2 }),
  D("bouncer", "Bouncer", "pace", [132, 150], { z: 10.4, kick: 0.07, color: 0xff7a5c }),
  D("yorker", "Yorker", "pace", [134, 148], { z: 1.35, color: 0xffd36a }),
  D("slowyork", "Slow Yorker", "pace", [104, 116], { z: 1.4, dip: 1.5 }),
  D("knuckle", "Knuckle Slower", "pace", [96, 110], { dip: 2.4, z: 4.4, color: 0xffffff }),
  D("dipper", "Full Dipper", "pace", [108, 122], { dip: 5, z: 1.2, full: 0.28, color: 0xffd36a }),
];

export const SPIN_OFF: DeliveryDef[] = [
  D("offbreak", "Off Break", "spin", [80, 92], { turn: -1.6, swing: 1.2 }),
  D("arm", "Arm Ball", "spin", [86, 97], { swing: 1.4, turn: 0.15 }),
  D("top", "Top Spinner", "spin", [82, 94], { dip: 2.6, kick: 0.09, turn: -0.2 }),
  D("flight", "Flighted Loop", "spin", [68, 78], { turn: -1.7, dip: 1.8, swing: 1.4, z: 3.8, color: 0xffd36a }),
  D("dart", "Faster Dart", "spin", [94, 108], { turn: -0.5, z: 3 }),
  D("doosra", "Doosra", "spin", [80, 90], { turn: 1.4, color: 0xff7a5c }),
  D("carrom", "Carrom Ball", "spin", [84, 94], { turn: 1.1, kick: 0.03 }),
];
export const SPIN_LEG: DeliveryDef[] = [
  D("legbreak", "Leg Break", "spin", [78, 90], { turn: 1.8, swing: -1.2 }),
  D("slider", "Slider", "spin", [86, 97], { turn: 0.15, kick: -0.04 }),
  D("top", "Top Spinner", "spin", [82, 94], { dip: 2.6, kick: 0.09 }),
  D("flight", "Flighted Loop", "spin", [68, 78], { turn: 1.9, dip: 1.8, swing: -1.4, z: 3.8, color: 0xffd36a }),
  D("dart", "Faster Dart", "spin", [94, 108], { turn: 0.5, z: 3 }),
  D("googly", "Googly", "spin", [80, 90], { turn: -1.6, color: 0xff7a5c }),
  D("flipper", "Flipper", "spin", [88, 100], { kick: -0.08, z: 3.4 }),
];
