# Al-Arbaa — sound identity

Owner: audio/cinematics team. Files: `src/audio.js` (all sound), `src/cinema.js` (opening film and story beats), `sfx.ogg` (one 84 KB sprite of licensed recordings).

## The rule under everything

Every sound has one job and one shape, and the same event never sounds twice the same way. Variation comes from the engine, not from more files: each event picks a variant, shifts its pitch a few percent and its pan slightly. A hit repeated forty times in a fight must never sound like a loop.

## What each thing feels like

| Event | Character | Built from |
|---|---|---|
| Footstep on stone | Dry, short, a little grit, a low body under it. Running steps are brighter and land with a whisper of armour. | 6 CC0 stone steps, round-robin, pitch and pan jitter, armour jingle 35% of running steps |
| Sword swing | Air first, steel second. The hiss rises as the blade passes and the low body gives it weight. | 4 CC0 swishes + a synthesised 190→120 Hz body |
| Sword meets enemy | Weight, not sparkle: a body thump with a short tail. Every third hit adds a steel edge so a combo builds instead of repeating. | CC0 punches and impacts + optional steel ring |
| Enemy hit / death | Hit is short and low. Death is that creature's own voice falling, then the body landing a third of a second later. | see Creature voices below |
| Player hurt | The lowest, most physical sound in the game: a boom, an armour rattle, and a 70 Hz drop under it. It must read as "that cost you". | CC0 heavy impacts + armour + synth sub |
| Loot | Coins are common. Rare adds a glass shimmer. Epic adds a rising third above it — you hear the tier without looking. | CC0 coins and gem + synth triangle overtones |
| Level up | Rising arpeggio on the Hijaz scale, bells not coins. Never confused with loot. | synthesised, 5 notes |
| Boss arrives | The room changes: sub drop, a filtered brass swell, one heavy hit. | synthesised |
| Dungeon air | Never silent. Cave rumble breathing at 0.03 Hz, water drips, torch crackle, and every 24–55 s something moving far away. | synthesised |
| Score | A drone on the root and fifth, an oud-like plucked line in Hijaz (D Eb F# G A Bb C) that never repeats a phrase, frame drum that enters only in combat. Sections change root every 46–78 s. | synthesised (Karplus-Strong strings, noise drums) |

## Creature voices

Three creatures, three voices, all synthesised — no recording of a real animal, nothing that sounds like the same beast with the pitch moved. `sound.growl(e)` and `sound.death(e)` take the enemy and pick its voice; art dresses enemies as ghoul, brute, wraith, and the audio follows the same order.

| Creature | What it is | How it is built | Measured |
|---|---|---|---|
| Ghoul | Wet, mid, hungry. A rasped breath with a body under it. | Two narrow noise bands (≈500 Hz and ≈1400 Hz, Q 7 and 9) with an 11–17 Hz wobble on the first, plus a 100→74 Hz sawtooth under it. Dies downward to 44 Hz with a body fall. | spectral centroid 880 Hz, peak −32.5 dB, most energy under 400 Hz |
| Brute | Big and low. Chest, not throat. | Sub thump at 84→36 Hz, then two detuned sawtooths at 58/61.5 Hz falling to 42 Hz through a 340→160 Hz lowpass, with a short breath so it is not pure tone. | centroid 263 Hz, peak −24.4 dB, the loudest and lowest of the three |
| Wraith | No low end at all. Cold air in the dark. | Highpassed noise at 2.3 kHz plus two gliding sines, 940→540 Hz and 1410→700 Hz, slightly out of tune with each other, with vibrato and a heavy reverb send. It does not fall when it dies, it thins out. | centroid 8.3 kHz, peak −36.4 dB, almost no energy under 400 Hz |

The three are separated by design, not by volume: about 1.7 octaves between the brute and the ghoul's centroid, and another 3.2 to the wraith.



The score is not a file. It is scheduled a fraction of a second ahead from a lookahead scheduler, and every part is chosen at play time: phrases are 3–7 notes from a random walk on the scale, with 2.6–7.5 s of silence between them; the chord centre moves every 46–78 s; the drum pattern only exists while enemies are alive. There is no bar to hear twice.

## Mix

Master → compressor → out at 0.9. Buses: effects 0.85, music 0.62, ambience 0.42. One generated convolution reverb (2.6 s, no download) with sends from every bus, so the room is the same room for a footstep and for the score. Measured on the built page: film bed about 0.05 RMS, combat plus effects about 0.20 RMS, muted 0.00.

## What gameplay code calls

`import { Sound } from './audio.js'` — the class keeps the old name and the old methods (`init`, `tick`, `setMuted`, `footstep`, `strike`, `hit`, `hurt`, `growl`, `death`), so nothing that already calls it changes.

New, for the systems team:

- `loot('common' | 'rare' | 'epic')`
- `levelUp()`, `boss()`, `ui()`, `door()`, `parry()`, `swell()`
- `setMusicMode('menu' | 'explore' | 'combat' | 'boss' | 'cinematic' | 'victory' | 'off')`
- `setIntensity(0 | 1 | 2)` — calm, combat, boss
- `stats()` — for the debug overlay

Story beats, without touching gameplay code: `window.ArbaaStory.beat('firstKill' | 'clear' | 'lowHp' | 'death' | 'loot' | 'level' | 'boss')` or `window.ArbaaStory.line('any line', ms)`.

## The opening film

`src/cinema.js`. Not a video: four camera shots over the live scene, 33 s, four lines of story, a title card, then the camera hands back exactly where the isometric camera wants it (no jump). Enemies are held still by setting their own `stun`, so the enemy loop needs no patch. Skip is on screen the whole time and a tap anywhere after 2 s skips too. `?auto=1` and `?nointro=1` bypass it for tests.

## Still placeholder

- The monster voices are synthesised rather than recorded, so they have no room sound of their own; the reverb send stands in for it. A recording pass is what would make them feel like they are in this cave.
- Combat music is one intensity above calm. A real boss layer needs the boss system to exist first.
- No voice acting. Narration is text.
- No surface variety yet: stone only. Grass, water and wood need a second sprite when there is a second environment.
- The three ogre and beast recordings in the sprite (growl1–3) are no longer used by any event; they stay in the sprite for a future fourth creature or a boss.
