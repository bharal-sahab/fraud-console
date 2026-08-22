# Plan

## Phase 0 — Scaffold

File-level plan. Judgement stays here; Composer executes against this spec.

### Decisions already made (see `DECISIONS.md`)

- Pin **Tailwind CSS 3.4.x**, not v4, despite the Phase 0 heading. §4 is the binding stack table.
- Scaffold with `create-next-app` into a temp subdirectory, then move contents up so `BRIEF.md` and `.cursor/` survive.
- `output: 'export'` from day one so later deploy is a config, not a rewrite.
- Vitest (not Jest). One real shell-render test so `npm run test` is a real command, not a stub.

### Scaffold

- `npx create-next-app@15` with App Router, TypeScript, ESLint, npm. No src dir. Import alias `@/*`.
- Do **not** take create-next-app's Tailwind (it may be v4). Install `tailwindcss@3.4.x`, `postcss`, `autoprefixer` by hand and generate `tailwind.config.ts` + `postcss.config.mjs`.
- After move: delete create-next-app boilerplate (`app/page.tsx` default, `public/*.svg`, default README) and replace with this product's files.

### Config files

| File                   | Purpose                                                                                                                                                                      |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tsconfig.json`        | `strict: true`, `noUncheckedIndexedAccess: true`. Keep `@/*` alias.                                                                                                          |
| `next.config.ts`       | `output: 'export'`, `images.unoptimized: true` (required for static export).                                                                                                 |
| `tailwind.config.ts`   | v3 content globs; map semantic colours to CSS variables. Dark as default class strategy.                                                                                     |
| `postcss.config.mjs`   | `tailwindcss` + `autoprefixer`.                                                                                                                                              |
| `eslint.config.mjs`    | Flat config from create-next-app; zero warnings required.                                                                                                                    |
| `.prettierrc`          | Single quotes? No — match Next/TS community: double quotes off, keep Prettier defaults except `semi: true`, `singleQuote: true`, `trailingComma: "all"`, `printWidth: 100`.  |
| `vitest.config.ts`     | `environment: 'jsdom'`, alias `@` → root, include `**/*.{test,spec}.{ts,tsx}`.                                                                                               |
| `package.json` scripts | `dev`, `build`, `start` (or omit start under static export — keep `next start` only if it still works; prefer `dev` + `build`). Add `lint`, `test` (`vitest run`), `format`. |

### App shell

| File                                  | Purpose                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `app/globals.css`                     | CSS custom properties for every token in §9.2, light + dark. Default `:root` is dark. `@tailwind base/components/utilities`. IBM Plex applied via `next/font` in layout, not via CSS import. `font-variant-numeric: tabular-nums` on a `.font-mono` / numeric utility.                                                                                       |
| `app/layout.tsx`                      | `IBM_Plex_Sans` + `IBM_Plex_Mono` from `next/font/google`. `html` class `dark`. Metadata title: "Fraud Decisioning Console".                                                                                                                                                                                                                                 |
| `app/page.tsx`                        | Renders `AppShell` only. No mock metrics, no hardcoded numbers.                                                                                                                                                                                                                                                                                              |
| `components/layout/AppShell.tsx`      | Empty three-zone layout matching §9.5: top bar, left rail (policy controls), centre stack (headlines / money bridge / response curve / segment table), right rail (inspector / declined sample). Zone labels only — sentence case, one eyebrow per panel at 11px / 0.08em tracking. Min width 1280px; stack below that. No charts, no sliders, no fake data. |
| `components/layout/AppShell.test.tsx` | Renders three complementary landmarks / labelled regions so the test asserts the shell exists.                                                                                                                                                                                                                                                               |

### Directory structure (empty dirs with `.gitkeep` where needed)

Create the tree from §13 so later phases have a home. Do **not** add stub `.ts` modules (no empty `lib/engine/assumptions.ts`). Directories only:

```
docs/adr/
docs/screenshots/
scripts/sources/
public/data/
lib/engine/__tests__/
lib/data/
lib/explain/
lib/format/
store/
components/controls/
components/metrics/
components/charts/
components/tables/
```

### Root docs this phase

- `DECISIONS.md` — started; Phase 0 decisions logged.
- `OUT_OF_SCOPE.md` — §14 items, so we have a place to park later temptations.
- `README.md` — one paragraph: what the tool is and what decision it supports. Installation comes in Phase 7; do not write a tutorial.

### Gate

```
npm run dev     # serves the three-zone shell
npm run lint    # zero warnings
npm run test    # zero failures
```

Do not start Phase 1.
