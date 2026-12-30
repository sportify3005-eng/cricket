// Bundles and runs scripts/rig-test.ts (pure maths, no browser needed).
import { build } from "vite";
const out = await build({ configFile: false, logLevel: "error", build: { ssr: "scripts/rig-test.ts", write: false, minify: false }, ssr: { noExternal: true } });
const code = (Array.isArray(out) ? out[0] : out).output[0].code;
await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
