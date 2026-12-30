import type { Engine } from "../game/engine";
import type { Overs, PitchType, TimeOfDay, UIState, ControlMode } from "../game/types";
import { PITCH_INFO } from "../game/world/ground";
import { TEAMS } from "../game/sim/match";
import { Scorecard, Charts, FieldEditor } from "./Panels";

type P = { ui: UIState; engine: Engine };

function Choice<T extends string | number>({ label, value, options, onPick }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void }) {
  return (
    <div>
      <div className="mb-1 text-[11px] font-black tracking-[.25em] text-white/60">{label}</div>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([v, n]) => (
          <button key={String(v)} onClick={() => onPick(v)} className="btn px-3 py-1 text-sm font-black" style={{ background: v === value ? "var(--sun)" : "var(--navy)", color: v === value ? "var(--ink)" : "var(--paper)" }}>{n}</button>
        ))}
      </div>
    </div>
  );
}

export function Menu({ ui, engine }: P) {
  const s = ui.settings;
  return (
    <div className="scroll absolute inset-0 flex items-center" style={{ background: "linear-gradient(100deg, rgba(23,19,46,.94) 0 34%, rgba(23,19,46,.55) 52%, transparent 70%)" }}>
      <div className="rise max-h-full w-full max-w-xl space-y-3 overflow-auto p-6 md:pl-12">
        <div>
          <div className="disp text-sm" style={{ color: "var(--teal)" }}>SOLSTICE OVAL PRESENTS</div>
          <h1 className="disp text-6xl leading-[.9] md:text-7xl" style={{ textShadow: "5px 5px 0 var(--coral), 8px 8px 0 var(--ink)" }}>INKSWING<br />CRICKET</h1>
        </div>
        <Choice<Overs> label="FORMAT" value={s.overs} onPick={(overs) => engine.setSettings({ overs })} options={[[2, "2 · BLITZ"], [5, "5 OVERS"], [10, "10 OVERS"], [20, "T20"]]} />
        <Choice<PitchType> label="PITCH" value={s.pitch} onPick={(pitch) => engine.setSettings({ pitch })} options={(Object.keys(PITCH_INFO) as PitchType[]).map((k) => [k, PITCH_INFO[k].name])} />
        <div className="text-xs text-white/70">{PITCH_INFO[s.pitch].desc}</div>
        <Choice<TimeOfDay> label="TIME OF DAY" value={s.time} onPick={(time) => engine.setSettings({ time })} options={[["morning", "Morning"], ["afternoon", "Afternoon"], ["golden", "Golden Hour"], ["twilight", "Floodlights"]]} />
        <Choice<ControlMode> label="CONTROLS" value={s.mode} onPick={(mode) => engine.setSettings({ mode })} options={[["standard", "Standard"], ["pro", "Pro / Classic"]]} />
        <Choice<string> label="OPTIONS" value="" onPick={(k) => engine.setSettings(k === "b" ? { breeze: !s.breeze } : { ghostBatter: !s.ghostBatter })} options={[["b", `Breeze audio: ${s.breeze ? "on" : "off"}`], ["g", `Ghost batter on pro cam: ${s.ghostBatter ? "on" : "off"}`]]} />
        <div className="flex gap-3 pt-1">
          <button className="btn disp cut px-10 py-3 text-2xl" style={{ background: "var(--coral)" }} onClick={() => engine.startMatch()}>TAKE GUARD ▸</button>
          <button className="btn disp px-4 py-3 text-sm" style={{ background: "var(--navy)" }} onClick={() => engine.setPanel("help")}>HOW TO PLAY</button>
        </div>
      </div>
    </div>
  );
}

export function Toss({ ui, engine }: P) {
  const t = ui.toss!;
  const mine = t.won === ui.userTeam;
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[#17132e99]">
      <div className="plate rise w-[min(92vw,460px)] p-6 text-center">
        <div className="disp text-sm" style={{ color: "var(--teal)" }}>THE TOSS</div>
        <div className="mx-auto my-4 flex h-20 w-20 animate-bounce items-center justify-center rounded-full border-4 text-3xl" style={{ background: "var(--sun)", borderColor: "var(--ink)", color: "var(--ink)" }}>🏏</div>
        <p className="disp text-2xl">{TEAMS[t.won].name.toUpperCase()} WIN IT</p>
        {mine ? (
          <div className="mt-4 flex justify-center gap-3">
            <button className="btn disp px-8 py-2 text-xl" style={{ background: "var(--coral)" }} onClick={() => engine.chooseToss("bat")}>BAT</button>
            <button className="btn disp px-8 py-2 text-xl" style={{ background: "var(--teal)", color: "var(--ink)" }} onClick={() => engine.chooseToss("bowl")}>BOWL</button>
          </div>
        ) : (
          <>
            <p className="mt-2 text-white/70">and elect to {t.choice}. You will {t.choice === "bat" ? "bowl" : "bat"} first.</p>
            <button className="btn disp mt-4 px-8 py-2" style={{ background: "var(--coral)" }} onClick={() => engine.chooseToss(t.choice!)}>PLAY ▸</button>
          </>
        )}
      </div>
    </div>
  );
}

