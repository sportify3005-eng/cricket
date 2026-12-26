// Deterministic screenshot + motion-strip harness.
// usage: npm run build && node scripts/harness.mjs [scene ...]   (SCALE=2 for retina)
import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import path from "node:path";

const out = path.resolve("shots");
mkdirSync(out, { recursive: true });
const W = +(process.env.W ?? 1280), H = +(process.env.H ?? 720), SCALE = +(process.env.SCALE ?? 1);
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: SCALE });
const errors = [];
page.setDefaultTimeout(150000);
page.on("console", (m) => m.type() === "error" && errors.push(m.text().slice(0, 600)));
page.on("pageerror", (e) => errors.push(String(e)));
await page.goto("file://" + path.resolve("dist/index.html") + "?harness");
await page.waitForFunction(() => window.__game, null, { timeout: 90000 });

const g = (fn, arg) => page.evaluate(fn, arg);
const shot = async (name) => { await page.screenshot({ path: `${out}/${name}.png` }); console.log("  shot", name); };
const step = (s, fps = 60) => g(([s, fps]) => window.__game.debug.step(s, fps), [s, fps]);
const info = () => g(() => window.__game.debug.info());
const hud = (on) => g((on) => { document.querySelector("main > div.pointer-events-none").style.display = on ? "" : "none"; }, on);
const cam = async (p, l, f) => { await hud(!p); await g(([p, l, f]) => window.__game.debug.cam(p, l, f), [p, l, f]); };

/** Compose frames into one contact sheet. */
async function strip(name, frames, cols = 3, crop) {
  const sheet = await browser.newPage({ viewport: { width: 1500, height: 800 } });
  const cw = 500, ch = Math.round((cw * (crop?.h ?? H)) / (crop?.w ?? W));
  const imgs = frames.map((f) => ({ src: "data:image/png;base64," + f.buf.toString("base64"), label: f.label }));
  await sheet.setContent(`<canvas id=c width=${cw * cols} height=${ch * Math.ceil(frames.length / cols)}></canvas>`);
  await sheet.evaluate(async ({ imgs, cw, ch, cols, crop, SCALE }) => {
    const x = document.getElementById("c").getContext("2d");
    for (let i = 0; i < imgs.length; i++) {
      const im = new Image(); im.src = imgs[i].src; await im.decode();
      const dx = (i % cols) * cw, dy = Math.floor(i / cols) * ch;
      if (crop) x.drawImage(im, crop.x * SCALE, crop.y * SCALE, crop.w * SCALE, crop.h * SCALE, dx, dy, cw, ch);
      else x.drawImage(im, dx, dy, cw, ch);
      x.fillStyle = "#000b"; x.fillRect(dx, dy, 250, 24); x.fillStyle = "#fff"; x.font = "bold 15px sans-serif"; x.fillText(imgs[i].label, dx + 8, dy + 17);
      x.strokeStyle = "#000"; x.lineWidth = 3; x.strokeRect(dx, dy, cw, ch);
    }
  }, { imgs, cw, ch, cols, crop, SCALE });
  await sheet.locator("#c").screenshot({ path: `${out}/${name}.png` });
  await sheet.close();
  console.log("  strip", name);
}
const grab = async (label) => ({ buf: await page.screenshot(), label });

const start = (userBats = true, settings = { time: "golden", pitch: "flat", overs: 2 }) =>
  g(([u, s]) => { window.__game.debug.match(u, s); window.__game.debug.step(0.3); }, [userBats, settings]);

