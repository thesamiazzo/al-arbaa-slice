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

## Telegraphs, and the boss's three phases

Built and measured, and wired for the enemies that exist: on the deployed page the shielder (650 ms), the archer (700 ms), the bolt (1000 ms) and the charger (900 ms) all call `windup(kind, ms)` at the start of the telegraph and `release(kind)` at the payoff. The splitter and the boss are in the game and do **not** call either yet; see "Boss and splitter" below for exactly what fires today. The grammar is decided once here instead of six times, so a new behaviour only has to call two functions.

One grammar for all of them: a wind-up **rises** and gets tighter, the release **falls** and lands. The player learns that once and it works for every enemy; the timbre is what says which one is about to hit. `sound.windup(kind, ms)` stretches to whatever telegraph length the behaviour actually gives it, `sound.release(kind)` fires the payoff, `sound.bossPhase(1|2|3)` marks the boss's stages.

Measured on each sound rendered on its own through an offline context, then analysed: peak level, and the spectral centroid of the first third of the sound against the last third.

| Telegraph | wind-up peak | centroid start → end | release peak | release centroid | reads as |
|---|---|---|---|---|---|
| shielder | -15.5 dB | 431 → 583 Hz | -11.3 dB | 188 Hz | plate turning, then a clang that does nothing |
| charger | -14.2 dB | 89 → 126 Hz | -12.7 dB | 109 → 85 Hz | hooves speeding up, then the wall |
| archer | -19.4 dB | 771 → 1742 Hz | -15.8 dB | 2975 → 2031 Hz | a string drawn, then the snap and the arrow leaving |
| wraith bolt | -14.1 dB | 5925 → 6302 Hz | -10.2 dB | 3579 → 9946 Hz | cold charge, then the bolt away |
| splitter | -17.0 dB | 918 → 1492 Hz | -12.6 dB | 348 Hz | something about to tear, then the tear and two small voices |
| boss | -16.2 dB | 2003 → 8026 Hz | -12.7 dB | 112 Hz | the room itself winding up |
| boss phase 1 | -12.2 dB | 111 → 179 Hz | | | low and heavy, the creature arriving |
| boss phase 2 | -9.9 dB | 105 → 2406 Hz | | | the same creature out of tune, armour scraping |
| boss phase 3 | -8.0 dB | 941 → 6125 Hz | | | a high cluster over a heartbeat, the most pressure in the game |

Every wind-up rises, and every release is 1.5–7 dB louder than its wind-up, so the payoff is never quieter than the warning. No two end anywhere near each other: 126 Hz for the charger, 583 for the shielder, 1492 for the splitter, 1742 for the archer, 6302 for the bolt, 8026 for the boss.

What I could not do: hear any of it. These are the numbers the design is held to, not a substitute for listening. If one sounds wrong in the hand, the fix is a gain or a filter, not a rebuild.

## Mix

Master → compressor → out at 0.9. Buses: effects 0.85, music 0.62, ambience 0.42. One generated convolution reverb (2.6 s, no download) with sends from every bus, so the room is the same room for a footstep and for the score. Measured on the built page: film bed about 0.05 RMS, combat plus effects about 0.20 RMS, muted 0.00.

## What gameplay code calls

`import { Sound } from './audio.js'` — the class keeps the old name and the old methods (`init`, `tick`, `setMuted`, `footstep`, `strike`, `hit`, `hurt`, `growl`, `death`), so nothing that already calls it changes.

New, for the systems team:

- `loot('common' | 'rare' | 'epic')`
- `levelUp()`, `boss()`, `ui()`, `door()`, `parry()`, `swell()`
- `setMusicMode('menu' | 'explore' | 'combat' | 'boss' | 'cinematic' | 'victory' | 'off')`
- `setIntensity(0 | 1 | 2)` — calm, combat, boss
- `windup('shielder' | 'charger' | 'archer' | 'bolt' | 'splitter' | 'boss', ms)` and `release(same)` — the telegraph grammar above
- `bossPhase(1 | 2 | 3)`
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

## Boss and splitter, now that they exist

