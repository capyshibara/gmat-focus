# Clarity GMAT

Clarity GMAT is a private, local-first learning system for the current GMAT Exam. It combines prerequisite lessons, original practice questions, spaced review, an error log, transparent recommendations, analytics, section tests, and a full 64-question simulation.

It is independent practice software and is not affiliated with, sponsored by, or endorsed by GMAC.

## What is included

- 94 original questions across all eight current official question types
- complete explanations, distractor analysis, traps, approaches, and timing metadata
- 18 prerequisite-linked learning skills
- versioned browser storage with non-destructive migration
- JSON progress export and restore
- 45-minute section tests and a 2-hour-15-minute full simulation
- responsive layouts from 320px mobile through desktop
- installable manifest and an offline cache after first load

See [RESEARCH.md](RESEARCH.md), [CURRICULUM.md](CURRICULUM.md), and [ARCHITECTURE.md](ARCHITECTURE.md) for the evidence base and design decisions.

## Local development

Requires Node.js 22.13 or newer.

```bash
npm install
npm run dev
```

## Verification

```bash
npm test
npm run validate:content
npm run lint
npm run typecheck
npm run build
npm run build:pages
```

## GitHub Pages

The public app is available at [capyshibara.github.io/gmat-focus](https://capyshibara.github.io/gmat-focus/).

The Pages build is emitted to `gh-pages/`. The included GitHub Actions workflow validates and deploys that artifact whenever `main` is pushed, with **GitHub Actions** configured as the Pages source.

On iPhone, open the page in Safari and choose **Share → Add to Home Screen**. On Android, open it in Chrome and choose **Install app** or **Add to Home screen**. Progress belongs to that browser installation, so export a backup before switching browsers or phones.

## Data and privacy

Progress stays in the browser. There is no account, backend database, subscription, analytics tracker, or paid AI call. Export a JSON backup before clearing site data or moving devices.
