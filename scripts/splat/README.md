# Plant library scripts

The plant library is the folder `public/splats/`: one splat model (`.ply`) per species plus `library.json`, which
lists them with their measurements. The 3D view draws these when **Layers → 3D view → Plant models** is on.

## Add a generated model

After downloading a `.ply` from TripoSplat (see `scripts/splat-test/README.md`):

```
npm run splat:add -- "D:\Vibe Coding\SplatTest\reed.ply" --species reed_avocado
```

What it does: drops junk blobs (nearly invisible, far larger than the plant, floating away from it), works out which
way is up, measures the ground level, trunk position, height and canopy width, copies the cleaned file to
`public/splats/reed_avocado.ply` and lists it in `library.json`. It prints what it found. If the tree lies on its
side in the 3D view, run it again with `--up +y` (or `-y`, `+z`, `-z`, `+x`, `-x`).

Then reload the app. Every tree of that species now uses the model, scaled so its canopy is exactly as wide as the
plan says, each turned by a fixed amount of its own.

Species ids: `reed_avocado`, `fuerte_avocado`, `cheena_jackfruit`, `black_mulberry`, `flora_gold_apricot`,
`cara_cara_orange`, `santa_teresa_lemon`, `white_madeira_fig`, `garden_rose`, `lavender_lady_lilac`, `grape`.

Other options: `--id name` (keep several models of one species; the default id is the species id, so adding again
replaces it), `--no-clean`, `--note "text"`.

## Stand-ins

```
npm run splat:placeholders
```

Writes a rule-drawn stand-in tree for every species (right size, leaf-green color, no likeness). They are already in
`public/splats/`. A real model always replaces its species' stand-in; the stand-in file can stay.
