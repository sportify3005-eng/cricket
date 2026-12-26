# Inkswing Cricket

Cel-shaded cricket in Three.js. Every mesh, texture and sound is generated in code.

    npm install
    npm run dev      # play
    npm run build    # single-file dist/index.html

In game: **How to play** on the menu, or `Esc`, lists all controls.

## Capture harness (after `npm run build`, needs `npx playwright install chromium`)

    node scripts/harness.mjs [menu broadcast closeup drive gallery lefty bowl field impact drs panels times poses probe soak]
    node scripts/flows.mjs     # toss, walk-in, fielding, replay, umpire signals, break
    node scripts/impacts.mjs   # bowled, unorthodox shots, pro cameras
    node scripts/motion.mjs    # swing-to-sprint and fielding chase strips
    node scripts/smoke.mjs     # real clicks/keys against the dev server

`probe` checks bat/ball contact for every shot; `soak` plays whole matches and reports stalls.
Captures land in `shots/`.

## Layout

    src/game/render   cel/outline shaders, shadows, MRT + ink composite, mesh builder
    src/game/players  sculpted athletes and gear, 18-bone IK rig
    src/game/anim     batting kinetic chain; bowler, keeper, fielder, umpire actions
    src/game/sim      ball flight and swept blade collision, deliveries, rules and AI
    src/game/world    stadium, turf, pitch wear, sky, stumps, ball, VFX
    src/game/engine.ts  match state machine, input, replays, DRS
    src/ui            broadcast HUD and screens