Both are in the spawn table on the deployed page (boss 420 hp, `heavy`, `boss`; splitter 85 hp, `splitter`, and its death spawns two `small` splitters). Neither calls `windup` or `release`: their telegraph lengths are 1.15 s (boss) and 0.5 s (splitter), but the only `windup` call they ever produced was 900 ms, which is the charger's. So their telegraphs were silent, and their deaths all played the ghoul voice, because the game calls `death()` with no argument.

Two of those three gaps close in `audio.js` alone, because the enemy object is already passed to `growl`:

| Moment | What the game calls | What it sounds like now | Measured |
|---|---|---|---|
| Boss or brute winds up | `growl(enemy)`, `attacking` still 0 | the creature's long voice, falling | boss telegraph −10.4 dB, centroid 101 → 81 Hz, 0.33 s |
| The same enemy swings | `growl(enemy)`, `attacking` 0.5 | a short bright bark, rising | −10.9 dB, centroid 166 → 1113 Hz, 0.12 s (3× shorter, an octave and a half brighter) |
| Boss crosses half health | `enraged = true`, then `growl(enemy)` | the phase sound: everything drops an octave, three saws swell, a shriek over it | −5.1 dB, centroid 71 → 248 Hz, 0.65 s active; the loudest thing in the fight |
| Splitter dies | `death()` — **no argument** | still the ghoul voice, and the tear does not play | the tear is built and measures −11.3 dB, centroid 180 → 715 Hz |

The splitter tear needs one token from gameplay: `Ae.death(o)` instead of `Ae.death()`. It is the same enemy object the loop already holds, and passing it also fixes every other creature's death, which today all sound like a ghoul. Once that is in, a splitter death plays its own voice, then the tear, then the two halves leaving it.

Still missing on the gameplay side, and not something audio can infer:

- `sound.windup('boss', ms)` and `sound.release('boss')` on the boss's own telegraph and hit. Its wind-up is currently announced by `growl`, which is a voice, not a warning.
- `sound.windup('splitter', ms)` and `sound.release('splitter')` on the splitter's attack, if it gets one.
- A third phase has no code to hook: the only stage change in the game is the single `enraged` flag at half health. `bossPhase(3)` exists and is measured, waiting for a second threshold.

## The end of the run

Three things now carry the last minute of a dungeon, and all three are measured on their own through an offline context.

| Moment | Built from | Measured |
|---|---|---|
| The boss winds up | the room's low swell (38 to 96 Hz rising under it) added under the existing breath, plus a 34 to 52 Hz sine for the floor | peak -14.9 dB, centroid 197 to 7281 Hz, 37% of the energy under 400 Hz (was 23%, so it now has a body) |
| The boss dies | its own voice dying, then the ground going out: 58 to 19 Hz sine, 44 to 16 Hz saw, falling stone, a heavy body at 0.35 s and a boom at 0.5 s, and a minor third held 4.2 s behind it | peak -4.8 dB, 1.58 s active, centroid 78 to 148 Hz, 99% under 400 Hz. That is 5.6 dB louder and 3.7x longer than any other creature death, which is the point: nothing else in the game should sound like the end of it |
| Finishing the run | a hijaz cadence on the same pluck as the score, seven notes up to the octave, landing on a chord at 3.65 s, over a drone at the root | peak -11.0 dB, 2.65 s active, centroid 358 to 887 Hz rising. Bright where the death is low, so the ending does not sound like more fighting |

When the ending plays, the score stops writing for nine seconds (`_quietUntil`) rather than being turned down, so the cadence is not fighting a melody that is still choosing notes underneath it.

`victory()` is public. The game has no end-of-run state yet, so nothing calls it: what fires it today is the boss's death followed by a check, twice a second for six seconds, that no enemy is left standing. If enemies respawn in room three, that check never passes and the cue never plays. The moment the game grows a real cleared state, one line, `sound.victory()`, replaces the guess.

Still not wired, and unchanged: the splitter's own attack has no wind-up, and there is no second boss threshold for `bossPhase(3)`.
