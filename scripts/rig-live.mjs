// In-engine rig regression: real ball, real targeting, early/on-time/late input, both handednesses. (after npm run build)
import { chromium } from "playwright";
import path from "node:path";
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const page = await browser.newPage({ viewport: { width: 320, height: 240 } });
page.setDefaultTimeout(600000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("file://" + path.resolve("dist/index.html") + "?harness");
await page.waitForFunction(() => window.__game, null, { timeout: 90000 });
const SHOTS = [["sdrive",0.05,4.5],["coverdrive",0.3,4.2],["offdrive",0.2,4.2],["xcover",0.3,4.2],["squaredrive",0.45,4.2],["ondrive",-0.1,4.5],["flick",-0.1,4.5],["glance",-0.12,4.5],["fdef",0.05,4.5],["block",0,1.8],["soft",0.2,4.5],["bdef",0.05,8],["punch",0.2,8],["cut",0.55,8.4],["latecut",0.45,8],["uppercut",0.5,9.8],["pull",0,8.6],["hook",-0.05,9.8],["bglance",-0.1,8],["loft",0.15,4.5],["insideout",0.25,4.5],["sweep",0,4],["paddle",-0.05,4],["slogsweep",0,4],["reverse",0.1,4],["switch",0.1,4],["scoop",0,3.2],["ramp",0.1,8],["heli",-0.05,1.3],["leave",0.7,6],["duck",0,11]];
const rows = [];
for (const [id, x, len] of SHOTS.filter((s) => !process.env.SHOTS || process.env.SHOTS.split(",").includes(s[0]))) {
  const r = await page.evaluate(([id, x, len]) => {
    const e = window.__game;
    const out = { ph: {}, id, runs: 0, frames: 0, swaps: 0, gap: 0, flex: 0, dev: 0, twist: 0, ankle: 0, bad: 0 };
    for (const lefty of [false, true]) {
      for (const [dx, dl, off] of [[0, 0, 0], [0, 0, 0.09], [0, 0, -0.09], [0.3, 0, 0], [0, 1.4, 0]]) {
        e.debug.match(true, { time: "golden", pitch: "flat", overs: 2 });
        if (lefty) { const i = e.ui.innings[e.ui.current]; i.striker = 1; i.nonStriker = 0; }
        e.debug.step(0.3);
        e.debug.ball("seam", (x + dx) * (lefty ? -1 : 1), len + dl);
        e.debug.shot(id, /def|block/.test(id) ? "defend" : "normal", off);
        out.runs++;
        for (let n = 0; n < 260; n++) {
          e.tick(1 / 120, false);
          if (e.ui.phase === "inplay" && e.run.active) break;
          const r = e.debug.rig();
          out.frames++;
          if (r.top !== (lefty ? -1 : 1) || r.swapped) out.swaps++;
          out.gap = Math.max(out.gap, ...r.sep);
          out.flex = Math.max(out.flex, ...r.flex);
          out.dev = Math.max(out.dev, ...r.dev.map(Math.abs));
          out.twist = Math.max(out.twist, ...r.twist.map(Math.abs));
          out.ankle = Math.max(out.ankle, ...r.ankle);
          if (r.flex.some((f) => f > 1.57)) {
            out.bad++;
            const sw = e.swing, t = sw ? sw.t / sw.plan.D : 0;
            const ph = !sw ? "guard" : t < 0.95 ? "down" : t < 1.1 ? "impact" : sw.t < sw.plan.D + 0.75 ? "follow" : "recover";
            out.ph[ph + (off ? "(mistimed)" : "")] = (out.ph[ph + (off ? "(mistimed)" : "")] || 0) + 1;
          }
        }
      }
    }
    return out;
  }, [id, x, len]);
  rows.push(r);
  const d = (v) => Math.round(v * 57.3);
  console.log(`${r.id.padEnd(12)} swings ${r.runs} frames ${r.frames} swaps ${r.swaps} gap ${(r.gap * 100).toFixed(1)}cm wristBend ${d(r.flex)} dev ${d(r.dev)} roll ${d(r.twist)} ankle ${d(r.ankle)} framesOver90 ${r.bad} ${r.bad ? JSON.stringify(r.ph) : ""}`);
}
const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
console.log(`TOTAL swings ${sum("runs")} frames ${sum("frames")} swaps ${sum("swaps")} framesOver90 ${sum("bad")}`, errors.length ? errors.slice(0, 3) : "no page errors");
await browser.close();