export function Break({ ui, engine }: P) {
  return (
    <div className="scroll absolute inset-0 bg-[#17132ee0] p-4">
      <div className="rise mx-auto max-w-4xl space-y-4">
        <h2 className="disp text-3xl">INNINGS BREAK · <span style={{ color: "var(--sun)" }}>TARGET {ui.target}</span></h2>
        <div className="plate p-4"><Scorecard inn={ui.innings[0]} /></div>
        <Charts innings={[ui.innings[0]]} overs={ui.settings.overs} />
        <button className="btn disp px-8 py-3 text-xl" style={{ background: "var(--coral)" }} onClick={() => engine.skip()}>START THE CHASE ▸</button>
      </div>
    </div>
  );
}

export function Result({ ui, engine }: P) {
  const r = ui.result!;
  return (
    <div className="scroll absolute inset-0 bg-[#17132ed0] p-4">
      <div className="rise mx-auto max-w-5xl space-y-4">
        <h2 className="disp text-4xl" style={{ color: "var(--sun)" }}>{r.text.toUpperCase()}</h2>
        <div className="plate flex items-center gap-4 px-4 py-2" style={{ background: "var(--coral)" }}>
          <span className="disp text-sm" style={{ color: "var(--ink)" }}>PLAYER OF THE MATCH</span>
          <span className="disp text-2xl">{r.potm.toUpperCase()}</span><span className="font-bold">{r.potmLine}</span>
        </div>
        <Charts innings={ui.innings} overs={ui.settings.overs} />
        <div className="grid gap-4 lg:grid-cols-2">{ui.innings.map((inn, i) => <div key={i} className="plate p-3"><Scorecard inn={inn} /></div>)}</div>
        <div className="flex gap-3 pb-6">
          <button className="btn disp px-8 py-3 text-xl" style={{ background: "var(--coral)" }} onClick={() => engine.startMatch()}>REMATCH ▸</button>
          <button className="btn disp px-6 py-3" style={{ background: "var(--navy)" }} onClick={() => engine.quitToMenu()}>MAIN MENU</button>
        </div>
      </div>
    </div>
  );
}

const HELP: [string, [string, string][]][] = [
  ["BATTING", [["Arrows / A D / mouse", "Aim where the ball should go (screen direction)"], ["Space or K / left click", "Normal shot"], ["J / middle click", "Defend"], ["I", "Grounded, precision"], ["L / right click", "Lofted"], ["E or W · Q or S", "Front foot · back foot (auto in Standard)"], ["V then a shot", "Advance down the track"], ["U N M", "Sweep · paddle · slog sweep"], ["O G", "Reverse sweep · switch hit"], ["Y T H", "Dilscoop · ramp · helicopter"], ["B X Z", "Soft hands · leave · duck"], ["1 2 3 (before run-up)", "Guard leg · middle · off"]]],
  ["RUNNING", [["R", "Run (press again to queue another)"], ["F", "Turn back"], ["Space", "Dive for the crease"]]],
  ["BOWLING", [["1-0", "Delivery"], ["Click / arrows", "Line and length"], ["Q E", "Effort"], ["X", "Over / around the wicket"], ["F", "Field editor"], ["Space, Space", "Run in, release in the green (red = no-ball)"]]],
  ["FIELDING (while bowling)", [["Q / LB", "Switch fielder"], ["Arrows + Shift / stick + RB", "Move and sprint"], ["Space / B", "Dive or slide"], ["J · K / A · X", "Throw to keeper end · bowler end (time the green for a direct hit)"]]],
  ["GENERAL", [["C", "Camera"], ["P", "Replay"], ["V", "DRS review"], ["Tab", "Scorecard"], ["Esc", "Pause"], ["` then \\", "Developer rig view · 0.25× slow motion"], ["Gamepad", "A normal · B defend · X grounded · Y loft · LB/RB feet · LT sweep · RT advance"]]],
];

export function Modal({ ui, engine }: P) {
  const p = ui.showPanel;
  return (
    <div className="scroll absolute inset-0 flex items-start justify-center bg-[#17132ecc] p-4" onPointerDown={(e) => e.target === e.currentTarget && engine.setPanel("none")}>
      <div className="plate rise my-auto w-full max-w-4xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="disp text-2xl" style={{ color: "var(--sun)" }}>{p === "card" ? "SCORECARD" : p === "field" ? "FIELD EDITOR" : p === "help" ? "HOW TO PLAY" : "PAUSED"}</span>
          <button className="btn px-3 py-1 font-black" style={{ background: "var(--coral)" }} onClick={() => engine.setPanel("none")}>CLOSE ✕</button>
        </div>
        {p === "card" && ui.innings.length > 0 && <div className="space-y-4">{ui.innings.map((inn, i) => <Scorecard key={i} inn={inn} />)}<Charts innings={ui.innings} overs={ui.settings.overs} /></div>}
        {p === "field" && <FieldEditor ui={ui} engine={engine} />}
        {(p === "help" || p === "pause") && (
          <div className="grid gap-4 md:grid-cols-2">
            {HELP.map(([h, rows]) => (
              <div key={h}>
                <div className="disp text-sm" style={{ color: "var(--teal)" }}>{h}</div>
                {rows.map(([k, v]) => <div key={k} className="flex gap-3 border-b border-white/10 py-0.5 text-sm"><b className="w-40 shrink-0">{k}</b><span className="text-white/70">{v}</span></div>)}
              </div>
            ))}
          </div>
        )}
        {p === "pause" && <button className="btn disp mt-4 px-6 py-2" style={{ background: "var(--navy)" }} onClick={() => engine.quitToMenu()}>QUIT TO MENU</button>}
      </div>
    </div>
  );
}
