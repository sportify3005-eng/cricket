// impact + unorthodox shot captures
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.setDefaultTimeout(150000);
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
await p.goto("file://" + process.cwd() + "/dist/index.html?harness");
await p.waitForFunction(() => window.__game);
const ev = (f, a) => p.evaluate(f, a);
const frames = [];
const hud = (v) => ev((v) => (document.querySelector("main > div.pointer-events-none").style.visibility = v), v);
const grab = async (l) => frames.push({ buf: await p.screenshot(), l });
const cam = (c, l, f) => ev(([c, l, f]) => window.__game.debug.cam(c, l, f), [c, l, f]);
// bowled: swing and miss a yorker
for (const [t, label] of [[0.04, "bails launch"], [0.16, "stumps flying"], [0.55, "aftermath"]]) {
  await ev((t) => { const d = window.__game.debug; d.cam(null); d.match(true, {}); d.ball("yorker", 0.0, 1.5); d.until("release"); const e = window.__game; for (let i = 0; i < 900 && !e.wickets[0].broken; i++) e.tick(1 / 240, false); d.step(t, 120); }, t);
  await hud("hidden"); await cam([1.7, 0.95, 8.1], [0, 0.55, 10.06], 34); await grab(label);
}
for (const [id, len, off] of [["switch", 4, 0], ["switch", 4, 0.3], ["scoop", 3.2, 0], ["paddle", 4, 0], ["duck", 10, 0], ["leave", 5, 0]]) {
  await ev(([id, len, off]) => { const d = window.__game.debug; d.cam(null); d.match(true, {}); d.ball(id === "duck" ? "bouncer" : "seam", id === "leave" ? 0.7 : 0.05, len); d.shot(id, "normal"); d.until("hit", 0.24); d.step(off + 0.001, 120); }, [id, len, off]);
  await cam([3.9, 1.7, 6.6], [0.0, 0.9, 8.95], 34); await grab(id + (off ? " follow" : " contact"));
}
await ev(() => { const d = window.__game.debug; d.cam(null); d.match(true, {}); window.__game.setCamera("batter"); d.ball("seam", 0.2, 4.5); d.until("release"); d.step(0.12); });
await hud(""); await p.waitForTimeout(400); await grab("batter cam (ghost)");
await ev(() => { window.__game.setCamera("bowler"); window.__game.debug.step(0.1); }); await grab("bowler follow cam");
await ev(() => window.__game.setCamera("broadcast"));
const q = await b.newPage({ viewport: { width: 1280, height: 200 } });
await q.setContent(frames.map((f) => `<div style="display:inline-block;position:relative;width:426px;height:240px"><img width=426 src="data:image/png;base64,${f.buf.toString("base64")}"><b style="position:absolute;left:4px;top:2px;color:#fff;background:#000b;font:13px sans-serif;line-height:16px">${f.l}</b></div>`).join(""));
await q.addStyleTag({ content: "body{margin:0;line-height:0;font-size:0;width:1278px}" });
await q.screenshot({ path: "shots/impacts.png", fullPage: true });
console.log("errors", errors.slice(0, 4));
await b.close();
