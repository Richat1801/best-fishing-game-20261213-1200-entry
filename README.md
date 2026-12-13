# Lantern Tide — a day of fishing on the glowing bay

[![make.fun bounty](https://make.fun/badge/best-fishing-game-20261213-1200.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![rank](https://make.fun/badge/best-fishing-game-20261213-1200/Richat1801/best-fishing-game-20261213-1200-entry/rank.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)
[![reward](https://make.fun/badge/best-fishing-game-20261213-1200/Richat1801/best-fishing-game-20261213-1200-entry/reward.svg)](https://make.fun/bounty/best-fishing-game-20261213-1200)

Entered in the [Make the best fishing game](https://make.fun/bounty/best-fishing-game-20261213-1200)
bounty on [make.fun](https://make.fun).

![Lantern Tide title screen](screenshots/1-title.jpg)

## The game

You fish from a lantern-lit dock as the day rolls from dawn to dusk. Every cast is a
small drama in three acts:

1. **Cast** — hold to charge, release to throw. Land the bobber in the golden
   *feeding ring* for faster, luckier bites; the power meter shows the golden band.
2. **Wait** — a fish circles your bait underwater. Small dips are fake nibbles;
   strike only on the big **!** or you'll spook it.
3. **Reel** — hold to reel, release to ease off. Keep the tension needle in the
   green: pin it in the red and the line snaps, let it go slack and the hook
   slips free. Fish telegraph their surges — ease off, then wind them in.

Beat the day's coin goal before dusk, then fish another, harder day.

- **12 original species** across 5 rarity tiers — from the Silver Sardine to
  The Lantern King, crown and all — each with its own painted pattern, depth,
  fight strength, weight range and coin value.
- **3 fishing spots** (Dawn Dock, Mangrove Bend, Lantern Pier) unlocked by
  lifetime earnings, each with its own palette, fish pool and rumours.
- **Species log** (L) with silhouettes for the ones still out there, counts and
  best weights; **tackle shop** (B) with rods, bait, braided line and a lucky
  net that genuinely change the mechanics.
- **A living bay**: dawn-to-dusk sky, sun glitter, light rays, weeds, bubbles,
  ambient fish, birds, and lanterns that glow brighter as night comes.
- **All sound synthesized** with WebAudio — casts, splashes, bite dings, reel
  clicks, surge rumbles, catch jingles and gentle water ambience. No audio files.
- Keyboard **and** mouse (Space / click do the same things), pause (P),
  help (H), mute (M), spot switching (1/2/3).

## Run it

Static files, no build step, no network:

```sh
node serve.ts        # then open http://localhost:8080
```

or serve `game/` with any static HTTP server and open `game/index.html`.

`main.ts` (Node 22, standard library only) is the competition entry program: it
copies `game/` and `screenshots/` to `/output` (or `MAKEFUN_OUTPUT_DIR`) and
writes `dossier.json` with the kit's vendored `vendor/makefun-game.ts`.

## Layout

- `game/index.html` — page shell
- `game/src/main.js` — engine, simulation, canvas rendering, HUD, panels
- `game/src/species.js` — fish, spots, shop data and catch maths
- `game/src/audio.js` — synthesized sound effects and ambience
- `screenshots/` — real renders of the game (title, reeling, catch card, log)
- `shots.json` — the `?shot=` scenes those screenshots were taken from

MIT licensed. Every name, fish, colour and sound is original to this game.
