# Fossil record

A cliff made of one simulated world's whole history. Every layer is a slice of time, every fossil is a species that evolved there. Pick one and the rock gives way: the animal is alive behind it, in the exact world it lived in.

![The cliff](docs/img/cliff.png)

![A hunter extinct since year 2, waking up](docs/img/waking.png)

## Run it

```bash
npm install && npm run dev      # http://localhost:5185
```

No server and no accounts. The recorded history is in `public/collection` (17 MB of saved worlds, fetched one at a time).

## What is real

- **The history.** One run of a deterministic artificial-life simulation, 312 simulated minutes long. Animals carry 8 genes and a neural network of 146 weights, and nothing rewards them except living long enough to breed. Fossil widths are head counts, rock colours are that age's climate, dark lines are impacts.
- **The waking.** Whole worlds were saved as bytes: every animal, plant, drop of soil water and the random number generator. Resuming one continues the original run bit for bit. A test wakes two of them (the first and the last), runs each 500 steps and compares a fingerprint of every animal with the one taken during the dig.
- **The names.** Built from descent and from what changed. The Latin is decorative.

One thing nobody planned: from year 6 to year 10 no animal alive could hunt. Then a grazing line took to carrion and hunting evolved again. In between, grazers' swerve away from danger faded from 0.99 to 0.70, and it recovered to 0.91 once hunters were back.

## The experiment

Would an extinct species survive today? Sixty animals of each of the 32 species were released into the last recorded age, eight times each, and counted ten simulated minutes later.

| | Typical count after ten minutes |
|---|---|
| Extinct species (16) | 49 |
| Living species (16) | 122 |
| Older half | 42 |
| Younger half | 128 |

Shuffled labels give a gap as wide as extinct against living 9.4% of the time, and as wide as old against young 0.7% of the time. Species are cousins, so those odds are rough.

One extinct scavenger, *Kaleceras magnus*, reached 632, far more than anything alive. Two explanations were tested:

1. **Prey forgot to be afraid.** Every modern grazer was given the danger wiring of the first saved world. The visitor reached 641 instead of 632, so no.
2. **It had been stuck on an island.** Released into all eleven saved ages it thrived in every one, its own included. In its own time all 124 lived on one landmass with 13% of the land. The release put them on several.

## What is inside

| Part | What it does |
|---|---|
| `src/sim/` | The simulator (from Terrarium), plus climate cycles, impacts, causes of death, saving, resuming and releasing animals into another age |
| `scripts/dig.ts` | Runs a world from its first day and writes the collection, choosing as few saved worlds as will show every species |
| `scripts/trials.ts`, `scripts/ages.ts` | The survival experiments, across eight processes |
| `src/museum/fear.ts` | Asks a brain how hard it would swerve from a hunter, and swaps that wiring |
| `src/museum/cliff.ts` | One WebGL2 shader for rock, fossils, skeletons, sky and the crumbling reveal |
| `src/museum/layout.ts` | Places species so nothing alive at the same time touches |
| `src/museum/room.ts`, `src/render/` | The live world: a worker runs it, Three.js draws it |

## Tests

```bash
npm test          # worlds resume bit for bit, the layout, the collection's bookkeeping
npm run e2e       # a real browser; needs `npm run dev` running
```

To repeat the numbers above, or dig a different world:

```bash
npm run dig -- marl 312                                # about 5 minutes
npm run trials                                         # every species, eight landings
npx tsx scripts/trials.ts 8 10 graft "Kaleceras magnus"  # prey with year-1 fear
npx tsx scripts/ages.ts "Kaleceras magnus"               # one species, every saved age
```

## Limits

- One planet, one history. Another seed gives another cliff.
- A species is a cluster past a distance threshold. Move the threshold and the tree changes.
- The simulator's settings were tuned by hand so that hunters and impacts gave a lively record without wiping the world out, and this seed was picked from several for its history.
- Bit-for-bit resumption was tested in Node and in headless Chrome on one Mac. The maths uses its own sine and tanh, so other machines should agree, but that is untested.
