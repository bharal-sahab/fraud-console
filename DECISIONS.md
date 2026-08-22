# Decisions

Where the brief was silent or in conflict, the choice and one-sentence rationale.

## Phase 0

- **Tailwind 3.4, not v4.** Phase 0's heading says "Tailwind v4"; §4 pins `tailwindcss@3.4.x` and forbids substituting the stack. §4 is the binding constraint because mixing v3 config with v4 is the stated failure mode of this build.
- **Scaffold via temp subdirectory.** `create-next-app` refuses a non-empty root (this repo already has `BRIEF.md` and `.cursor/`). Scaffold into `scaffold-tmp/` (not `_scaffold/` — npm rejects leading-underscore package names) and move contents up, leaving those two intact.
- **Static export enabled now.** `output: 'export'` in Phase 0 so the app is a static site from the first build, matching the no-backend constraint rather than bolting export on at deploy time.
- **Vitest over a later-added runner.** The stack table names Vitest; a single AppShell render test makes `npm run test` a real gate instead of an empty script.
- **Prettier defaults: single quotes, trailing commas, 100-wide.** Brief names Prettier but not options; this is the least surprising TS/React baseline and avoids bikeshedding later diffs.
- **Dark class on `<html>` from first paint.** §9.2 defaults to dark; setting the class in `layout.tsx` avoids a light flash that a `localStorage` theme toggle would cause (and we are not building a theme toggle this phase).
- **Zone labels, no placeholder metrics.** An empty shell with labelled regions is the Phase 0 deliverable; putting dummy dollar figures in the UI would violate the "no mock data in the UI layer" constraint.
- **Light palette invented from the dark tokens.** §9.2 specifies only dark; light uses cool graphite greys (`#F4F6F8` ground, `#1A1F27` text) rather than cream, which the brief explicitly forbids as a generated-looking default.
- **Supporting packages not named in §4.** `postcss` and `autoprefixer` are required by Tailwind 3; `jsdom` is required by Vitest for React; `eslint-config-prettier` turns off ESLint rules that would fight Prettier so the zero-warning lint gate is real. None of these change the architecture.
- **React 19 via Next.js 15.5.** create-next-app@15 installed `next@15.5.23` / `react@19.1.0`; the brief pins Next 15, not a React major, so we keep the generator's pairing.
- **Vitest 4 needs an explicit oxc JSX runtime.** npm installed Vitest 4.1, which transforms with oxc rather than esbuild; `esbuild.jsx` is ignored, so tests set `oxc.jsx.runtime: 'automatic'` instead of adding `@vitejs/plugin-react`.
- **Vitest config is `.mts`.** Vitest 4 warned that `vitest.config.ts` was loaded as CJS despite ESM syntax; renaming removes the warning so the zero-warning gate is literal.
- **Implementer subagent aborted on launch.** Phase 0 shell, tokens, and the AppShell test were written by the orchestrator (Grok 4.6) after the Composer 2.5 Task invocation failed to start; the split is restored from Phase 1.
