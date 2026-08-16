# Product architecture

## Delivery

- Mobile-first React application with a single client-side route shell.
- Static content and logic; no account, backend, paid service, or runtime AI call.
- Local-first progress in versioned browser storage, with JSON export/import.
- Installable manifest and service worker for practical offline use after first load.

## Modules

- `content/skills.ts`: curriculum graph and lesson content.
- `content/questions.ts`: original practice records, shared support datasets, and stable IDs.
- `lib/adaptive.ts`: transparent mastery, timing, rotation, and recommendation functions.
- `lib/storage.ts`: schema version, non-destructive migration, save/load, export/import.
- `lib/validate-content.mjs`: build/test-time validation for question and skill references.
- `app/page.tsx`: client application shell and user flows.
- `app/globals.css`: responsive visual system and accessible interaction states.

## Question schema

Each question has: `id`, `section`, `type`, `topic`, `subtopic`, `skillId`, `difficulty`, `format`, `prompt`, optional semantic `support`, answer `choices`/`statements`/`blanks`/`tasks`, `correct`, `explanation`, `distractorExplanations`, `trap`, `approach`, `targetSeconds`, `prerequisites`, `source`, and `validationNotes`.

Supported formats:

- `single`: one answer from five choices (Problem Solving, Reading Comprehension, Critical Reasoning, Data Sufficiency, and some Multi-Source Reasoning).
- `matrix`: independent yes/no or true/false responses, scored all-or-nothing (Table Analysis and some Multi-Source Reasoning).
- `dropdown`: one selection for each sentence blank (Graphics Interpretation).
- `twoPart`: one selection in each response column, with the same row allowed in both columns (Two-Part Analysis).

Support data is semantic rather than image-based: tables use headers and rows, bar/line charts use labeled numeric series, and Multi-Source prompts use labeled source tabs.

## Progress schema (`clarity-gmat:v2`)

- `profile`: target date/score, weekly hours, preferred section order.
- `attempts`: answer, correctness, elapsed time, confidence, mode, timestamp.
- `skillState`: mastery, recent outcomes, due date, and review interval.
- `errors`: question, selected error category, lesson learned, and status.
- `bookmarks`: question IDs.
- `sessions`: timed set and mock summaries.
- `settings`: explanation timing and accessibility preferences.

Migration reads known older keys and merges forward. Unknown fields are retained in an `extensions` object when importing. App releases never clear progress automatically.

## Adaptive recommendation

For each skill, the app calculates a visible priority score from review overdue days, recent accuracy, median time/target time, confidence mismatch, prerequisite completion, and repetition recency. Recommendations always show the highest contributing reasons. Difficulty increases only after at least three recent attempts with ≥80% accuracy and acceptable timing; repeated misses route to the lesson and easy untimed work.

## Deployment note

GitHub Pages is the long-term static target at `https://capyshibara.github.io/gmat-focus/`. The Vite Pages build uses relative asset paths so the app, manifest, social image, and service worker resolve beneath the repository subpath. Every push to `main` runs tests, validates content, builds the static artifact, and deploys through GitHub Actions.
