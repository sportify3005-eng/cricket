// faces, caps, hats and shoulder anatomy turnaround at retina scale
import { chromium } from "playwright";
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 400, height: 500 }, deviceScaleFactor: 2 });
p.setDefaultTimeout(150000);
await p.goto("file://" + process.cwd() + "/dist/index.html?harness");
await p.waitForFunction(() => window.__game);
const ev = (f, a) => p.evaluate(f, a);
await ev(() => { const e = window.__game; e.debug.match(true, {}); e.debug.step(0.4); document.querySelector("main > div.pointer-events-none").style.visibility = "hidden"; });
const frames = [];
const shoot = async (who, dist, height, look, fov, yawOff, l) => {
  await ev(([who, dist, height, look, fov, yawOff]) => {
    const e = window.__game;
    const a = who === "bowler" ? e.bowler : who === "umpire" ? e.umpires[0] : who === "fielder" ? e.fielders[0].ath : e.striker;
    const yaw = a.group.rotation.y + yawOff, q = a.group.position;
    e.debug.cam([q.x + Math.sin(yaw) * dist, height, q.z + Math.cos(yaw) * dist], [q.x, look, q.z], fov);
    e.pipe.scenePass.focus.set(q.x, 1, q.z);
    e.draw();
  }, [who, dist, height, look, fov, yawOff]);
  frames.push({ buf: await p.screenshot(), l });
};
await shoot("bowler", 2.2, 1.7, 1.62, 18, 0.35, "bowler face");
await shoot("fielder", 2.2, 1.75, 1.66, 18, -0.4, "fielder face");
await shoot("umpire", 2.2, 1.75, 1.66, 19, 0.3, "umpire");
await shoot("fielder", 4.2, 1.3, 1.0, 28, 0.2, "kit front");
await shoot("bowler", 4.2, 1.3, 1.0, 28, 3.14, "kit back");
await shoot("striker", 3.2, 1.6, 1.3, 24, 0.9, "shoulders");
const q = await b.newPage({ viewport: { width: 1200, height: 200 } });
await q.setContent(frames.map((f) => `<div style="display:inline-block;position:relative;width:400px;height:500px"><img width=400 src="data:image/png;base64,${f.buf.toString("base64")}"><b style="position:absolute;left:4px;top:2px;color:#fff;background:#000b;font:14px sans-serif;line-height:18px">${f.l}</b></div>`).join(""));
await q.addStyleTag({ content: "body{margin:0;line-height:0;font-size:0;width:1200px}" });
await q.screenshot({ path: "shots/portraits.png", fullPage: true });
await b.close();
