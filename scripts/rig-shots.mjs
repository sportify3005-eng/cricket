// Visual rig check in a real browser: node scripts/rig-shots.mjs [shot:lineX:length ...]  (after npm run build)
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
mkdirSync("shots/rig", { recursive: true });
const lefty = !!process.env.LEFTY, debug = !!process.env.DEBUG_VIEW;
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 640, height: 640 } });
page.setDefaultTimeout(150000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 300)));
await page.goto("file://" + path.resolve("dist/index.html") + "?harness");
await page.waitForFunction(() => window.__game, null, { timeout: 90000 });
const g = (fn, a) => page.evaluate(fn, a);
const s = lefty ? -1 : 1;
const views = (process.env.VIEWS ?? "front,side").split(",");
const CAMS = {
  front: () => [[3.6, 1.35, 8.75], [0, 0.95, 8.75], 34],
  side: () => [[-0.1 * s, 1.5, 4.9], [-0.1 * s, 0.95, 9], 30],
  rear: () => [[-3.6, 1.5, 8.9], [0, 0.95, 8.9], 34],
  bowler: () => [[0, 2.2, -1], [0, 1, 9], 12],
  grip: (b) => [[b[0] + 1.3, b[1] + 0.25, b[2] - 0.5], b, 24],
};
const PHASES = (process.env.PHASES ?? "guard,0.4,0.75,1,1.7,3").split(",");
const list = process.argv.slice(2).length ? process.argv.slice(2) : ["coverdrive:0.3:4.2"];
for (const spec of list) {
  const [id, x, len] = spec.split(":");
  await g(({ lefty }) => {
    const e = window.__game;
    e.debug.match(true, { time: "golden", pitch: "flat", overs: 2 }); e.debug.step(0.3);
    if (lefty) { const i = e.ui.innings[e.ui.current]; i.striker = 1; i.nonStriker = 0; }
  }, { lefty });
  await g(([x, len]) => window.__game.debug.ball("seam", x, len), [+x * s, +len]);
  await g((on) => { window.__game.toggleRigDebug(on); document.querySelector("main > div.pointer-events-none").style.display = "none"; }, debug);
  const frames = {};
  let triggered = false;
  for (const ph of PHASES) {
    if (ph === "guard") await g(() => window.__game.debug.step(0.3));
    else {
      if (!triggered) { await g((id) => window.__game.debug.shot(id, /def|block/.test(id) ? "defend" : "normal", 0), id); triggered = true; }
      await g((k) => {
        const e = window.__game; let n = 0;
        while (n++ < 2000) { const i = e.debug.info(); if (i.swingT === undefined || i.swingT >= i.D * k) break; e.tick(1 / 240, false); }
        e.tick(0, false);
      }, +ph);
    }
    for (const v of views) {
      const b = await g(() => { const a = window.__game.striker; return a.toWorld(a.info.batPos.clone().addScaledVector(a.info.batDir, 0.12)).toArray(); });
      const [p, l, f] = CAMS[v](b);
      await g(([p, l, f]) => window.__game.debug.cam(p, l, f), [p, l, f]);
      (frames[v] ??= []).push({ src: "data:image/jpeg;base64," + (await page.screenshot({ type: "jpeg", quality: 85 })).toString("base64"), label: `${lefty ? "LHB " : ""}${id} ${v} ${ph === "guard" ? "guard" : ph + "D"}` });
    }
  }
  console.log(id, JSON.stringify(await g(() => window.__game.debug.info().timing)));
  (globalThis.all ??= []).push(...views.flatMap((v) => frames[v]));
}
const cols = +(process.env.COLS ?? PHASES.length), cell = +(process.env.CELL ?? 320);
const sheet = await browser.newPage({ viewport: { width: cols * cell, height: 100 } });
await sheet.setContent(`<body style="margin:0;display:grid;grid-template-columns:repeat(${cols},${cell}px);background:#000">${globalThis.all.map((f) => `<div style="position:relative"><img src="${f.src}" width=${cell} style="display:block"><span style="position:absolute;left:4px;bottom:4px;background:#000c;color:#fff;font:bold 12px sans-serif;padding:2px 4px">${f.label}</span></div>`).join("")}</body>`);
const out = `shots/rig/${process.env.OUT ?? "sheet"}.jpg`;
writeFileSync(out, await sheet.screenshot({ fullPage: true, type: "jpeg", quality: 85 }));
console.log("wrote", out, errors.length ? errors : "no page errors");
await browser.close();
