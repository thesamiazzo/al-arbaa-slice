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
