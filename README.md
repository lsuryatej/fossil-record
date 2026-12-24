# Fossil record

A cliff made of one simulated world's whole history. Every layer is a slice of time, every fossil is a species that evolved there. Pick one and the rock gives way: the animal is alive behind it, in the exact world it lived in.

**[Open it in your browser](https://lsuryatej.github.io/fossil-record/)**

![The cliff](docs/img/cliff.png)

![A hunter extinct since year 2, waking up](docs/img/waking.png)

## Run it

```bash
npm install && npm run dev      # http://localhost:5185
```

No server and no accounts. The recorded history is in `public/collection` (17 MB of saved worlds, fetched one at a time).

## What is real

- **The history.** One run of a deterministic artificial-life simulation, 312 simulated minutes long. Animals carry 8 genes and a neural network of 146 weights, and nothing rewards them except living long enough to breed. Fossil widths are head counts, rock colours are that age's climate, dark lines are impacts.
- **The waking.** Whole worlds were saved as bytes: every animal, plant, drop of soil water and the random number generator. Resuming one continues the original run bit for bit. A test wakes two of them (the first and the last), runs each 500 steps and compares a fingerprint of every animal with the one the original run had at that moment.
- **The names.** The Latin is built from descent and from what changed, and is decorative. The familiar names (Zeus, Sonic, Darth Vader) are borrowed from films and television, one per species, picked by how it lived. A test checks every reason against the record. They are in `src/museum/nicknames.ts`; the characters belong to their owners.

One thing nobody planned: from year 6 to year 10 no animal alive could hunt. Then a grazing line took to carrion and hunting evolved again. Grazers' swerve away from danger had slipped from 0.99 to 0.91 as the last hunters dwindled, fell to 0.70 without them, and was back at 0.91 by the end.

## The experiment

Would an extinct species survive today? Sixty animals of each of the 32 species were released into the last recorded age, eight times each, and counted ten simulated minutes later. Living species, taken from that same age, got the same treatment for comparison.

| | Typical count after ten minutes | Releases that died out |
|---|---|---|
| Extinct species (16) | 49 | 16 of 128 |
| Living species (16) | 126 | 0 of 128 |

Shuffled labels give so large a difference in ranks 3.5% of the time (0.2% if you compare the medians). Species are cousins, so those odds are rough.

One extinct scavenger, Wonder Woman (*Kaleceras magnus*), broke the pattern. It reached 632, far more than anything alive, and most of its descendants were hunters by then. Two explanations were tested:

| Release of 60 *Kaleceras magnus* | Average after ten minutes |
|---|---|
| Into the last age | 632 |
| Into each of the eleven saved ages | 351 to 650 |
| Into the last age, prey given the danger senses of year 1 | 641 |
| Into the last age, only on the landmass it came from | 85 |
| Into its own age, only on that landmass | 53 |

1. **Prey forgot to be afraid.** Probably not the reason. It did well even in the first saved age, where prey were most fearful. The transplant changed nothing, though it was mild: average fear only rose from 0.90 to 0.95.
2. **It had been stuck on an island.** Yes. In its saved world all 124 lived on one landmass with 13% of the land. Kept there, visitors reach about 13% of what they otherwise would.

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
                                  # first time: npx playwright install chromium
```

To repeat the numbers above, or dig a different world:

```bash
npm run dig -- marl 312                                # about 5 minutes
npm run trials                                         # every species, eight landings
npx tsx scripts/trials.ts 8 10 graft "Kaleceras magnus"  # prey with year-1 fear
npx tsx scripts/ages.ts "Kaleceras magnus"               # every saved age, and the island test
```

## Limits

- Eight species had fewer than 60 animals alive to copy (*Kaleceras caecus* only 9), so some visitors were duplicates.
- Extinct species were copied from the saved age they were commonest in, not their last days.
- One planet, one history. Another seed gives another cliff.
- A species is a cluster past a distance threshold. Move the threshold and the tree changes.
- The simulator's settings were tuned by hand so that hunters and impacts gave a lively record without wiping the world out, and this seed was picked from several for its history.
- Bit-for-bit resumption was tested in Node and in headless Chrome on one Mac. The maths uses its own sine and tanh, so other machines should agree, but that is untested.

## Licence

MIT. Type: Climate Crisis and Atkinson Hyperlegible Next, both SIL Open Font Licence, installed from npm.
