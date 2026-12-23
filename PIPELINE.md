# Shared build pipeline

One build, one URL: https://thesamiazzo.github.io/al-arbaa-slice/
Repo: https://github.com/thesamiazzo/al-arbaa-slice (public, GitHub Pages from main, root).

## Rules
- Work on your own branch. The lead merges to main and deploys. Never force-push main.
- First load must stay under 2 MB. Measured, not assumed: cold load, cache disabled, throttled to 1.6 Mbps / 150 ms.
- Every third-party asset gets one line in LICENCES.md: asset, source URL, licence, date added. Nothing unverified lands.
- No new character, setting or art-pipeline decision without the lead taking it to Mohamed.
- A competitor study ends in a change to this build, not a report.

## How the current build is made
- `index.html` is the whole game: three.js, the character meshes and the animation set are inlined into one file, so there is one request and no asset waterfall on a slow connection.
- Source that produced it lives with the lead; ask for the current tree before you rewrite anything.

## Mesh budget and the decimator
`cluster_dec.py` rebuilds a skinned GLB at a fraction of its size: vertex clustering on a grid, averaged positions/normals/UVs, merged skin weights, quantised normals/UVs/joints/weights, base-colour textures re-encoded at 160 px, unused materials and images dropped.

    python3 cluster_dec.py in.glb out.glb 34

The last number is the grid resolution along the model's longest axis. 34 gave 14.6k triangles at 450 KB for the hero; 90 on a low-poly orc gave 5.4k triangles at 168 KB. Lower number, smaller file, softer silhouette. Check the frame at phone size before you ship it - it is easy to over-decimate hands and faces.

Character build order that worked: merge the outfit parts onto the base body with the same rig, trim the naked body to head/neck/hands, then decimate, then re-encode textures.

## What is placeholder right now
- Enemy is the hero mesh in a dark steel tint, not a distinct silhouette.
- Braziers, torches, banners and the room are primitive geometry with sprite fire.
- Hero face is a gold mask under the helm.
- Six animation clips only: idle, walk, sword attack, punch, hit, death.
- No loot, gear, inventory, shop, save, or second room.

## Verified numbers on the current build
1,494,393 bytes for the whole first load. Fast 3G cold load: 11.8 s to playable, 6 requests. 157k triangles, ~292 draw calls at rest.

---

# Deploy and integration traps — game lead, 23 Dec 2026

Three deploys failed in one morning across two projects, and all three were an upload or an
edit doing something other than what it looked like. Read this before touching the live page.

## Deploy recipe that works

1. Build, then copy the result to a file whose name is exactly `index.html`.
2. Fresh config-h lease with `--save-cookies`. A reused lease stages the file under a
   duplicate name.
3. On the upload page: **fill the commit summary FIRST, then attach the file, then commit.**
   Upload first and fill the summary after, and the page drops the staged file: the commit
   POST returns HTTP 400 behind a "This page isn't working" page and nothing lands.
4. **Read the commit's file list on the API before reporting anything.** If the file in the
   commit is not `index.html`, nothing landed, whatever the commit message says. This is how
   a stray `index (2).html` was caught: the upload button ADDED a duplicate next to the real
   file instead of replacing it, Pages had nothing to rebuild, and the missing page looked
   exactly like Pages lag for eight minutes.
5. Verify the commit-pinned raw file: `raw.githubusercontent.com/<owner>/<repo>/<sha>/index.html`
   for byte size and md5. A cache-buster on the unpinned raw URL does not defeat the CDN
   cache — pin the sha. Then poll the live URL for the same byte size.
6. Record page byte size, md5 and build tag every time. They are the only proof that the
   page serving is the page you built.

## Never delete the entry file to replace it

Deleting `index.html` and re-uploading it works only if Pages does not build in the gap. It
built nothing in the fifteen seconds it was missing, and that was luck: a build in that window
404s the whole game for anyone who opens it. The safe sequence is: delete the stray duplicate,
edit `index.html` in place (or upload over it once the duplicate name problem is understood),
commit, then check the commit's file list.

## Character models

- 32-joint rig; clips target bones, not meshes.
- Skin weights are stored on a 0-255 scale, not 0-1. A straight re-skin onto the shipped
  skeleton collapses the body.
- The node pose is not the bind pose (root scale 0.006, armature 100 with -90 X, Z-up bind
  space). Measure in world space at runtime; never trust node transforms for placement.
- Every primitive carries its own Skeleton object pointing at the same 32 bones. Group meshes
  by the bones, never by `skeleton.uuid`, or nothing merges.
- Every armour plate carries its own material instance. Group by what the material looks like
  (type, colour, maps, roughness, metalness, emissive, transparency, vertex colours, side),
  never by material identity.
- A character arrives as ~105 meshes. `mergeChar()` in patch.js welds them per character:
  hero 105 -> 12 visible meshes, enemies 105 -> 12-19, room with six enemies 716 -> 139 draw
  calls, triangles unchanged.

### The index-buffer trap

A merged character has more than 65,535 vertices. Build the merged index list as a Uint32Array
and wrap it in the source geometry's index attribute (Uint16) and every index past 65535 is
silently truncated: the model renders as **a knight made of floating boxes**, with a plausible
draw-call count and no console error. Pass a plain array to `geometry.setIndex()` and let
three.js choose the width. The symptom is the tell — check the frame, not the counter.

## Things the bundle does

- It builds its own procedural gold helm on the head bone (six `HeroHelm*` nodes, repositioned
  every frame). Hide every node matching `/^HeroHelm/` when the model brings its own helmet.
  Hiding only the last match is a trap: `HeroHelm_Fin` is already hidden by art.js, so the
  parent `HeroHelm` stays visible as a big gold bell.
- DOM overlays above the WebGL canvas never paint here. Gameplay effects go in the 3D scene;
  the v165 DOM ground ring is dead code for that reason.
- `window.__THREE__` is a version string, not the library. Take constructors off live scene
  objects.
- The head bone carries a 0.603 world scale; divide it out of anything sized in metres.

## The hero's ember eyes

The model's own `Knight_Eye_Helm_Glow*` meshes sit behind the brow liner and never read. Two
additive quads parented to the head bone do: 0.086 x 0.044 m, emissive ff5410 at 2.0,
toneMapped false, tipped up ~20 degrees for a high camera, rotated by the head's own quaternion
so they stay on the visor band when he turns. Judge them at the game camera distance, never in
a close bright render.

## Harness facts

- Load with `?auto` or the title screen blocks the view.
- Globals: `__hero`, `__enemies`, `__scene`, `__cam` (yaw/pitch/dist), `__perf` (fps, tris,
  calls), `__sys.debug.teleport(x, z)`, `__patchLog`, `__eyes`, `__mergeLog`.
- Camera yaw 0 is behind the hero, PI is in front. To face him, compute `atan2(fwd.x, fwd.z)`
  from the head bone's world quaternion.
- Software rendering runs at 1.5-2.5 fps: a screenshot 500 ms after a change captures the frame
  BEFORE it. Wait 2.5 s or the comparison is meaningless. A software frame time is not a phone
  number — report draw calls and the in-game counter, and say the frame time is unmeasured.
