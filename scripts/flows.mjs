// match-flow captures: toss, walk-in, manual fielding, replay, umpire signals, innings break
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
const grab = async (l) => { await p.waitForTimeout(450); frames.push({ buf: await p.screenshot(), l }); };
await ev(() => { const e = window.__game; e.setSettings({}); e.startMatch(); e.debug.step(0.1); }); await grab("toss");
await ev(() => { const e = window.__game; e.ui.toss = { won: 0, choice: "bat" }; e.chooseToss("bat"); e.debug.step(1.2); }); await grab("walk-in");
await ev(() => { window.__game.debug.step(1.3); }); await grab("walk-in later");
await ev(() => { const d = window.__game.debug; d.match(false, {}); d.ball("seam", 0.3, 4.2); d.until("release"); window.__game.debug.step(0.1); });
await ev(() => { const e = window.__game; for (let i = 0; i < 200 && e.ui.phase !== "inplay"; i++) e.tick(1 / 120, false); e.debug.step(0.7); }); await grab("user fielding");
let info = await ev(() => { const e = window.__game; e.switchFielder(); for (let i = 0; i < 400 && !(e.ui.throwMeter >= 0); i++) { e.tick(1 / 60, false); if (e.ui.phase !== "inplay") break; } e.debug.step(0.05); return `${e.ui.phase} meter ${e.ui.throwMeter.toFixed(2)}`; }); await grab("throw meter: " + info);
info = await ev(() => { const d = window.__game.debug; d.match(true, {}); d.ball("seam", 0.2, 4.2); d.shot("loft", "loft"); d.until("hit"); const e = window.__game; for (let i = 0; i < 900 && e.ui.phase !== "dead"; i++) e.tick(1 / 60, false); e.debug.step(0.3); e.startReplay(); d.step(2.6, 30); return e.ui.phase; }); await grab("replay + tracker");
await ev(() => window.__game.skip());
for (const sig of ["six", "four", "out", "wide", "noball", "review"]) {
  await ev((sig) => { const e = window.__game; const u = e.umpires[0]; e.signal = sig; e.signalT = 0.6; e.debug.step(0.05); e.signal = sig; e.debug.cam([u.group.position.x + 1.2, 1.5, u.group.position.z + 4.2], [u.group.position.x, 1.3, u.group.position.z], 34); }, sig);
  await grab("umpire " + sig);
}
await ev(() => { const d = window.__game.debug; d.cam(null); d.match(true, {}); const e = window.__game; const i = e.ui.innings[0]; i.balls = 11; i.runs = 24; d.ball("seam", 0.2, 4.2); for (let k = 0; k < 900 && e.ui.phase !== "break"; k++) e.tick(1 / 60, false); d.step(0.05); }); await grab("innings break");
const q = await b.newPage({ viewport: { width: 1280, height: 200 } });
await q.setContent(frames.map((f) => `<div style="display:inline-block;position:relative;width:320px;height:180px"><img width=320 src="data:image/png;base64,${f.buf.toString("base64")}"><b style="position:absolute;left:4px;top:2px;color:#fff;background:#000b;font:12px sans-serif;line-height:16px">${f.l}</b></div>`).join(""));
await q.addStyleTag({ content: "body{margin:0;line-height:0;font-size:0}" });
await q.screenshot({ path: "shots/flows.png", fullPage: true });
console.log("errors", errors.slice(0, 4));
await b.close();
