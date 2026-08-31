# Fraud Decisioning Console

A policy instrument for a card-issuer fraud analyst: set decline and review thresholds, then see immediately — in dollars — what that decision costs in false declines and saves in fraud loss.

The number the main screen exists to make unavoidable is how many good customers you decline for each fraudster you stop.

## Run locally

```bash
npm install
npm run dev
```

The scored 250k window is already in `public/data/dataset.json`. Rebuild only if you change the pipeline:

```bash
npm run data:build
```

## Test

```bash
npm run lint && npm run test
```

## Deploy

Vercel project: `sb-tech2/fraud-console`  
Production: https://fraud-console-iota.vercel.app/

```bash
npm run build
npx vercel deploy out --prod --yes --scope sb-tech2
```

See `BRIEF.md`, `PLAN.md`, and `DECISIONS.md` for the build brief, phase plan, and locked choices.
