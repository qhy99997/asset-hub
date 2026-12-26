---
name: asset-hub
description: Unified workflow for searching, inspecting, downloading, and preparing 3D assets, PBR materials, and HDRIs via the `asset-hub` MCP (combining Poly Haven/ambientCG/Kenney/Quaternius CC0 libraries and Quixel Megascans/Fab.com) for Godot 4 and Blender.
---

# Asset Hub Workflow

Use the `asset-hub` MCP tools whenever a task needs real 3D models, PBR textures/materials, foliage, or HDRI environment maps instead of building crude placeholder geometry.

## 1. Tool Routing

| Need | Preferred Tool(s) | Notes |
| :--- | :--- | :--- |
| Check backend health / Fab auth | `asset_hub_status` | Run first when unsure if Fab session is synced |
| Cross-source search | `asset_unified_search` | Searches free CC0/CC-BY libraries and Fab together |
| HDRIs (sky, studio, indoor) | `search_assets` (`kind: "hdri"`) → `get_asset` | Poly Haven CC0, zero login, direct URLs |
| General PBR materials (brick, wood, ground, metal) | `search_assets` (`kind: "material"`) → `get_asset` | Poly Haven / ambientCG CC0, fast, OpenGL-friendly |
| Stylized / game-kit / rigged GLB models | `search_assets` (`kind: "model"`, `glb_only: true`) → `get_asset` | Kenney, Quaternius, Smithsonian, SimReady, ABO |
| Photorealistic scans, foliage, debris, architecture | `fab_search` → `fab_inspect` → `fab_download` | Quixel Megascans & Fab.com (free or already-owned only) |
| Check already-owned Fab packs | `fab_library` | Lists items saved in the user's Fab library |
| Reuse downloaded Fab assets offline | `fab_cache_list` | Always check before re-downloading |

## 2. Downloading & Safety Rules

- For Fab assets, **always** inspect with `fab_inspect` first to verify entitlement (`free` / `already_owned`) and pick the right format/tier (`gltf` preferred for Godot, medium/low tier or LOD1–LOD3 for real-time games).
- Never attempt to purchase paid assets or bypass Cloudflare/CAPTCHA checks. If `fab_search`/`fab_download` reports unauthenticated or `VERIFICATION_REQUIRED`, stop and ask the user to sync their Fab session (via the companion extension or CLI login).
- For non-CC0 results from `get_asset` (e.g. CC BY 3.0/4.0), preserve the returned credit line in the project's credits file.

## 3. Preparing Assets for Godot 4

1. **Preferred format**: `.glb` / `.gltf`. If only FBX/OBJ is available or polygon count is too high, process in Blender first (decimate/LOD, bake if needed, export `.glb`).
2. **Normal maps**: Quixel Megascans textures often use DirectX (`Y-`), whereas Godot 4 expects OpenGL (`Y+`). If surface bumps look inverted, flip the green (`Y`) channel.
3. **Foliage**: On leaf/plant materials in Godot 4, set `Transparency` to **Alpha Scissor** and `Cull Mode` to **Disabled**.
4. **Target directory**: Copy finalized assets into the Godot project's `res://assets/` folder (or pass `outputDir` to `fab_download`).
