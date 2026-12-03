# 🦊 Heist Rehearsal

**A timeline stealth-planning game built with React.**
You don't steer your crew in real time. You *program* them. Queue orders on a timeline, scrub through time to see where every guard, camera and laser will be, then press **RUN THE HEIST** and watch your plan play out. Get spotted? Rewind to the exact moment, adjust, and run it again.

> 🔗 **Live demo:** https://alanmusabek.github.io/run-the-heist-game/
> 📦 **Repository:** https://github.com/alanmusabek/run-the-heist-game

---

## The idea

Most stealth games test your reflexes. Heist Rehearsal tests your **planning**. It plays like a choreographer's notebook: every crew member has a track on a timeline, and the game is about finding the exact second to move.

The core loop is **plan → rehearse → run → fail → adjust**:

1. **Plan.** Select a crew member and click the blueprint. Clicking a floor tile adds a *move*. Clicking an object adds an *interaction* (pick a lock, hack a terminal, crack a safe, grab cash, take down a guard). Each order becomes a block on that crew member's timeline track.
2. **Rehearse.** Drag the playhead to any moment and the whole building jumps there: guards on patrol, sweeping cameras, pulsing lasers, and the exact tiles each one can see. Dashed lines show your crew's routes.
3. **Sync.** Add **⏸ Wait** pauses, or **⏱ Hold until** to make someone wait for the exact moment under the playhead (for example, *"Fox waits until 0:11.5, when the guard turns his back"*).
4. **Run.** Watch the heist play out live. If anyone is seen, steps on a live laser, or the plan ends with someone inside, you're **BUSTED**. *Rewind to the moment* jumps to the failure and shows a red marker and the guard's sight line.
5. **Earn stars.** ★ clean getaway, ★ under par time, ★ cracked it in three runs or fewer.

### The crew

| | Name | Skill |
|---|---|---|
| 🦊 | **Fox**, the Fingers | Picks locks, cracks safes |
| 💻 | **Byte**, the Ghost in the Wires | Hacks terminals, taking a whole channel (cameras, e-doors, lasers) offline for a few seconds |
| 💪 | **Brick**, the Quiet Muscle | Takes guards down from behind. If anyone sees the body, the alarm goes off. |

### Features

- **6 handcrafted campaign jobs**, from a tutorial to a finale that combines patrols, cameras, laser gates, e-doors and a safe.
- **Deterministic tick simulation**: the same plan always produces the same result, so scrubbing and replays are exact. The vision cones drawn on screen are the same tiles the detection code checks.
- **Timeline editor** with selectable blocks, reordering, wait/hold tuning, undo/redo, and blocks that show when a crew member is still walking and when they start working.
- **Blueprint level editor**: paint walls and rooms, place crew, guards (with patrol routes, waits and look directions), sweeping cameras, pulsing lasers, terminals on channels A/B/C, locked doors, e-doors, cash and safes. You can preview patrols with a time slider and playtest instantly.
- **Share links**: a level is encoded into the URL, so anyone who opens the link can play it. You can also export and import levels as JSON.
- **Progress saved** in `localStorage`: stars, best times, run counts, and your plan for every level.
- Synthesized **Web Audio** sound effects (no audio files), with a mute toggle.
- **Responsive** from phone to ultrawide, plus keyboard shortcuts (`Space`, `Enter`, `1`/`2`/`3`, `W`, `H`, `←`/`→`, `Del`, `Ctrl+Z`).

### Level design is proven, not guessed

`npm run verify` runs a reference solution for every campaign level through the real simulation and checks that it succeeds. It also checks that the obvious plan with no timing fails, so no level can be beaten by just clicking the targets. CI runs this before every deploy.

```
OK   02 · Night Shift      t=49 par=54 Clean getaway
     naive plan fails as intended at t=8: Spotted!
...
```

---

## Tech

- **React 19 + TypeScript + Vite**, with no UI or game libraries.
- **Canvas 2D** renderer with a blueprint art style: hatched walls, glowing edges, flashlight-gradient vision cones clipped to the exact visible tiles, animated lasers, and smooth interpolation between simulation ticks.
- Pure-TS **simulation engine** (`src/game/sim.ts`): BFS pathfinding with straight-line preference, tile-based line of sight, guard patrol state machines, camera sweeps, laser duty cycles, and hackable channel windows.

```
src/
  game/
    sim.ts        deterministic simulation (the rules of the game)
    levels.ts     ASCII-map campaign levels
    render.ts     canvas renderer
    plan.ts       click-to-order intents and action labels
    storage.ts    localStorage + share-link encoding
    audio.ts      tiny Web Audio synth
  components/
    Planner.tsx   main game screen (map, crew, playback, results)
    Timeline.tsx  the multi-track timeline
    Editor.tsx    blueprint level editor
    MapCanvas.tsx responsive canvas with pointer input
    Screens.tsx   menu, job select, how-to
scripts/
  verify-levels.ts  proves every level is solvable (and not trivial)
  solve.ts          dev helper that searches for working hold times
```

## Run locally

```bash
npm install
npm run dev      # http://localhost:5173
npm run verify   # check all campaign levels
npm run build    # production build in dist/
```

## Deploy

The repo includes `.github/workflows/deploy.yml`. Push to `main`, then go to **Settings → Pages → Source: GitHub Actions**. The workflow verifies the levels, builds, and publishes to GitHub Pages. Vite is configured with `base: './'`, so the build also works on Vercel or Netlify with zero config.

---

## How it was made: the exact prompts

This project was generated with AI (Claude Code, Claude Opus 5.5). These are the exact prompts I gave.

**Prompt 1**

> Before we start let's discuss possible projects.
>
> Generate completely new React application with AI.
> Requirements: Project idea has to be original, fun and as non-basic as possible. The application must be fully functional, interactive, visually appealing, responsive and deployed.
> Submission:
>
> 1. Deployed application link
> 2. Github link with
>    1. your project code
>    2. Readme file with your project idea description and your exact prompt
>
> You don't have to defend this task, you will receive your point if all requirements are met.
> However I may grade +1 bonus point to selected projects that are particularly creative, fun, or impressive.

*(The AI suggested six original ideas. I picked number 5.)*

**Prompt 2**

> Let's do the:
>
> 5. Heist Rehearsal: plan it on a timeline, then watch it play out
> An original stealth puzzle. You program your crew's moves on a timeline ("wait 2s, cut wire, move left"), then press Play and watch the guards react. Change the plan and try again.
>
> * Why it could earn the bonus: a satisfying "plan, watch, fail, adjust" loop and a level editor.
> * Tech: a simulation engine, Canvas, a timeline UI. It's the hardest of the six.
