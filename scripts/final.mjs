// final regression sheet: broadcast, pro cam, worn pitch wear + bounce puff, all four times of day
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
p.setDefaultTimeout(150000);
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
await p.goto("file://" + process.cwd() + "/dist/index.html?harness");
await p.waitForFunction(() => window.__game);
const ev = (f, a) => p.evaluate(f, a);
const frames = [];
const grab = async (l) => { await p.waitForTimeout(400); frames.push({ buf: await p.screenshot(), l }); };
await ev(() => { const d = window.__game.debug; d.match(true, { pitch: "worn", time: "golden" }); d.step(0.5); }); await grab("broadcast / worn pitch");
await ev(() => { const d = window.__game.debug; d.ball("seam", 0.1, 5); d.until("release"); d.step(0.3, 120); }); await grab("ball in flight + pitch marker");
await ev(() => { const e = window.__game; for (let i = 0; i < 400; i++) { e.tick(1 / 240, false); if (e.ball.bounces > 0) break; } e.debug.step(0.06, 120); }); await grab("bounce puff");
await ev(() => { window.__game.setCamera("batter"); window.__game.debug.match(true, {}); window.__game.debug.step(0.5); }); await grab("batter pro cam");
await ev(() => window.__game.setCamera("broadcast"));
for (const t of ["morning", "twilight"]) { await ev((t) => { const d = window.__game.debug; d.match(true, { time: t, pitch: "green" }); d.ball("seam", 0.3, 4.2); d.shot("coverdrive", "normal"); d.until("hit"); d.step(0.35); }, t); await grab(t + " / green top, follow-through"); }
const q = await b.newPage({ viewport: { width: 1280, height: 200 } });
await q.setContent(frames.map((f) => `<div style="display:inline-block;position:relative;width:640px;height:360px"><img width=640 src="data:image/png;base64,${f.buf.toString("base64")}"><b style="position:absolute;left:250px;top:2px;color:#fff;background:#000b;font:13px sans-serif;line-height:16px">${f.l}</b></div>`).join(""));
await q.addStyleTag({ content: "body{margin:0;line-height:0;font-size:0;width:1280px}" });
await q.screenshot({ path: "shots/final.png", fullPage: true });
console.log("errors", errors.slice(0, 4));
await b.close();
