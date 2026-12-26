/** All sound synthesised with Web Audio. No crowd. */
import type { Zone } from "./types";

export class Sound {
  ctx: AudioContext | null = null;
  private out!: GainNode;
  private noise!: AudioBuffer;
  private breeze: GainNode | null = null;
  muted = false;

  unlock() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
    } catch {
      return;
    }
    const c = this.ctx;
    this.out = c.createGain();
    this.out.gain.value = 0.75;
    const comp = c.createDynamicsCompressor();
    this.out.connect(comp).connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    let s = 1;
    for (let i = 0; i < d.length; i++) { s = (s * 16807) % 2147483647; d[i] = (s / 2147483647) * 2 - 1; }
  }
  private tone(f: number, dur: number, gain: number, type: OscillatorType = "sine", to = f, delay = 0) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  private burst(f: number, q: number, dur: number, gain: number, type: BiquadFilterType = "bandpass", to = f, delay = 0, attack = 0.002) {
    const c = this.ctx;
    if (!c || this.muted) return;
    const t = c.currentTime + delay;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(f, t);
    fl.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(this.out);
    s.start(t, (f % 997) / 1000);
    s.stop(t + dur + 0.02);
  }
  /** Willow on leather, voiced by contact zone and power (0..1). */
  bat(zone: Zone, power: number) {
    const p = 0.35 + power * 0.65;
    if (zone === "sweet") {
      this.burst(2400, 1.2, 0.045, 1.2 * p, "bandpass", 1500);
      this.tone(520, 0.11, 0.7 * p, "triangle", 320);
      this.tone(176, 0.16, 0.6 * p, "sine", 110);
      this.burst(5200, 0.7, 0.02, 0.5 * p, "highpass");
    } else if (zone === "middle") {
      this.burst(1900, 1.4, 0.05, 0.9 * p, "bandpass", 1100);
      this.tone(390, 0.09, 0.5 * p, "triangle", 240);
    } else if (zone === "inside-edge" || zone === "outside-edge") {
      this.burst(4600, 5, 0.028, 0.55, "bandpass", 3600);
      this.tone(1500, 0.03, 0.16, "square", 900);
    } else {
      // splice, shoulder, toe: dull and dead
      this.burst(700, 2, 0.07, 0.8 * p, "lowpass", 300);
      this.tone(210, 0.1, 0.45, "sine", 120);
    }
  }
  pad() { this.burst(420, 1, 0.09, 0.8, "lowpass", 180); this.tone(120, 0.09, 0.4, "sine", 70); }
  bounce(hard: number, speed: number) {
    const k = Math.min(1, speed / 9);
    this.tone(90 + hard * 120, 0.09, 0.55 * k, "sine", 55);
    this.burst(500 + hard * 1300, 1, 0.05, 0.4 * k, "bandpass", 300);
  }
  whoosh(speed: number) { if (speed > 33) this.burst(900, 2.5, 0.35, (speed - 33) * 0.028, "bandpass", 2600, 0, 0.2); }
  swish() { this.burst(600, 1.5, 0.16, 0.22, "bandpass", 2200, 0, 0.07); }
  stumps() {
    for (let i = 0; i < 5; i++) {
      this.burst(1100 + i * 330, 6, 0.09, 0.8, "bandpass", 700, i * 0.022);
      this.tone(240 + i * 71, 0.12, 0.35, "triangle", 150, i * 0.028);
    }
    for (const f of [1760, 2637, 3520]) this.tone(f, 0.7, 0.12, "sine", f * 0.985, 0.02);
  }
  step(vol = 0.12) { this.burst(1500, 0.8, 0.05, vol, "bandpass", 700); }
  slide() { this.burst(900, 0.6, 0.7, 0.35, "bandpass", 250, 0, 0.08); }
  glove() { this.burst(1300, 1.5, 0.05, 0.75, "lowpass", 500); this.tone(160, 0.07, 0.3, "sine", 90); }
  click() { this.tone(1250, 0.035, 0.12, "square", 900); }
  chime(kind: "good" | "bad" | "drs") {
    const notes = kind === "good" ? [659, 831, 988, 1319] : kind === "bad" ? [392, 311, 233] : [740, 988];
    notes.forEach((f, i) => this.tone(f, 0.28, 0.14, "triangle", f, i * 0.09));
  }
  sonar() { this.tone(1180, 0.5, 0.2, "sine", 1150); this.tone(1180, 0.3, 0.07, "sine", 1150, 0.16); }
  firework() { this.burst(300, 0.6, 0.6, 0.45, "lowpass", 90); this.burst(3000, 0.8, 0.5, 0.12, "highpass", 6000, 0.08); }
  setBreeze(on: boolean) {
    const c = this.ctx;
    if (!c) return;
    if (!this.breeze) {
      const s = c.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const f = c.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 380;
      const lfo = c.createOscillator(), lg = c.createGain();
      lfo.frequency.value = 0.13;
      lg.gain.value = 190;
      lfo.connect(lg).connect(f.frequency);
      this.breeze = c.createGain();
      this.breeze.gain.value = 0;
      s.connect(f).connect(this.breeze).connect(this.out);
      s.start();
      lfo.start();
    }
    this.breeze.gain.setTargetAtTime(on && !this.muted ? 0.045 : 0, c.currentTime, 0.5);
  }
}
