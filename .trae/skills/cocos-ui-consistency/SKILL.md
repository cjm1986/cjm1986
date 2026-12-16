---
name: cocos-ui-consistency
description: Adjust Cocos Creator game UI and matching design canvases with minimal code changes, preserved real entry points, and static verification. Use for Chinese UI renames, icon replacement, main-menu or battle HUD layout, or applying a selected design variant. Do not use for gameplay balance, save schema, gacha odds, or release uploads.
---

# Cocos UI Consistency

Apply UI changes to this Cocos Creator 3.8.8 + TypeScript project without turning a visual request into gameplay or save-data work.

## 1. Identify the rendering surface first

- Use `Grep` for the visible Chinese text and `LS`/`Read` around the matching screen builder. Do not assume `.scene` contains every control.
- `assets/scripts/GameRoot.ts` owns the main menu and most overlay pages, including shop, gacha, account growth, and the weapon/matrix screen.
- `assets/scripts/Battle.ts` owns the in-battle HUD and its separate training layout. Main-menu changes do not automatically apply in battle.
- Reusable growth definitions and upgrade formulas live in files such as `AccountGrowth.ts`, `MatrixGrowth.ts`, and `SaveData.ts`. Read them, but do not alter them for layout-only work.
- When the user supplies a screenshot, compare its text and component grouping with the actual code before editing.
- If the requested target is ambiguous between design canvas and Cocos runtime, ask one short question. Do not change both merely because both exist.

## 2. Preserve behavior and scope

- Change only names, layout, containers, colors, and icon/art references needed by the request.
- Keep existing button callbacks and real page entry points. Shop and gacha already have implementations; do not add duplicate fake buttons when relocating them.
- Do not change upgrade costs, currency flow, gacha odds/rewards, ads, combat formulas, save structure, or unlocked state unless explicitly requested.
- Treat main-menu and in-battle growth panels as different surfaces. When the user says later “统一到局内”, inspect and modify `Battle.ts` separately and preserve `runCoins`, `runAccountLevel`, and `runStatLevels` semantics.
- Do not rewrite unrelated UI or create placeholder features. If an entry is not implemented, label it accurately instead of inventing a reward or red dot.

## 3. Make minimal Cocos edits

- Reuse existing helpers: `mkNode`, `mkCard`, `mkRect`, `mkLabel`, `mkSprite`, `mkSigil`, `tap`, and `this.sf`.
- For a unified growth panel, place one background behind the account row and six stat rows, remove per-row card backgrounds only when requested, and use subtle separators. Preserve each upgrade button and callback.
- Keep the start button independent from the growth panel when requested. Preserve the stage-select callback and stamina description.
- For icon replacement, prefer an existing loaded sprite key. `GameRoot.artPaths()` maps `fx/default_ultimate` and `fx/default_rage` to the skill textures.
- Skill texture alpha trimming must match actual image dimensions. Current defaults are `fx_ultimate.png` 704×704 with trim `[12, 4, 670, 660]`, and `fx_rage.png` 448×448 with trim `[0, 0, 448, 448]`. Verify dimensions before reusing these values for another skin.
- Chinese navigation labels should remain short enough for five equal tabs. Update related visible descriptions only when they refer to the renamed screen; avoid changing internal node IDs, save keys, class names, or analytics identifiers solely for a display rename.

## 4. Synchronize a design canvas only when requested

- Design projects live under `design-projects/<project>/` with a `.design` manifest, `pages/`, `assets/`, and `colors_and_type.css`.
- Use the `solo-design` skill for canvas workflow. Existing-page edits normally create a comparison page unless the user explicitly asks to replace in place.
- For a standalone selected variant, create a separate project, copy only required assets, register them with `append-image-nodes.mjs`, and keep page node IDs consistent with the HTML slug.
- Do not hand-compose image registrations. Validate the `.design` project with the current deterministic skill scripts before delivery.
- Do not modify Cocos code when the user only asks for a canvas; do not modify a canvas when the user asks only for a runtime rename or icon change.

## 5. Verify and hand off to the user

Run from the workspace root:

```powershell
npx.cmd --yes --package typescript@5.4.5 tsc --noEmit
```

Also check diagnostics for edited TypeScript files. If an error appears, distinguish pre-existing project errors from errors introduced by the current edit; do not claim success when the new code fails compilation.

For image changes, confirm the file exists and its dimensions match the trim calculations. For text renames, search visible scripts for stale occurrences of the old display name.

Do not start preview servers, operate the Cocos editor, take screenshots, build, upload, publish, commit, or reset the working tree unless the user explicitly asks. Report the changed files, static verification result, and the exact screen/control the user should preview. Actual visual spacing remains subject to the user's runtime preview.
