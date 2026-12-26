import { useRef, useState } from "react";
import type { Engine } from "../game/engine";
import type { Innings, UIState } from "../game/types";
import { TEAMS, overStr, PRESETS_FIELD, outsideCircle } from "../game/sim/match";

const sr = (r: number, b: number) => (b ? ((r / b) * 100).toFixed(1) : "–");

export function Scorecard({ inn }: { inn: Innings }) {
  const bt = TEAMS[inn.team], ft = TEAMS[1 - inn.team];
  const ex = inn.extras.wd + inn.extras.nb + inn.extras.b + inn.extras.lb;
  return (
    <div className="space-y-3">
      <div className="flex items-end justify-between border-b-4 pb-1" style={{ borderColor: "var(--sun)" }}>
        <span className="disp text-xl">{bt.name.toUpperCase()}</span>
        <span className="disp num text-2xl" style={{ color: "var(--sun)" }}>{inn.runs}/{inn.wickets} <small className="text-sm text-white/70">({overStr(inn.balls)})</small></span>
      </div>
      <table className="num w-full text-sm">
        <thead className="text-left text-[11px] tracking-widest text-white/50"><tr><th>BATTER</th><th /><th className="text-right">R</th><th className="text-right">B</th><th className="text-right">4s</th><th className="text-right">6s</th><th className="text-right">SR</th></tr></thead>
        <tbody>
          {inn.bat.map((b, i) => b.batted && (
            <tr key={i} className="border-t border-white/10">
              <td className="py-0.5 font-bold">{bt.players[i].name}{!b.out && " *"}</td>
              <td className="text-white/60">{b.out ?? "not out"}</td>
              <td className="text-right font-black">{b.runs}</td><td className="text-right">{b.balls}</td><td className="text-right">{b.fours}</td><td className="text-right">{b.sixes}</td><td className="text-right">{sr(b.runs, b.balls)}</td>
            </tr>
          ))}
          <tr className="border-t border-white/20"><td colSpan={2} className="text-white/60">Extras (wd {inn.extras.wd}, nb {inn.extras.nb}, b {inn.extras.b}, lb {inn.extras.lb})</td><td className="text-right font-black">{ex}</td></tr>
        </tbody>
      </table>
      <table className="num w-full text-sm">
        <thead className="text-left text-[11px] tracking-widest text-white/50"><tr><th>BOWLER</th><th className="text-right">O</th><th className="text-right">M</th><th className="text-right">R</th><th className="text-right">W</th><th className="text-right">ECON</th></tr></thead>
        <tbody>
          {inn.bowl.map((b, i) => (b.balls > 0 || b.runs > 0) && (
            <tr key={i} className="border-t border-white/10">
              <td className="py-0.5 font-bold">{ft.players[i].name}</td><td className="text-right">{overStr(b.balls)}</td><td className="text-right">{b.maidens}</td><td className="text-right">{b.runs}</td><td className="text-right font-black">{b.wickets}</td><td className="text-right">{b.balls ? ((b.runs / b.balls) * 6).toFixed(2) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {inn.fow.length > 0 && <p className="text-xs text-white/70"><b className="text-white">Fall of wickets:</b> {inn.fow.map((f) => `${f.wicket}-${f.runs} (${f.name}, ${overStr(f.balls)})`).join(" · ")}</p>}
    </div>
  );
}

export function Charts({ innings, overs }: { innings: Innings[]; overs: number }) {
  const max = Math.max(8, ...innings.flatMap((i) => i.overRuns.map((x) => x ?? 0)));
  const total = Math.max(10, ...innings.map((i) => i.runs));
  const cols = ["#ff6a4d", "#14c2b4"];
  const last = innings[innings.length - 1];
  return (
    <div className="grid grid-cols-2 gap-3 text-[11px] tracking-widest text-white/60 lg:grid-cols-4">
      <figure>
        <figcaption>MANHATTAN</figcaption>
        <svg viewBox="0 0 200 120" className="w-full bg-black/25">
          {innings.map((inn, k) => Array.from({ length: overs }, (_, o) => {
            const h = ((inn.overRuns[o] ?? 0) / max) * 108;
            const w = 196 / overs / 2.4;
            return <rect key={`${k}-${o}`} x={4 + (o * 192) / overs + k * w} y={116 - h} width={w * 0.92} height={h} fill={cols[inn.team]} />;
          }))}
        </svg>
      </figure>
      <figure>
        <figcaption>WORM</figcaption>
        <svg viewBox="0 0 200 120" className="w-full bg-black/25">
          {innings.map((inn, k) => {
            let sum = 0;
            const pts = [[4, 116], ...Array.from(inn.overRuns, (r, o) => { sum += r ?? 0; return [4 + ((o + 1) * 192) / overs, 116 - (sum / total) * 108]; })];
            return <polyline key={k} points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={cols[inn.team]} strokeWidth="3" />;
          })}
        </svg>
      </figure>
      <figure>
        <figcaption>PITCH MAP</figcaption>
        <svg viewBox="-60 -5 120 130" className="w-full bg-black/25">
          <rect x="-30" y="0" width="60" height="120" fill="#c9a06a" />
          {[[0, 4, "#ffffff22"], [4, 8, "#14c2b444"], [8, 12, "#ff6a4d33"]].map(([a, b, c]) => <rect key={String(a)} x="-30" y={120 - (b as number) * 10} width="60" height={((b as number) - (a as number)) * 10} fill={c as string} />)}
          <line x1="-30" x2="30" y1="108" y2="108" stroke="#fff" />
          {[-2.6, 0, 2.6].map((x) => <circle key={x} cx={x} cy="120" r="1.3" fill="#fff" />)}
          {last.marks.map((m, i) => <circle key={i} cx={-m.x * 20} cy={120 - (10.06 - m.z) * 10} r="2.6" fill={m.wicket ? "#ff2e4d" : m.runs >= 4 ? "#ffc24d" : m.runs ? "#fff" : "#1b2150"} stroke="#17132e" />)}
        </svg>
      </figure>
      <figure>
        <figcaption>WAGON WHEEL</figcaption>
        <Wagon inn={last} />
      </figure>
    </div>
  );
}

export function Wagon({ inn }: { inn: Innings }) {
  return (
    <svg viewBox="-68 -68 136 136" className="w-full bg-black/25">
      <circle r="62" fill="#2f8a45" stroke="#fff" strokeWidth="1.5" />
      <rect x="-1.8" y="-11" width="3.6" height="22" fill="#d8b376" />
      {/* screen orientation matches the broadcast view: off side of a right-hander on the left */}
      {inn.wagon.map((w, i) => <line key={i} x1="0" y1="-9" x2={-w.x * Math.min(1, 62 / (Math.hypot(w.x, w.z) || 1))} y2={-w.z * Math.min(1, 62 / (Math.hypot(w.x, w.z) || 1))} stroke={w.runs >= 6 ? "#ff6a4d" : w.runs >= 4 ? "#ffc24d" : w.runs ? "#fff" : "#1b2150"} strokeWidth={w.runs >= 4 ? 1.8 : 1} />)}
    </svg>
  );
}

export function FieldEditor({ ui, engine }: { ui: UIState; engine: Engine }) {
  const ref = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const point = (e: React.PointerEvent) => {
    const svg = ref.current!;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse());
    return { x: -p.x, z: -p.y };
  };
  const editable = !ui.userBatting && ui.phase === "ready";
  return (
    <div className="flex flex-col gap-3 md:flex-row">
      <svg ref={ref} viewBox="-68 -68 136 136" className="w-full max-w-[520px] touch-none" style={{ pointerEvents: "auto" }}
        onPointerMove={(e) => { if (drag !== null) { const p = point(e); engine.moveFielder(drag, p.x, p.z); } }}
        onPointerUp={() => setDrag(null)} onPointerLeave={() => setDrag(null)}>
        <circle r="62" fill="#2f8a45" stroke="#fff" strokeWidth="1.2" />
        <path d="M -27.4 -10 A 27.4 27.4 0 0 1 27.4 -10 L 27.4 10 A 27.4 27.4 0 0 1 -27.4 10 Z" fill="none" stroke="#fff" strokeDasharray="2.5 2.5" />
        <rect x="-1.6" y="-11.4" width="3.2" height="22.8" fill="#d8b376" />
        <circle cx="0" cy="-12.5" r="1.8" fill="#ffc24d" />
        <rect x="-1.8" y={ui.keeperUp ? -14 : -19} width="3.6" height="3" fill="#14c2b4" stroke="#17132e" />
        {ui.field.map((f, i) => (
          <g key={i} transform={`translate(${-f.x} ${-f.z})`} style={{ cursor: editable ? "grab" : "default" }} onPointerDown={() => { if (editable) { engine.sound.click(); setDrag(i); } }}>
            <circle r="3.4" fill={outsideCircle(f) ? "#ff6a4d" : "#fff8ea"} stroke="#17132e" strokeWidth="1" />
            <text textAnchor="middle" y="1.4" fontSize="3.8" fontWeight="900" fill="#17132e">{i + 1}</text>
          </g>
        ))}
        <text x="0" y="-57" textAnchor="middle" fontSize="4" fill="#fff" opacity=".7">BEHIND THE BATTER</text>
      </svg>
      <div className="flex min-w-48 flex-col gap-1.5">
        {Object.keys(PRESETS_FIELD).map((n) => (
          <button key={n} disabled={!editable} onClick={() => engine.setFieldPreset(n)} className="btn px-3 py-1 text-left font-bold" style={{ background: ui.fieldPreset === n ? "var(--sun)" : "var(--navy)", color: ui.fieldPreset === n ? "var(--ink)" : "var(--paper)" }}>{n}</button>
        ))}
        <button disabled={!editable} onClick={() => engine.toggleKeeper()} className="btn mt-2 px-3 py-1 font-bold" style={{ background: "var(--teal)", color: "var(--ink)" }}>Keeper: {ui.keeperUp ? "UP to the stumps" : "BACK"}</button>
        <p className="mt-2 text-sm font-bold" style={{ color: ui.fieldError ? "var(--coral)" : "var(--teal)" }}>{ui.fieldError ? `⚠ ${ui.fieldError}` : "✓ Legal field"}</p>
        {!editable && <p className="text-xs text-white/60">The AI captain sets the field while you bat.</p>}
      </div>
    </div>
  );
}
