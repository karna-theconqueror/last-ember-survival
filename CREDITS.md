# Credits & Asset Licences

## 3D Characters & Animations

| Asset | Source | Licence | Files |
|---|---|---|---|
| Universal Animation Library 2 [Standard] (43 rigged animations on universal humanoid rig, incl. `Zombie_Walk_Fwd_Loop`, `Zombie_Scratch`, `Zombie_Idle_Loop`, `Sword_Regular_A`, `TreeChopping_Loop`, `OverhandThrow`, `Hit_Knockback`, `Walk_Carry_Loop`, `Idle_No_Loop`, `Consume`, `Shield_Dash`, `LayToIdle`) | [Quaternius — Universal Animation Library 2](https://quaternius.com/packs/universalanimationlibrary2.html) / [itch.io](https://quaternius.itch.io/universal-animation-library-2) | **CC0 1.0 Universal** (free for personal, educational and commercial use; no attribution required, credited here anyway) | `public/assets/characters/animations.glb` |
| Universal Base Characters [Standard] — `Superhero_Male_FullBody` and `Superhero_Female_FullBody` (rigged humanoid bases used for Scout, Lumberjack, Medic, Hunter, zombies and Brute boss with tint/emissive variations) | [Quaternius — Universal Base Characters](https://quaternius.com/packs/universalbasecharacters.html) / [itch.io](https://quaternius.itch.io/universal-base-characters) | **CC0 1.0 Universal** | `public/assets/characters/survivor-male.glb`, `public/assets/characters/survivor-female.glb` |

All GLB files were converted and compressed with `@gltf-transform/cli`
(`EXT_meshopt_compression`, `KHR_mesh_quantization`, WebP textures at 512 px)
from the original CC0 packs; total character asset size ≈ 2.5 MB.

## Libraries & Tools

- **Three.js** (MIT) — 3D rendering, GLTFLoader, MeshoptDecoder, post-processing bloom.
- **meshoptimizer** (MIT) — `EXT_meshopt_compression` decoding and GLB compression.
- **Vite**, **TypeScript**, **Playwright** — build, language and browser tests.

## Notes

- No Mixamo assets are bundled: Mixamo requires an account and its licence permits
  game use but forbids redistributing raw character files in an asset pack. If you
  want Mixamo characters, download them yourself and drop the GLBs into
  `public/assets/characters/`.
- The C++ / Godot repositories you listed (WickedEngine, JoltPhysics, Effekseer,
  Terrain3D, godot_voxel, material-maker, recastnavigation, ozz-animation,
  humano.it) are not part of this Three.js browser build. `meshoptimizer` is used
  directly; `FastNoiseLite`, `effekseer` WebGL and `recast.js` remain optional
  browser-compatible additions.
