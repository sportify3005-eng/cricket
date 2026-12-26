import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Engine } from "./game/engine";
import { Hud, Callouts, DrsOverlay } from "./ui/Hud";
import { Menu, Toss, Break, Result, Modal } from "./ui/Screens";

declare global {
  interface Window { __game?: Engine }
}

export default function App() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let e: Engine | null = null;
    // let the boot card paint before the synchronous geometry build
    const id = window.setTimeout(() => {
      try {
        e = new Engine(canvas.current!);
        e.manual = new URLSearchParams(location.search).has("harness");
        e.start();
        e.tick(0);
        window.__game = e;
        setEngine(e);
      } catch (err) {
        console.error(err);
        setError(err instanceof Error ? err.message : String(err));
      }
    }, 30);
    const onError = (ev: ErrorEvent) => setError(ev.message);
    const onLost = (ev: Event) => { ev.preventDefault(); setError("The WebGL context was lost. Reload to continue."); };
    window.addEventListener("error", onError);
    const c = canvas.current;
    c?.addEventListener("webglcontextlost", onLost);
    return () => {
      clearTimeout(id);
      window.removeEventListener("error", onError);
      c?.removeEventListener("webglcontextlost", onLost);
      e?.dispose();
    };
  }, []);

  return (
    <main className="relative h-full w-full">
      <canvas ref={canvas} className="block h-full w-full touch-none" />
      {!engine && !error && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="disp animate-pulse text-3xl" style={{ color: "var(--sun)" }}>ROLLING THE PITCH…</div>
        </div>
      )}
      {error && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#17132ef2] p-6">
          <div className="plate max-w-lg p-6 text-center">
            <div className="disp text-2xl" style={{ color: "var(--coral)" }}>MATCH ABANDONED</div>
            <p className="my-3 text-sm">{error}</p>
            <p className="mb-4 text-xs text-white/60">This game needs a browser with WebGL 2 and hardware acceleration enabled.</p>
            <button className="btn disp px-6 py-2" style={{ background: "var(--teal)", color: "var(--ink)" }} onClick={() => location.reload()}>RELOAD</button>
          </div>
        </div>
      )}
      {engine && <Overlay engine={engine} />}
    </main>
  );
}

function Overlay({ engine }: { engine: Engine }) {
  const ui = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const playing = ui.phase !== "menu" && ui.phase !== "toss" && ui.phase !== "result" && ui.phase !== "break";
  return (
    <div className="hud pointer-events-none absolute inset-0">
      {ui.phase === "menu" && <Menu ui={ui} engine={engine} />}
      {ui.phase === "toss" && <Toss ui={ui} engine={engine} />}
      {playing && ui.innings.length > 0 && <Hud ui={ui} engine={engine} />}
      {ui.phase === "intro" && <button className="btn plate disp absolute right-6 bottom-20 px-4 py-2 text-sm" onClick={() => engine.skip()}>SKIP ▸ SPACE</button>}
      {ui.phase === "drs" && ui.drs && <DrsOverlay ui={ui} />}
      {ui.phase === "break" && <Break ui={ui} engine={engine} />}
      {ui.phase === "result" && <Result ui={ui} engine={engine} />}
      <Callouts ui={ui} />
      {ui.showPanel !== "none" && <Modal ui={ui} engine={engine} />}
    </div>
  );
}
