# Last Ember — Master Graphics Upgrade Plan

Goal: turn the current procedural low-poly world into a realistic, cinematic 3D
survival-horror environment while preserving every working gameplay mechanic,
keeping the first download under 25 MB, and testing after each step.

## Current state (inspected Dec 2026)
- **Real CC0 assets already in use** (`public/assets/`): Quaternius Universal
  Animation Library 1 + 2 (86 clips), Modular Character Outfits – Fantasy (4
  clothed rigs), Universal Base Characters (faces + hairstyles), rendered
  head/shoulder portraits, brown/red jacket atlas recolours. ≈ 10.5 MB total.
- **Procedural placeholders still in use** (`src/systems/World.ts`,
  `Resource.ts`, `Campfire.ts`): cone-tier pine trees, 3-sided cone grass tufts,
  dodecahedron boulders, box cabin/watchtower/palisade, canvas-noise ground,
  primitive log/berry resources, cone-flame campfire.
- **Systems ready to build on**: ACESFilmic tone mapping, PCF shadows,
  `UnrealBloomPass` on High, seeded RNG, quality tiers (Low/Medium/High),
  4 camera presets, day/night lerp, occlusion fading, input/touch, audio.

## Step-by-step implementation

### Step 1 — Real PBR surface textures (CC0 Poly Haven)
- Download `forest_ground_04` (diffuse, normal, roughness), `brown_mud_leaves_01`,
  `knotted_pine_bark`, `mossy_rock`, `oak_wood_planks`, `leafy_grass`.
- Resize to 512 px + WebP (quality 80): ≈ 40–80 KB per map; ~1.5 MB total.
- Replace the canvas ground/clearing textures, cabin/tower wood, log/rock
  materials with PBR `MeshStandardMaterial` maps + normal/roughness.

### Step 2 — Real forest geometry (CC0 Poly Haven models)
- Fetch `fir_sapling`, `tree_stump_01`, `rock_moss_set_01`, `fern_02`,
  `grass_medium_01`, `dead_tree_trunk`; simplify to game-ready LODs with
  `gltf-transform simplify` + `webp` + `meshopt`, target < 4 MB total.
- Build a realistic instanced pine tree from a bark-textured tapered trunk,
  layered branch whorls and alpha-tested needle clusters (real needle texture),
  with 2 LODs and distance culling; replace cone-tier trees.
- Replace cone grass with instanced real grass/fern clumps, dodecahedron rocks
  with photogrammetry mossy rocks, and decorate the clearing with stumps/logs.
- Upgrade cabin / watchtower / palisade with PBR wood planks, stone foundations,
  window glow, and progressive build stages (Step 5).

### Step 3 — Spectacular campfire & combat VFX
- Shader-driven animated flame planes + additive ember particles + layered
  volumetric smoke billboards; fuel-scaled intensity; dynamic fire shadows.
- Richer hit sparks, axe chop wood chips, berry leaf burst, boss slam dust
  shockwave, arrow trails, damage telegraphs.

### Step 4 — Cinematic lighting, weather & atmosphere
- Sky gradient dome with sun/moon glow, god-ray haze planes, layered distance
  fog, moonlight shafts, sunrise/sunset/dawn grading, stronger night vignette.
- Wind sway on tree branches and grass (vertex/instance update), rain particles
  + wet ground sheen during storms, lightning flashes.
- Add `Ultra` quality tier and tune Low/Medium/High shadow/particle/LOD budgets.

### Step 5 — Survival action animations & home building
- Wire existing UAL clips and additional UAL clips (`TreeChopping_Loop`,
  `Pickup`, `Crouch`, `Hammering` / crafting) to:
  - chopping trees for wood (axe swing + wood-chip VFX + tree shake/fall),
  - picking berries/fruit from bushes/trees (reach/crouch + leaf burst),
  - **building home by cutting trees**: deposit wood at the cabin site to
    advance visible construction stages (foundation → walls → roof → lit windows)
    with chopping/building animations and progress HUD.
- Preserve current walk-over wood/berry pickup as fallback so balance tests pass.

### Step 6 — UI / camera polish
- Four camera presets: Third-Person Close, Third-Person Wide, Cinematic,
  First-Person; keep `C` cycling and settings dropdown.
- Refine dark cinematic HUD with circular portrait avatar, crisp iconography,
  warm amber accents; keep 854×480 and mobile layouts overlap-free.

## Asset provenance & reporting
Every external asset is CC0 (Quaternius / Poly Haven), recorded in `CREDITS.md`.
Generated assets: composite head/hair GLB, jacket recolor textures, portrait
renders, pine needle branch card, procedural campfire flame sprite, sky/flame
shaders, rain streaks, backpack/heart badge accessories.

## Implementation status (Dec 2026)
- **Step 1 — DONE**: real Poly Haven PBR ground, bark, rock and wood plank maps
  applied to ground, clearing, trees, cabin, watchtower, palisade, rocks, logs
  and resource nodes.
- **Step 2 — DONE**: real CC0 photogrammetry ferns, grass clumps, mossy rock
  clusters, stumps and fallen logs instanced across the clearing; tall pine
  forest rebuilt from bark-textured trunks and three crossed alpha-tested needle
  cards (real PBR bark, generated needle card); wind sway added.
- **Step 3 — DONE**: additive turbulent flame billboards, 64 embers, 28 smoke
  puffs, PBR stones/logs, fire light shadows on High/Ultra, fuel-scaled light.
- **Step 4 — DONE**: gradient sky dome with sun/moon halo, deeper atmospheric
  fog, night storm rain + lightning + wet ground, Ultra quality tier, four camera
  modes including Cinematic and First-Person (`V`), wind animation.
- **Step 5 — DONE**: `E` interactions with animation clips — `TreeChopping_Loop`
  chopping trees for wood (with tree shake + wood-chip VFX), `PickUp_Table`
  picking berries/fruit (fruit-bearing trees added), `TreeChopping_Loop` build
  animation depositing 3 wood per stage across 4 visible cabin repair stages
  culminating in a lit home; context hint in HUD. Walk-over pickup preserved.
- **Step 6 — DONE**: controls/hint updates, icon portrait HUD, 854×480 layout
  verified overlap-free.

### Amazon rainforest expansion (Blender 5.3)
- Authored `public/assets/amazon/jungle.glb` (3 buttress-root broadleaf trees, 2 palms,
  2 undergrowth clusters with hanging vines) and `public/assets/amazon/wildlife.glb`
  (4 animated animals: macaw, capybara, caiman, blue morpho butterfly) in Blender
  5.3 headlessly via `scripts/build-amazon.py`; leaf/frond alpha cards generated in-project.
- World now renders a dense Amazon rainforest around the clearing with a winding
  animated river (shader water, foam, mud banks, lily pads), wading slowdown,
  river drinking (`E`), and ambient animated wildlife; ForestMap shows river,
  wildlife and trees.

### Still procedural / candidate future replacements
- Cabin/watchtower/palisade geometry is still box/cone based (now PBR-textured,
  with 4 progressive repair stages); could be swapped for a CC0 cabin model.
- Berry bush and wood log resource geometry is merged primitives (now PBR-textured).
- Campfire shadow-casting light uses a single shadow map; area-light style
  multi-bounce GI is not feasible in WebGL without a major renderer rewrite.
- No screen-space ambient occlusion (SSAO) pass; would cost mobile performance.
