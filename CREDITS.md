# Credits & Asset Licences

## 3D Characters & Animations

All character GLBs use Quaternius's **universal 65-joint humanoid rig** and are
compatible with the shared animation clips. Scout uses the male model and Medic
stays female; each survivor, zombie type and boss has a distinct outfit/tint.

| Asset | Source | Licence | Files |
|---|---|---|---|
| Universal Animation Library 2 [Standard] (43 clips incl. `Zombie_Walk_Fwd_Loop`, `Zombie_Scratch`, `TreeChopping_Loop`, `Sword_Regular_A`, `Hit_Chest`, `Consume`) | [Quaternius — UAL2](https://quaternius.com/packs/universalanimationlibrary2.html) / [itch.io](https://quaternius.itch.io/universal-animation-library-2) | **CC0 1.0 Universal** (personal, educational and commercial use) | part of `public/assets/characters/animations.glb` |
| Universal Animation Library [Standard] (43 clips incl. `Idle_Loop`, `Walk_Loop`, `Sprint_Loop`, `Death01`, `Roll`, `Pistol_Shoot`) | [Quaternius — UAL1](https://quaternius.com/packs/universalanimationlibrary.html) / [itch.io](https://quaternius.itch.io/universal-animation-library) | **CC0 1.0 Universal** | part of `public/assets/characters/animations.glb` (86 clips total) |
| Modular Character Outfits – Fantasy [Standard] (`Male_Ranger`, `Female_Ranger`, `Male_Peasant`, `Female_Peasant` — fully clothed outfits) | [Quaternius — Modular Character Outfits Fantasy](https://quaternius.com/packs/modularcharacteroutfitsfantasy.html) / [itch.io](https://quaternius.itch.io/modular-character-outfits-fantasy) | **CC0 1.0 Universal** | `public/assets/characters/{male_ranger,male_peasant,female_ranger,female_peasant}.glb` |
| Universal Base Characters [Standard] (male/female faces, `Hair_SimpleParted`, `Hair_Beard`, `Hair_Buns`, `Hair_Long` rigged to the Head bone) | [Quaternius — Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) / [itch.io](https://quaternius.itch.io/universal-base-characters) | **CC0 1.0 Universal** | `public/assets/characters/heads.glb` |
| Rendered head-and-shoulders portraits for the survivor cards and HUD avatar | Generated from the above CC0 GLBs in this project | Derivative of CC0 assets | `public/assets/portraits/*.png` |
| Brown / red jacket recolours and white heart badge | Derived in this project from the CC0 ranger atlas (no Red Cross emblem) | Derivative of CC0 assets | `public/assets/characters/textures/{brown,red}.webp` |

Compression: outfit and head GLBs use `gltf-transform resize` (384 px) and `webp`
(quality 80) — meshopt quantization was intentionally skipped on skinned meshes
because it corrupted their modular outfit parts. `animations.glb` uses
`EXT_meshopt_compression`. Total character assets ≈ 11.9 MB.

## Environment (Poly Haven, CC0)

| Asset | Source | Licence | Files |
|---|---|---|---|
| `forest_ground_04`, `brown_mud_leaves_01`, `knotted_pine_bark`, `mossy_rock`, `oak_wood_planks`, `leafy_grass`, `brown_leather`, `poly_wool_herringbone`, `forest_leaves_03` (diffuse/normal/roughness/mask, resized to 512 px WebP) | [Poly Haven](https://polyhaven.com/textures) | **CC0 1.0 Universal** | `public/assets/textures/*.webp` |
| `fern_02`, `grass_medium_01`, `rock_moss_set_01`, `tree_stump_01`, `dead_tree_trunk` (1k glTF → GLB, 384 px WebP + meshopt) | [Poly Haven](https://polyhaven.com/models) | **CC0 1.0 Universal** | `public/assets/env/{fern,grass,rocks,stump,log}.glb` |
| Pine needle branch card (`pine_branch.webp`) and campfire flame sprite, procedural sky/flame shaders, rain streaks | Generated in this project | Original / CC0 derivative | `public/assets/textures/pine_branch.webp`, `src/systems/{World,Campfire}.ts` |
| Amazon rainforest kit (34 kapok/canopy/palm/understory/fern/grass/bank meshes), 8,031 scatter instances and terrain height grid | User-supplied Blender 5.3 scene `C:\Users\HANMANTH\Downloads\amazon_full_forest (5).blend` (procedurally generated), exported via `scripts/export-blend-forest.py` and meshopt-compressed | User-supplied original (creator: user) | `public/assets/amazon/{blend-templates.glb,blend-layout.json,blend-terrain.json}` |
| Amazon rainforest trees, palms, undergrowth (`jungle.glb`), cabin/watchtower (`structures.glb`) and animated macaw / capybara / caiman / butterfly (`wildlife.glb`) | Authored in **Blender 5.3** via `scripts/build-amazon.py`, using CC0 Poly Haven bark/wood/rock textures and generated leaf-card textures | Original / CC0 derivative | `public/assets/amazon/*.glb`, `public/assets/textures/{jungle_leaves,palm_frond}.webp` |
| Animated Amazon river water shader, banks, lily pads and river/wildlife map layer | Generated in this project | Original | `src/systems/{World,ForestMap}.ts`, `src/entities/Wildlife.ts` |

Total first download ≈ 15.3 MB (assets + JS/CSS), under the 25 MB budget.

## Libraries & Tools

- **Three.js** (MIT) — 3D rendering, GLTFLoader, MeshoptDecoder, post-processing bloom.
- **meshoptimizer** (MIT) — `EXT_meshopt_compression` decoding and animation compression.
- **gltf-transform** (MIT) — GLB conversion and texture compression.
- **Vite**, **TypeScript**, **Playwright** — build, language and browser tests.

## Notes

- No Mixamo assets are bundled: Mixamo requires an account and its licence permits
  game use but forbids redistributing raw character files in an asset pack.
- The C++ / Godot repositories you listed (WickedEngine, JoltPhysics, Effekseer,
  Terrain3D, godot_voxel, material-maker, recastnavigation, ozz-animation,
  humano.it) are not part of this Three.js browser build. `meshoptimizer` is used
  directly; `FastNoiseLite`, `effekseer` WebGL and `recast.js` remain optional
  browser-compatible additions.