const scenes = {
  async lefty() {
    const frames = [];
    for (const [id, x, len] of [["coverdrive", -0.3, 4.2], ["pull", 0, 8.6], ["sweep", 0, 4], ["cut", -0.55, 8.4], ["flick", 0.1, 4.5], ["fdef", -0.05, 4.5]]) {
      await start();
      await g(() => { const e = window.__game; const i = e.ui.innings[e.ui.current]; i.striker = 1; i.nonStriker = 0; });
      const r = await g(([id, x, len]) => window.__game.debug.probe(id, x, len), [id, x, len]);
      console.log(JSON.stringify(r));
      await start();
      await g(() => { const e = window.__game; const i = e.ui.innings[e.ui.current]; i.striker = 1; i.nonStriker = 0; });
      await g(([id, x, len]) => { window.__game.debug.ball("seam", x, len); window.__game.debug.shot(id, id === "fdef" ? "defend" : "normal"); window.__game.debug.until("hit"); }, [id, x, len]);
      await cam([-3.9, 1.7, 6.6], [0.0, 0.9, 8.95], 34); frames.push(await grab("LHB " + id));
      await cam(null);
    }
    await strip("lefty", frames);
    console.log("boot+frame", await info());
  },
  async soak() {
    for (const [o, seed, bats] of [[2, 1, true], [2, 2, false], [5, 3, true], [5, 6, false]]) console.log(JSON.stringify(await g(([o, s, b]) => window.__game.debug.soak(o, s, b), [o, seed, bats])));
  },
  async poses() {
    await start(true); await step(0.3);
    const frames = [];
    for (const [label, kind, t] of [["split-step", "ready", 0], ["sprint", "run", 0.3], ["low pickup", "pickup", 0.3], ["slide stop", "slide", 0.6], ["dive (flight)", "dive", 0.4], ["throw load", "throw", 0.25], ["throw release", "throw", 0.43], ["catch", "catch", 0.3], ["celebrate", "emote", 0.6]]) {
      await g(([kind, t]) => { const e = window.__game; const f = e.fielders[0]; e.debug.poseFielder(f, kind, t); }, [kind, t]);
      await cam([-9, 1.7, -0.5], [-9, 0.9, 4], 36); frames.push(await grab(label));
    }
    await strip("fielder-poses", frames);
  },
  async probe() {
    for (const [id, x, len] of [["sdrive",0.05,4.5],["coverdrive",0.3,4.2],["offdrive",0.2,4.2],["ondrive",-0.1,4.5],["flick",-0.1,4.5],["glance",-0.12,4.5],["fdef",0.05,4.5],["bdef",0.05,8],["punch",0.2,8],["cut",0.55,8.4],["latecut",0.45,8],["uppercut",0.5,9.8],["pull",0.0,8.6],["hook",-0.05,9.8],["loft",0.15,4.5],["insideout",0.25,4.5],["sweep",0.0,4],["paddle",-0.05,4],["slogsweep",0.0,4],["reverse",0.1,4],["switch",0.1,4],["scoop",0.0,3.2],["ramp",0.1,8],["heli",-0.05,1.3]]) {
      await start();
      console.log(JSON.stringify(await g(([id,x,len]) => window.__game.debug.probe(id,x,len), [id,x,len])));
    }
  },
  async menu() { await step(1); await shot("menu"); },
  async broadcast() {
    await start(); await step(0.6); await shot("broadcast-stance");
    console.log(await info());
  },
  async closeup() {
    await start(); await step(0.6);
    const views = [["front", [3.4, 1.4, 8.9], [0.0, 0.95, 9.05], 30], ["face", [1.5, 1.6, 8.0], [-0.05, 1.5, 8.95], 20], ["side", [0.3, 1.3, 5.2], [0, 0.95, 9.05], 30], ["back", [-3.4, 1.5, 9.6], [-0.1, 0.95, 9.05], 30], ["grip", [1.5, 1.2, 8.6], [0.05, 0.85, 9.05], 22], ["boots", [1.6, 0.5, 8.3], [-0.1, 0.25, 9.05], 30]];
    const frames = [];
    for (const [n, p, l, f] of views) { await cam(p, l, f); frames.push(await grab(n)); }
    await cam([3.0, 1.45, 8.7], [0.0, 0.93, 9.05], 30); await shot("closeup");
    await strip("turnaround", frames);
    await cam(null);
  },
  async drive() {
    await start(); await g(() => { window.__game.debug.ball("seam", 0.3, 4.2); });
    const frames = [], side = [];
    const both = async (label) => {
      await cam([4.4, 1.5, 7.2], [0.1, 0.95, 8.75], 34); side.push(await grab(label));
      await cam([-0.9, 2.2, 1.5], [0, 1.0, 9], 17); frames.push(await grab(label));
    };
    await step(1.0); await both("1 stance");
    await step(1.55); await both("2 trigger / backlift");
    await g(() => window.__game.debug.shot("coverdrive", "normal", 0));
    await step(0.1, 120); await both("3 stride plant");
    await step(0.07, 240); await both("4 downswing lag");
    let n = 0;
    while (!(await info()).hit && n++ < 30) await step(1 / 120, 120);
    await both("5 contact / hitstop");
    console.log(await info());
    await step(0.55); await both("6 follow-through");
    await strip("drive-strip-side", side); await strip("drive-strip-front", frames);
    await cam(null); await step(0.2); await shot("chase-ball");
    console.log(await info());
  },
  async gallery() {
    const list = [["pull", 0.0, 8.6], ["cut", 0.55, 8.4], ["latecut", 0.45, 8.0], ["sweep", 0.0, 4], ["reverse", 0.1, 4], ["scoop", 0.0, 3.2], ["ramp", 0.1, 8], ["fdef", 0.05, 4.5], ["flick", -0.15, 4.5], ["heli", -0.05, 1.3], ["loft", 0.15, 4.5], ["hook", -0.05, 9.6]];
    const contact = [], follow = [];
    for (const [id, x, len] of list) {
      await start();
      await g(([x, len, spin]) => window.__game.debug.ball("seam", x, len), [x, len, false]);
      await g((id) => window.__game.debug.shot(id, id === "fdef" ? "defend" : "normal", 0), id);
      await g(() => window.__game.debug.until("hit"));
      const i = await info();
      console.log(id, i.hit ? "HIT " + i.timing?.zone : "miss", i.phase, i.v);
      await cam([3.9, 1.7, 6.6], [0.0, 0.9, 8.95], 34); contact.push(await grab(id + " contact " + (i.timing?.zone ?? "")));
      await step(0.3); await cam([3.9, 1.7, 6.6], [0.0, 0.9, 8.95], 34); follow.push(await grab(id + " follow"));
      await cam(null);
    }
    await strip("gallery-contact", contact, 3); await strip("gallery-follow", follow, 3);
  },
  async bowl() {
    await start(false); await step(0.4); await shot("bowling-ui");
    await g(() => window.__game.debug.ball("seam", 0.1, 6));
    const frames = [];
    const view = async (l) => {
      const z = await g(() => window.__game.bowler.group.position.z);
      await cam([5.5, 1.6, z + 1.2], [0.5, 1.15, z], 32); frames.push(await grab(l));
    };
    await step(1.0); await view("run-up");
    await step(1.15); await view("gather");
    await step(0.22); await view("delivery stride");
    await step(0.17); await view("pre-release");
    await step(0.07); await view("release");
    await step(0.3); await view("follow-through");
    await strip("bowler-strip", frames);
    await cam([2.8, 1.5, 14.8], [0, 0.8, 17], 36); await shot("keeper");
    await cam(null); await step(0.1); await shot("bowl-flight");
  },
  async field() {
    await start(true);
    await g(() => window.__game.debug.ball("seam", 0.3, 4.2));
    await g(() => window.__game.debug.shot("coverdrive", "ground", 0));
    const frames = [];
    let n = 0, got = null;
    while (n++ < 90) {
      await step(1 / 20, 40);
      got = await g(() => { const f = window.__game.fielders.find((f) => ["dive", "slide", "pickup", "throw", "catch"].includes(f.state)); return f ? { p: f.pos.toArray(), s: f.state } : null; });
      if (got) break;
    }
    const e = window;
    for (let k = 0; k < 6 && got; k++) {
      const p = await g(() => { const f = window.__game.fielders.find((f) => ["dive", "slide", "pickup", "throw", "catch", "hold"].includes(f.state)); return f ? { p: f.pos.toArray(), s: f.state } : null; });
      if (p) { await cam([p.p[0] * 0.8 - 3, 2.2, p.p[2] - 5], [p.p[0], 0.9, p.p[2]], 34); frames.push(await grab(p.s)); }
      await step(0.14);
    }
    void e;
    if (frames.length) await strip("fielding-strip", frames);
  },
  async impact() {
    await start();
    await g(() => window.__game.debug.ball("yorker", 0.0, 1.6));
    let n = 0;
    while ((await info()).phase !== "inplay" && n++ < 200) await step(1 / 30, 60);
    await step(0.12); await cam([2.3, 1.1, 7.3], [0, 0.55, 10.06], 32); await shot("stumps");
    await cam(null); await step(1.0); await shot("out-callout");
    await start();
    await g(() => window.__game.debug.ball("seam", 0.1, 6));
    n = 0;
    while (n++ < 200) { await step(1 / 60); const i = await info(); if (i.phase === "flight" && i.ball[2] > 3.9) break; }
    await cam([2.6, 0.9, 1.5], [0, 0.25, 4.2], 34); await shot("pitch-bounce");
  },
  async drs() {
    await start();
    await g(() => window.__game.debug.ball("seam", 0.0, 3.4));
    let n = 0;
    while (n++ < 300) { await step(1 / 60); if ((await info()).phase !== "flight" && (await info()).phase !== "runup") break; }
    const ok = await g(() => { const e = window.__game; e.ui.canReview = true; e.review(true); return e.ui.phase; });
    console.log("drs phase", ok, await info());
    await step(5.6, 20); await shot("drs");
  },
  async panels() {
    await start(true);
    await g(() => { const e = window.__game; e.debug.ball("seam", 0.3, 4.2); e.debug.shot("coverdrive", "loft", 0); e.debug.step(9, 20); });
    await g(() => { window.__game.setPanel("card"); window.__game.debug.step(0.05); }); await shot("scorecard");
    await g(() => { window.__game.setPanel("none"); });
    await start(false);
    await g(() => { window.__game.setPanel("field"); window.__game.debug.step(0.05); }); await shot("field-editor");
    await g(() => { window.__game.setPanel("none"); });
  },
  async times() {
    for (const t of ["morning", "afternoon", "twilight"]) {
      await start(true, { time: t }); await step(0.5); await shot("time-" + t);
    }
    await start(true, { time: "golden" });
    await g(() => { window.__game.setCamera("batter"); window.__game.debug.step(0.3); }); await shot("batter-cam");
    await g(() => window.__game.setCamera("broadcast"));
    await cam([-30, 14, -40], [0, 3, 10], 50); await shot("stadium");
  },
};

const want = process.argv.slice(2);
for (const [name, fn] of Object.entries(scenes)) {
  if (want.length && !want.includes(name)) continue;
  console.log("scene", name);
  const t = Date.now();
  try { await fn(); } catch (e) { console.log("  scene failed:", String(e).slice(0, 500)); }
  console.log(`  ${((Date.now() - t) / 1000).toFixed(1)}s`);
  if (errors.length) { console.log("ERRORS:", [...new Set(errors)].slice(0, 5)); errors.length = 0; }
}
await browser.close();
