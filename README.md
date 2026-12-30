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

## Batting rig

- Press `` ` `` in a match for the developer rig view (grip sockets, wrists, elbow poles, forearm axes, palm
  directions, bat path, contact points, foot locks, limit warnings) and `\` for 0.25x speed.
- `node scripts/rig-test.mjs` - headless check of every shot for both handednesses (no browser).
- `node scripts/rig-live.mjs` - the same checks inside the running game (after `npm run build`).
- `node scripts/rig-shots.mjs coverdrive:0.3:4.2` - front/side contact sheets (`LEFTY=1`, `DEBUG_VIEW=1`).
- `node scripts/tune-swings.mjs` - regenerates `src/game/anim/swingTuning.ts`; re-run after changing shot keys.
- Top hand and bottom hand sockets never change, including on the switch hit.

## Layout

    src/game/render   cel/outline shaders, shadows, MRT + ink composite, mesh builder
    src/game/players  sculpted athletes and gear, 18-bone IK rig
    src/game/anim     batting kinetic chain; bowler, keeper, fielder, umpire actions
    src/game/sim      ball flight and swept blade collision, deliveries, rules and AI
    src/game/world    stadium, turf, pitch wear, sky, stumps, ball, VFX
    src/game/engine.ts  match state machine, input, replays, DRS
    src/ui            broadcast HUD and screens
