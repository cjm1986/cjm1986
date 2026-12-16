---
name: cocos-resource-cleanup
description: Safely remove obsolete currencies, items, skill-book costs, and legacy fields from this Cocos game. Use when cleaning getSkillBooks or skillBooks, retired fragments, old upgrade materials, or unused save fields. Do not use for gameplay rebalancing or deleting art assets.
---

# Cocos Resource Cleanup

Clean obsolete resource systems without breaking live upgrades, rewards, or old-save loading.

## 1. Freeze the exact deletion scope

- Identify the symbol family before editing, for example `skillBooks/getSkillBooks`, `skillFragments`, or `petFragments`.
- Distinguish it from similarly named live resources such as `skillCopies` and `petCopies`.
- If the user says only “执行吧” after a completed task, do not invent a new target. Continue only with the specific cleanup already offered or ask one concise question.
- Do not delete textures, `.meta` files, or reward icons merely because a currency is removed.

## 2. Audit references before editing

Search all of `assets/scripts`, not only the obvious UI file:

1. Runtime fields and default save state.
2. Read/write normalization and migration code.
3. Upgrade transactions and affordability checks.
4. Shop item kinds, product configs, purchase branches, and category filters.
5. Dungeon, achievement, gacha, mail, and sign-in reward producers.
6. Result interfaces and every UI consumer.
7. Tests, analytics, and string keys when present.

For each candidate, prove it is one of: live logic, display-only compatibility, old-save input only, or completely unused. Preserve old-save input handling unless the user explicitly asks to drop migration compatibility.

## 3. Follow the real transaction chain

For upgrade-material changes, verify:

`button/card -> upgrade entry -> affordability check -> single material deduction -> level write -> persist -> HUD refresh`.

There must be exactly one level-write path. Search direct assignments to `skillLevels` or equivalent maps. A UI label or helper removal alone does not remove a cost.

When replacing a universal item with per-entry duplicates, keep `Record<string, number>` keyed by the stable definition key. Never use display names as keys. Preserve `skillCopies` when deleting `skillBooks`; preserve `petCopies` when deleting `petFragments`.

## 4. Edit minimally and handle all consumers

- Remove dead fields only after all readers and writers are gone.
- Keep the TypeScript union types, result objects, and defaults synchronized with their consumers.
- If a shop category becomes empty, remove its entry point and filtering branch instead of leaving a blank page.
- If a gacha result field is removed, update both success and failure object literals plus the result panel.
- Do not refactor unrelated achievement, battle, or UI code even when the same file has parallel edits.

## 5. Handle parallel development safely

`Battle.ts`, `GameRoot.ts`, `GameData.ts`, and `Achievements.ts` may change between reads.

- Re-read the exact current fragment immediately before each edit.
- Prefer small exact replacements over whole-file writes.
- After edits, re-run the symbol search; a reappeared old name may mean another writer restored it.
- If tsc reports errors on unrelated lines, check file timestamps and re-read the current API before fixing anything. Do not “repair” another feature's in-progress redesign unless the user asked for it.
- Report unrelated remaining errors separately from the requested cleanup.

## 6. Verify and report

From `d:\碎链者`, run:

```powershell
& "C:\Program Files\nodejs\node.exe" "D:\AI\CocosCreator\3.8.8\resources\app.asar.unpacked\node_modules\typescript\bin\tsc" --noEmit --pretty false -p "d:\碎链者\tsconfig.json"
```

Also use IDE diagnostics for every edited file. Do not launch Cocos, build, preview, take screenshots, or modify save data unless explicitly requested.

Final report must state:

- What was deleted.
- Which live resources and upgrade paths were preserved.
- Whether old JSON fields are ignored and dropped on the next save.
- tsc and diagnostic results, plus any unrelated parallel-work errors.
