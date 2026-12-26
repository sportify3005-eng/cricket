import { useEffect, useRef } from "react";
import type { Engine } from "../game/engine";
import type { UIState } from "../game/types";
import { TEAMS, overStr, arsenal, bowlerList, maxOversPer } from "../game/sim/match";

const Meter = ({ label, v, color }: { label: string; v: number; color: string }) => (
  <div className="flex items-center gap-2 text-[10px] font-black tracking-widest">
    <span className="w-20 text-white/60">{label}</span>
    <span className="relative h-2 w-28 overflow-hidden bg-black/50"><span className="absolute inset-y-0 left-0" style={{ width: `${v}%`, background: color }} /></span>
    <span className="num w-7 text-right">{Math.round(v)}</span>
  </div>
);

function ScoreBug({ ui }: { ui: UIState }) {
  const inn = ui.innings[ui.current];
  const bt = TEAMS[inn.team], ft = TEAMS[1 - inn.team];
  const balls = ui.settings.overs * 6;
  const crr = inn.balls ? ((inn.runs / inn.balls) * 6).toFixed(2) : "0.00";
  const need = ui.target ? ui.target - inn.runs : 0;
  const rrr = ui.target ? ((need / Math.max(1, balls - inn.balls)) * 6).toFixed(2) : null;
  const overIdx = Math.floor(Math.max(0, inn.balls - (inn.balls % 6 === 0 && inn.balls > 0 ? 1 : 0)) / 6);
  const pips = inn.log.filter((l) => l.over === overIdx).slice(-8);
  const bowler = ft.players[inn.bowler], bw = inn.bowl[inn.bowler];
  const chip = (i: number, on: boolean) => (
    <div className="flex items-center gap-2 px-3 py-0.5" style={{ background: on ? "var(--paper)" : "transparent", color: on ? "var(--ink)" : "var(--paper)" }}>
      <span className="w-2 text-[10px]">{on ? "▶" : ""}</span>
      <span className="w-32 truncate font-black uppercase">{bt.players[i].name}</span>
      <span className="num disp w-8 text-right text-lg">{inn.bat[i].runs}</span>
      <span className="num w-8 text-xs opacity-70">({inn.bat[i].balls})</span>
    </div>
  );
  return (
    <div className="absolute bottom-3 left-1/2 flex -translate-x-1/2 items-stretch gap-1 whitespace-nowrap" style={{ transformOrigin: "bottom center", scale: "min(1, 100vw / 980px)" }}>
      <div className="plate flex flex-col justify-center py-1">{chip(inn.striker, true)}{chip(inn.nonStriker, false)}</div>
      <div className="plate flex items-center gap-3 px-4" style={{ background: "var(--coral)" }}>
        <span className="disp text-lg" style={{ color: "var(--ink)" }}>{bt.short}</span>
        <span className="disp num text-4xl leading-none text-white" style={{ textShadow: "2px 2px 0 var(--ink)" }}>{inn.runs}-{inn.wickets}</span>
        <span className="num text-sm font-black leading-tight" style={{ color: "var(--ink)" }}>{overStr(inn.balls)}<br />/{ui.settings.overs}.0</span>
      </div>
      <div className="plate flex min-w-44 flex-col justify-center px-3 py-1 text-xs font-black">
        <div className="flex gap-3"><span>CRR {crr}</span>{rrr && <span style={{ color: "var(--sun)" }}>RRR {rrr}</span>}{ui.powerplay && <span className="px-1.5" style={{ background: "var(--teal)", color: "var(--ink)" }}>P-PLAY</span>}{ui.freeHit && <span className="px-1.5" style={{ background: "var(--sun)", color: "var(--ink)" }}>FREE HIT</span>}</div>
        <div className="text-white/70">{ui.target ? `TARGET ${ui.target} · NEED ${Math.max(0, need)} OFF ${Math.max(0, balls - inn.balls)}` : "FIRST INNINGS"}</div>
      </div>
      <div className="plate flex flex-col justify-center px-3 py-1">
        <div className="flex gap-2 text-sm font-black"><span className="uppercase">{bowler.name}</span><span className="num" style={{ color: "var(--sun)" }}>{bw.wickets}-{bw.runs}</span><span className="num text-white/60">{overStr(bw.balls)}</span></div>
        <div className="mt-0.5 flex gap-1">
          {(pips.length ? pips : [null]).map((p, i) => (
            <span key={i} className="num flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-black" style={{ background: !p ? "rgba(255,255,255,.12)" : p.wicket ? "#ff2e4d" : p.runs >= 6 ? "var(--coral)" : p.runs >= 4 ? "var(--sun)" : "var(--paper)", color: p?.wicket ? "#fff" : "var(--ink)" }}>{p?.label ?? ""}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** 360° radar with live ball trail, drawn from engine state every frame. */
function Radar({ engine }: { engine: Engine }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const trail: [number, number][] = [];
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c) return;
      const x = c.getContext("2d")!;
      const S = c.width, k = S / 136, mid = S / 2;
      const X = (wx: number) => mid - wx * k, Y = (wz: number) => mid - wz * k;
      x.clearRect(0, 0, S, S);
      x.fillStyle = "rgba(34,110,62,.92)"; x.beginPath(); x.arc(mid, mid, 62 * k, 0, 7); x.fill();
      x.strokeStyle = "#fff8ea"; x.lineWidth = 3; x.stroke();
      x.lineWidth = 1.5; x.setLineDash([5, 5]); x.beginPath(); x.arc(mid, mid, 29 * k, 0, 7); x.stroke(); x.setLineDash([]);
      x.fillStyle = "#d8b376"; x.fillRect(X(1.6), Y(11), 3.2 * k, 22 * k);
      const dot = (wx: number, wz: number, col: string, r = 4.5) => { x.fillStyle = col; x.strokeStyle = "#17132e"; x.lineWidth = 2; x.beginPath(); x.arc(X(wx), Y(wz), r, 0, 7); x.fill(); x.stroke(); };
      for (const f of engine.fielders) dot(f.pos.x, f.pos.z, "#5cc8ff");
      if (engine.keeper) dot(engine.keeper.group.position.x, engine.keeper.group.position.z, "#14c2b4");
      if (engine.striker) { dot(engine.striker.group.position.x, engine.striker.group.position.z, "#ff6a4d"); dot(engine.nonStriker.group.position.x, engine.nonStriker.group.position.z, "#ff6a4d"); }
      const b = engine.ball.p;
      const ph = engine.ui.phase;
      if ((ph === "flight" || ph === "inplay") && b.y > -1) { trail.push([b.x, b.z]); if (trail.length > 45) trail.shift(); }
      else if (ph === "ready") trail.length = 0;
      if (trail.length > 1) {
        x.strokeStyle = "#ffc24d"; x.lineWidth = 2.5; x.beginPath();
        trail.forEach(([a, z], i) => (i ? x.lineTo(X(a), Y(z)) : x.moveTo(X(a), Y(z))));
        x.stroke();
        const l = trail[trail.length - 1];
        dot(l[0], l[1], "#fff", 4);
      }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [engine]);
  return <canvas ref={ref} width={300} height={300} className="h-full w-full" />;
}

/** Footwork / aim / intent indicator, refreshed every frame from live input. */
function AimDial({ engine }: { engine: Engine }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c) return;
      const x = c.getContext("2d")!;
      const a = engine.aimState();
      x.clearRect(0, 0, 160, 160);
      x.fillStyle = "rgba(27,33,80,.92)"; x.strokeStyle = "#17132e"; x.lineWidth = 5;
      x.beginPath(); x.arc(80, 80, 72, 0, 7); x.fill(); x.stroke();
      x.strokeStyle = "rgba(255,248,234,.25)"; x.lineWidth = 2;
      for (let i = 0; i < 8; i++) { const t = (i * Math.PI) / 4; x.beginPath(); x.moveTo(80 + Math.cos(t) * 50, 80 + Math.sin(t) * 50); x.lineTo(80 + Math.cos(t) * 68, 80 + Math.sin(t) * 68); x.stroke(); }
      if (a.az !== null) {
        const r = (a.az * Math.PI) / 180, s = a.lefty ? -1 : 1;
        // broadcast orientation: straight is down-screen, off side of a right-hander is left
        const dx = -Math.sin(r) * s, dy = Math.cos(r);
        x.strokeStyle = "#ffc24d"; x.lineWidth = 9; x.beginPath(); x.moveTo(80, 80); x.lineTo(80 + dx * 62, 80 + dy * 62); x.stroke();
        x.fillStyle = "#ffc24d"; x.beginPath(); x.arc(80 + dx * 62, 80 + dy * 62, 10, 0, 7); x.fill();
      }
      x.textAlign = "center"; x.fillStyle = "#fff8ea"; x.font = "italic 900 17px Arial Black, sans-serif";
      x.fillText(a.foot === "auto" ? "AUTO FOOT" : a.foot === "front" ? "FRONT FOOT" : "BACK FOOT", 80, 72);
      x.fillStyle = "#14c2b4"; x.font = "900 14px Arial Narrow, sans-serif";
      x.fillText(a.intent === "loft" ? "LOFTED" : a.intent === "defend" ? "DEFENSIVE" : a.intent === "ground" ? "GROUNDED" : "NORMAL", 80, 96);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [engine]);
  return <canvas ref={ref} width={160} height={160} className="h-20 w-20" />;
}

function TimingGauge({ ui }: { ui: UIState }) {
  const t = ui.timing!;
  const pos = Math.max(2, Math.min(98, 50 + (t.ms / 180) * 50));
  const col = t.grade === "Perfect" ? "var(--teal)" : t.grade === "Good" ? "#9be15d" : t.grade === "Early" || t.grade === "Late" ? "var(--sun)" : "var(--coral)";
  return (
    <div className="plate rise w-72 px-3 py-2">
      <div className="flex justify-between"><span className="disp text-lg" style={{ color: col }}>{t.grade.toUpperCase()}</span><span className="num text-xs text-white/60">{t.ms > 0 ? "+" : ""}{t.ms} ms</span></div>
      <div className="relative my-1 h-3" style={{ background: "linear-gradient(90deg,#ff6a4d 0 12%,#ffc24d 12% 32%,#9be15d 32% 43%,#14c2b4 43% 57%,#9be15d 57% 68%,#ffc24d 68% 88%,#ff6a4d 88%)" }}>
        <span className="absolute -top-1 h-5 w-1.5 -translate-x-1/2 bg-white" style={{ left: `${pos}%`, boxShadow: "0 0 0 2px var(--ink)" }} />
      </div>
      <div className="flex justify-between text-[10px] font-black tracking-widest text-white/50"><span>EARLY</span><span className="text-white">{t.shot.toUpperCase()}{t.zone !== "miss" ? ` · ${t.zone.toUpperCase()}` : ""}</span><span>LATE</span></div>
    </div>
  );
}

function BowlPanel({ ui, engine }: { ui: UIState; engine: Engine }) {
  const inn = ui.innings[ui.current];
  const team = TEAMS[1 - inn.team];
  const list = arsenal(team.players[inn.bowler]);
  const d = ui.bowl.delivery;
  return (
    <div className="plate absolute top-16 left-3 w-60 p-2 text-sm" style={{ pointerEvents: "auto" }}>
      {inn.balls % 6 === 0 && (
        <select className="mb-2 w-full bg-black/40 p-1 font-bold" value={inn.bowler} onChange={(e) => engine.chooseBowler(+e.target.value)}>
          {bowlerList(team).map((i) => <option key={i} value={i} disabled={i === inn.lastBowler || inn.bowl[i].balls >= maxOversPer(ui.settings.overs) * 6}>{team.players[i].name} ({overStr(inn.bowl[i].balls)} ov)</option>)}
        </select>
      )}
      <div className="grid grid-cols-2 gap-1">
        {list.map((x, i) => (
          <button key={x.id} onClick={() => engine.setDelivery({ type: x.id })} className="btn px-1.5 py-0.5 text-left text-xs font-bold" style={{ background: d.type === x.id ? "var(--sun)" : "var(--navy)", color: d.type === x.id ? "var(--ink)" : "var(--paper)" }}>
            {i < 10 && <span className="mr-1 opacity-60">{(i + 1) % 10}</span>}{x.name}
          </button>
        ))}
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs font-black">EFFORT<input type="range" min={0} max={1} step={0.05} value={d.effort} onChange={(e) => engine.setDelivery({ effort: +e.target.value })} className="flex-1" /></label>
      <div className="mt-1 flex gap-1 text-xs">
        <button className="btn flex-1 py-1 font-bold" style={{ background: "var(--navy)" }} onClick={() => engine.setDelivery({ around: !d.around })}>{d.around ? "Around" : "Over"} wicket</button>
        <button className="btn flex-1 py-1 font-bold" style={{ background: "var(--navy)" }} onClick={() => engine.setPanel("field")}>Field (F)</button>
      </div>
      <label className="mt-1 flex items-center gap-2 text-xs font-black">CREASE<input type="range" min={-1} max={1} step={0.1} value={d.width ?? 0} onChange={(e) => engine.setDelivery({ width: +e.target.value })} className="flex-1" /></label>
      <label className="mt-1 flex items-center gap-2 text-xs font-black">SEAM<input type="range" min={-1} max={1} step={0.1} value={d.seamAngle ?? 0} onChange={(e) => engine.setDelivery({ seamAngle: +e.target.value })} className="flex-1" /></label>
      <button className="btn mt-1 w-full py-0.5 text-xs font-bold" style={{ background: engine.ribbonOn ? "var(--teal)" : "var(--navy)", color: engine.ribbonOn ? "var(--ink)" : "var(--paper)" }} onClick={() => engine.toggleRibbon()}>Trajectory ribbon {engine.ribbonOn ? "ON" : "OFF"}</button>
      <button className="btn disp mt-2 w-full py-1.5 text-base" style={{ background: "var(--coral)" }} onClick={() => engine.startRunUp()}>RUN IN ▸ SPACE</button>
      <p className="mt-1 text-[10px] leading-tight text-white/60">Click or drag the pitch (or arrow keys) to set line &amp; length. SPACE again to release in the green.</p>
    </div>
  );
}

export function Hud({ ui, engine }: { ui: UIState; engine: Engine }) {
  const inn = ui.innings[ui.current];
  const live = ui.phase === "ready" || ui.phase === "runup" || ui.phase === "flight";
  const conf = inn.confidence[inn.striker];
  const stam = inn.bowl[inn.bowler].stamina;
  return (
    <>
      <ScoreBug ui={ui} />
      <div className="absolute top-3 left-3 flex items-center gap-2">
        <span className="plate disp cut px-4 py-1 text-sm">SOLSTICE OVAL</span>
        {ui.speed > 0 && <span className="plate num disp px-3 py-1 text-sm" style={{ color: "var(--sun)" }}>{ui.speed} km/h</span>}
      </div>
      <div className="absolute top-3 right-3 flex flex-col items-end gap-2">
        <div className="flex gap-1">
          <button className="btn plate px-2 py-1 text-xs font-black" onClick={() => engine.setCamera(ui.camera === "broadcast" ? "batter" : ui.camera === "batter" ? "bowler" : "broadcast")}>🎥 {ui.camera === "broadcast" ? "TV CAM" : ui.camera === "batter" ? "BATTER CAM" : "BOWLER CAM"} (C)</button>
          <button className="btn plate px-2 py-1 text-xs font-black" onClick={() => engine.setPanel("card")}>CARD (Tab)</button>
          <button className="btn plate px-2 py-1 text-xs font-black" onClick={() => engine.setPanel("pause")}>❚❚</button>
        </div>
        <div className="plate space-y-1 px-2 py-1">
          <Meter label="CONFIDENCE" v={conf} color="var(--teal)" />
          <Meter label="BOWLER STAM" v={stam} color="var(--sun)" />
        </div>
      </div>
      <div className="absolute right-3 bottom-20 hidden h-36 w-36 md:block lg:h-44 lg:w-44"><Radar engine={engine} /></div>

      {ui.userBatting && live && (
        <div className="absolute bottom-20 left-3 flex flex-col gap-1.5">
          {ui.phase === "ready" && (
            <div className="flex gap-1">
              {[["LEG", -1], ["MIDDLE", 0], ["OFF", 1]].map(([n, g]) => (
                <button key={n} className="btn px-2 py-1 text-xs font-black" style={{ background: ui.guard === g ? "var(--sun)" : "var(--navy)", color: ui.guard === g ? "var(--ink)" : "var(--paper)" }} onClick={() => engine.setGuard(g as number)}>{n}</button>
              ))}
            </div>
          )}
          <AimDial engine={engine} />
          <div className="plate px-3 py-1.5 text-[11px] leading-relaxed">
            <div className="disp text-xs" style={{ color: "var(--sun)" }}>{ui.settings.mode === "standard" ? "STANDARD" : "PRO / CLASSIC"}{ui.special === "advance" ? " · ADVANCING" : ""}</div>
            <div><b>Arrows / mouse</b> aim · <b>Space/K</b> shot · <b>J</b> defend</div>
            <div><b>I</b> grounded · <b>L</b> loft · <b>E/Q</b> front/back foot</div>
            <div className="text-white/60">U sweep · O reverse · H heli · Y scoop · Esc all keys</div>
          </div>
        </div>
      )}
      {!ui.userBatting && ui.phase === "ready" && <BowlPanel ui={ui} engine={engine} />}
      {!ui.userBatting && ui.phase === "runup" && ui.bowl.meter >= 0 && (
        <div className="plate absolute top-1/2 right-6 h-64 w-9 -translate-y-1/2 p-1">
          <div className="relative h-full w-full bg-black/40">
            <span className="absolute inset-x-0" style={{ bottom: "76%", height: "12%", background: "var(--teal)" }} />
            <span className="absolute inset-x-0" style={{ bottom: "92%", height: "8%", background: "var(--coral)" }} />
            <span className="absolute inset-x-[-6px] h-1.5 bg-white" style={{ bottom: `${ui.bowl.meter * 100}%` }} />
          </div>
          <div className="disp absolute -bottom-6 -left-4 w-16 text-center text-xs">RELEASE</div>
        </div>
      )}

      {ui.timing && (ui.phase === "inplay" || ui.phase === "dead" || ui.phase === "flight") && ui.userBatting && <div className="absolute top-16 left-3"><TimingGauge ui={ui} /></div>}

      {ui.phase === "inplay" && ui.userBatting && inn && (
        <div className="absolute bottom-24 left-3 flex gap-2">
          <button className="btn disp px-4 py-2" style={{ background: "var(--teal)", color: "var(--ink)" }} onClick={() => engine.callRun()}>RUN (R)</button>
          <button className="btn disp px-3 py-2" style={{ background: "var(--coral)" }} onClick={() => engine.cancelRun()}>BACK (F)</button>
          <button className="btn disp px-3 py-2" style={{ background: "var(--navy)" }} onClick={() => engine.diveRun()}>DIVE (Space)</button>
          {ui.running && <span className="plate disp px-3 py-2">{ui.running.runs} RUN{ui.running.runs === 1 ? "" : "S"}</span>}
        </div>
      )}

      {ui.phase === "inplay" && !ui.userBatting && (
        <div className="absolute bottom-20 left-3 flex flex-col gap-1.5">
          {ui.throwMeter >= 0 && (
            <div className="plate w-64 p-2">
              <div className="disp text-xs" style={{ color: "var(--sun)" }}>THROW — J keeper end · K bowler end</div>
              <div className="relative mt-1 h-3 bg-black/50">
                <span className="absolute inset-y-0" style={{ left: "36%", width: "28%", background: "var(--teal)" }} />
                <span className="absolute -top-1 h-5 w-1.5 bg-white" style={{ left: `${ui.throwMeter * 100}%` }} />
              </div>
            </div>
          )}
          <div className="plate px-3 py-1 text-[11px]"><b>Q</b> switch · <b>Arrows</b> move · <b>Shift</b> sprint · <b>Space</b> dive/slide</div>
        </div>
      )}
      {ui.phase === "dead" && (
        <div className="absolute bottom-24 left-1/2 flex -translate-x-1/2 gap-2">
          <button className="btn disp px-4 py-1.5 text-sm" style={{ background: "var(--navy)" }} onClick={() => engine.startReplay()}>⟲ REPLAY (P)</button>
          {ui.canReview && <button className="btn disp animate-pulse px-4 py-1.5 text-sm" style={{ background: "var(--sun)", color: "var(--ink)" }} onClick={() => engine.review()}>REVIEW — DRS (V)</button>}
          <button className="btn disp px-4 py-1.5 text-sm" style={{ background: "var(--teal)", color: "var(--ink)" }} onClick={() => engine.skip()}>NEXT ▸</button>
        </div>
      )}
      {ui.phase === "replay" && (
        <>
          <div className="absolute inset-x-0 top-0 h-[7%] bg-black" /><div className="absolute inset-x-0 bottom-0 h-[7%] bg-black" />
          <div className="disp absolute top-[9%] left-6 px-4 py-1 text-xl" style={{ background: "var(--coral)" }}>● REPLAY</div>
          <button className="btn absolute right-6 bottom-[9%] bg-black/60 px-3 py-1 text-sm font-bold" onClick={() => engine.skip()}>Skip (Space)</button>
        </>
      )}
      {ui.banner && ui.phase === "ready" && <div className="plate disp rise absolute top-[14%] left-1/2 -translate-x-1/2 px-5 py-1 text-sm whitespace-nowrap">{ui.banner.toUpperCase()}</div>}
    </>
  );
}

export function Callouts({ ui }: { ui: UIState }) {
  return (
    <div className="absolute inset-x-0 top-[20%] flex flex-col items-center gap-1">
      {ui.callouts.map((c) => (
        <div key={c.id} className="slam text-center">
          <div className="disp cut px-10 text-5xl leading-tight md:text-7xl" style={{ background: c.tone === "gold" ? "var(--sun)" : c.tone === "red" ? "#f2304f" : c.tone === "teal" ? "var(--teal)" : "var(--paper)", color: c.tone === "red" ? "#fff" : "var(--ink)", textShadow: c.tone === "red" ? "4px 4px 0 var(--ink)" : "3px 3px 0 rgba(255,255,255,.6)" }}>{c.text}</div>
          {c.sub && <div className="disp inline-block px-5 py-0.5 text-sm" style={{ background: "var(--ink)" }}>{c.sub.toUpperCase()}</div>}
        </div>
      ))}
    </div>
  );
}

export function DrsOverlay({ ui }: { ui: UIState }) {
  const d = ui.drs!;
  const row = (k: string, v: string, show: boolean) => (
    <div className="flex items-center justify-between gap-6 border-b border-white/15 py-1">
      <span className="text-xs font-black tracking-widest text-white/60">{k}</span>
      <span className="disp px-3 text-sm" style={{ background: !show ? "rgba(255,255,255,.1)" : v === "UMPIRE'S CALL" ? "var(--sun)" : v === "HITTING" || v === "IN LINE" ? "#f2304f" : "var(--teal)", color: v === "UMPIRE'S CALL" ? "var(--ink)" : "#fff" }}>{show ? v : "• • •"}</span>
    </div>
  );
  return (
    <div className="absolute top-16 right-4 w-80 space-y-2">
      <div className="disp plate px-3 py-1 text-lg" style={{ background: "var(--coral)" }}>DECISION REVIEW <small className="text-xs">ON FIELD: {d.onField ? "OUT" : "NOT OUT"}</small></div>
      <div className="plate rise p-2">
        <div className="disp text-xs" style={{ color: "var(--teal)" }}>ULTRAEDGE</div>
        <svg viewBox="0 0 240 70" className="w-full bg-black/50">
          <polyline fill="none" stroke="#5cffd6" strokeWidth="1.5" points={d.wave.map((v, i) => `${i * 4},${35 - v * 30}`).join(" ")} />
          <line x1="124" x2="124" y1="0" y2="70" stroke="#fff" strokeDasharray="3 3" opacity=".6" />
        </svg>
        <div className="text-center text-xs font-black">{d.edge ? "SPIKE — BAT INVOLVED" : "NO BAT"}</div>
      </div>
      {d.kind === "lbw" && d.step >= 1 && (
        <div className="plate rise p-2">
          <div className="disp text-xs" style={{ color: "var(--teal)" }}>BALL TRACKING</div>
          {row("PITCHING", d.pitching === "OUTSIDE OFF" ? "OUTSIDE OFF" : d.pitching, true)}
          {row("IMPACT", d.impact, true)}
          {row("WICKETS", d.wickets, true)}
        </div>
      )}
      {d.step >= 2 && <div className="disp plate rise py-2 text-center text-3xl" style={{ background: d.out ? "#f2304f" : "var(--teal)" }}>{d.out ? "OUT" : "NOT OUT"}</div>}
    </div>
  );
}
