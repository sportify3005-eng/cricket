// motion strips: swing -> run cross-fade, and a full fielding chase from live play
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 640, height: 360 } });
p.setDefaultTimeout(150000);
await p.goto("file://" + process.cwd() + "/dist/index.html?harness");
await p.waitForFunction(() => window.__game);
const ev = (f, a) => p.evaluate(f, a);
async function sheet(name, frames) {
  const q = await b.newPage({ viewport: { width: 1280, height: 200 } });
  await q.setContent(frames.map((f) => `<div style="display:inline-block;position:relative;width:426px"><img width=426 src="data:image/png;base64,${f.buf.toString("base64")}"><b style="position:absolute;left:4px;top:2px;color:#fff;background:#000a;font:13px sans-serif">${f.l}</b></div>`).join(""));
  await q.addStyleTag({ content: "body{margin:0;line-height:0;font-size:0}" });
  await q.screenshot({ path: `shots/${name}.png`, fullPage: true });
  await q.close();
}
const hide = () => ev(() => (document.querySelector("main > div.pointer-events-none").style.visibility = "hidden"));
await ev(() => { const d = window.__game.debug; d.match(true, {}); d.ball("seam", 0.3, 4.2); d.shot("coverdrive", "ground"); d.until("hit"); d.step(0.5); window.__game.callRun(); });
await hide();
let frames = [];
for (let i = 0; i < 9; i++) {
  await ev((s) => window.__game.debug.step(s, 60), i < 3 ? 0.1 : 0.22);
  await ev(() => window.__game.debug.cam([7, 2.2, 3], [-0.5, 0.9, 7], 40));
  frames.push({ buf: await p.screenshot(), l: "run +" + i });
}
await sheet("run-strip", frames);
frames = [];
await ev(() => { const d = window.__game.debug; d.match(true, {}); d.ball("seam", 0.3, 4.2); d.shot("coverdrive", "ground"); d.until("hit"); });
for (let i = 0; i < 12; i++) {
  const s = await ev(() => {
    const e = window.__game; e.debug.step(0.3, 30);
    const f = e.fielders.find((f) => !["ready"].includes(f.state)) ?? e.fielders[0];
    e.debug.cam([f.pos.x * 0.85 - 4, 2.4, f.pos.z - 6], [f.pos.x, 0.8, f.pos.z], 36);
    return `${f.state} ball ${e.ball.p.toArray().map((v) => v.toFixed(0))} ${e.ui.phase}`;
  });
  frames.push({ buf: await p.screenshot(), l: s });
}
await sheet("chase-strip", frames);
console.log(await ev(() => window.__game.debug.info()));
await b.close();
