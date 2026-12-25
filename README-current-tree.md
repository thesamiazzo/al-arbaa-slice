# current-tree — the tree that actually builds staging/play

This branch exists because the readable `.js` sources on `main` are BEHIND the page that is live.
Cutting a patch against them deletes newer work. Read this before you touch anything.

## What is authoritative here

| file | what it is |
|---|---|
| `index.html` | **The exact page that is live at /staging/play/ (v176 buttons, 1,448,284 bytes, md5 bca21ae5a7e8db9ced8377dbd0639d5d).** One file: three.js, the character meshes, the bundle and the sound module are all inlined. |
| `dist/slice.js` | The pristine bundle (1,360,241 bytes) the page's `<script>` block is made from. This is where the rooms, the boss (420 hp), the shop and the save state actually live. |
| `template_slice.html` | The HTML shell the bundle is poured into (`__BUNDLE__` marker). |
| `patch.js` | Everything added at build time, in readable form: the camera (orbit, wall pull-in, combat pull-in), auto-attack, the door hint, the button layout CSS, the target panel. |
| `build.py` | Takes an `index.html`, applies the documented bundle edits and injects `patch.js`. It never rebundles. |
| `build_consolidated.py` | The full recipe: bundle + template -> page -> one sound module -> label. |

## What is NOT here, and why it matters

`slice.js`, `systems.js`, `ui.js`, `characters.js`, `dungeon.js`, `cinema.js` on `main` are the old
readable sources (git HEAD v160). They do **not** contain the boss, the three rooms, the shop or the
save state that the live page has. They are not the source of the live page. Do not patch them, do not
diff against them, do not assume the live page matches them.

The readable source for the current bundle is not on `main` and is not in this branch. If someone needs
to edit behaviour that lives inside the bundle (rooms, boss, shop, save), the honest options are:
edit `dist/slice.js` directly, or recover the readable sources from whoever holds them. That is an open
question for the lead, not something to guess at.

## How to build

    python3 mkhtml_slice.py                     # dist/slice.js + template_slice.html -> index.html
    python3 build_consolidated.py '<label>' patch.js <outdir>

`build_consolidated.py` reproduces the live page byte for byte from this branch: rebuilding v176 from
`index.html` + `patch.js` gives md5 `bca21ae5a7e8db9ced8377dbd0639d5d`. Check that md5 before you send
anything for publishing.

## What the game engine expects from a character mesh

Measured on the live build (the enemy objects expose their animation actions and skeleton nodes):

    clips: Idle_Loop, Walk_Loop, Run_Loop, Sword_Attack, Death01, Hit_Chest,
           Guard, Guard_Hit, Dodge, Jump_Loop, Fall_Loop, Roll
    nodes: CharacterArmature, Root, Body, Hips, Abdomen, Torso, ShoulderL/R,
           UpperArmL/R, LowerArmL/R, FistL/R, Neck, Head, Face, and a node named "sword"

An enemy mesh must be skinned to that skeleton and carry those clip names, or it will stand still.
The game hides the `sword` node on enemies, so a mesh without one is fine, but a mesh with a different
skeleton needs a retarget step in the code before it will animate.

## Who publishes

One publisher for `/staging/play/`: the game lead. Send the lead `patch.js` (or the built
`index.html`) plus the md5 you expect; the lead publishes, checks the bytes served from the URL, and
reports back. Do not publish to `/staging/play/` from two places.
