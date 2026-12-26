// real-time smoke test against the dev server: real clicks and keys, no harness flag
import { chromium } from "playwright";
import { spawn } from "node:child_process";
const srv = spawn("npx", ["vite", "--port", "5199", "--strictPort"], { stdio: "ignore", detached: true });
await new Promise((r) => setTimeout(r, 3500));
const b = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
const p = await b.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
p.on("pageerror", (e) => errors.push(String(e)));
p.on("console", (m) => (m.type() === "error" || m.type() === "warning") && errors.push(m.text().slice(0, 300)));
try {
  const t = Date.now();
  await p.goto("http://localhost:5199/");
  await p.getByText("TAKE GUARD ▸").waitFor({ timeout: 90000 });
  console.log("menu interactive after ms", Date.now() - t);
  await p.getByText("TAKE GUARD ▸").click();
  const bat = p.getByRole("button", { name: "BAT", exact: true });
  const play = p.getByRole("button", { name: "PLAY ▸" });
  await bat.or(play).first().click({ timeout: 30000 });
  await p.waitForTimeout(1500);
  await p.keyboard.press("Space"); // skip walk-in
  for (let i = 0; i < 90; i++) {
    await p.waitForTimeout(700);
    const st = await p.evaluate(() => ({ ph: window.__game.ui.phase, bat: window.__game.ui.userBatting, balls: window.__game.inn.balls, fps: window.__game.pipe.fps.toFixed(0), dpr: window.__game.pipe.dpr }));
    if (i % 8 === 0) console.log(JSON.stringify(st));
    if (st.balls >= 2) break;
    if (st.ph === "flight" && st.bat) await p.keyboard.press("Space");
    if (st.ph === "ready" && !st.bat) await p.keyboard.press("Space");
    if (st.ph === "runup" && !st.bat) await p.keyboard.press("Space");
  }
  console.log(await p.evaluate(() => `balls ${window.__game.inn.balls} runs ${window.__game.inn.runs} phase ${window.__game.ui.phase}`));
  await p.keyboard.press("Tab");
  await p.keyboard.press("Tab");
  await p.keyboard.press("Escape");
  await p.screenshot({ path: "shots/smoke.png" });
} finally {
  console.log("errors/warnings:", [...new Set(errors)].slice(0, 6));
  await b.close();
  process.kill(-srv.pid);
}
