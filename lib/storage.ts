export const STORAGE_KEY = "clarity-gmat:v2";
export const LEGACY_KEYS = ["clarity-gmat:v1", "gmat-focus-progress"];
export const SCHEMA_VERSION = 2;

export type Confidence = "Guessing" | "Unsure" | "Fairly sure" | "Certain";
export type ErrorCategory = "Concept gap" | "Misread question" | "Calculation error" | "Logic error" | "Fell for a trap" | "Poor time management" | "Careless mistake" | "Guessed";

export type Attempt = {
  id: string;
  questionId: string;
  skillId: string;
  section: "Quant" | "Verbal" | "DI";
  correct: boolean;
  elapsed: number;
  target: number;
  confidence: Confidence;
  answer: string | Record<string, string>;
  mode: string;
  createdAt: string;
};

export type ErrorEntry = {
  id: string;
  questionId: string;
  skillId: string;
  category: ErrorCategory;
  lesson: string;
  createdAt: string;
  resolved: boolean;
};

export type ReviewState = { skillId: string; level: number; interval: number; dueAt: string; lastAt: string };

export type AppState = {
  version: number;
  createdAt: string;
  updatedAt: string;
  profile: { targetDate: string; targetScore: string; weeklyHours: number; baseline: string; weakest: string; sectionOrder: ("Quant" | "Verbal" | "DI")[] };
  attempts: Attempt[];
  errors: ErrorEntry[];
  reviews: Record<string, ReviewState>;
  bookmarks: string[];
  sessions: { id: string; kind: string; completedAt: string; correct: number; total: number; seconds: number }[];
  settings: { explanationTiming: "immediate" | "delayed"; reducedMotion: boolean };
  extensions: Record<string, unknown>;
};

const isoDate = (date: Date) => date.toISOString().slice(0, 10);

export function createDefaultState(): AppState {
  const now = new Date();
  const target = new Date(now);
  target.setDate(target.getDate() + 30);
  return {
    version: SCHEMA_VERSION,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
    profile: { targetDate: isoDate(target), targetScore: "675", weeklyHours: 27, baseline: "Theory-first 30-day sprint", weakest: "Balanced / unknown", sectionOrder: ["Quant", "Verbal", "DI"] },
    attempts: [], errors: [], reviews: {}, bookmarks: [], sessions: [],
    settings: { explanationTiming: "immediate", reducedMotion: false },
    extensions: { sprint675Configured: true, sprintStartDate: isoDate(now), sprintPlanCompleted: [], theoryCompleted: [], sprintMockScores: {} },
  };
}

function migrate(raw: unknown): AppState {
  const fallback = createDefaultState();
  if (!raw || typeof raw !== "object") return fallback;
  const candidate = raw as Partial<AppState> & Record<string, unknown>;
  const known = new Set(["version", "createdAt", "updatedAt", "profile", "attempts", "errors", "reviews", "bookmarks", "sessions", "settings", "extensions"]);
  const unknown = Object.fromEntries(Object.entries(candidate).filter(([key]) => !known.has(key)));
  return {
    ...fallback,
    ...candidate,
    version: SCHEMA_VERSION,
    profile: { ...fallback.profile, ...(candidate.profile || {}) },
    attempts: Array.isArray(candidate.attempts) ? candidate.attempts : [],
    errors: Array.isArray(candidate.errors) ? candidate.errors : [],
    reviews: candidate.reviews && typeof candidate.reviews === "object" ? candidate.reviews : {},
    bookmarks: Array.isArray(candidate.bookmarks) ? candidate.bookmarks : [],
    sessions: Array.isArray(candidate.sessions) ? candidate.sessions : [],
    settings: { ...fallback.settings, ...(candidate.settings || {}) },
    extensions: { ...(candidate.extensions || {}), ...unknown },
    updatedAt: new Date().toISOString(),
  } as AppState;
}

export function loadState(): AppState {
  if (typeof window === "undefined") return createDefaultState();
  for (const key of [STORAGE_KEY, ...LEGACY_KEYS]) {
    const value = window.localStorage.getItem(key);
    if (!value) continue;
    try {
      const state = migrate(JSON.parse(value));
      if (key !== STORAGE_KEY) saveState(state);
      return state;
    } catch { /* Continue to the next non-destructively. */ }
  }
  return createDefaultState();
}

export function saveState(state: AppState) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...state, version: SCHEMA_VERSION, updatedAt: new Date().toISOString() }));
}

export function parseImportedState(text: string): AppState {
  const parsed = JSON.parse(text);
  if (!parsed || typeof parsed !== "object") throw new Error("Backup must contain a JSON object.");
  return migrate(parsed);
}

export function downloadBackup(state: AppState) {
  const blob = new Blob([JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `clarity-gmat-backup-${isoDate(new Date())}.json`;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const addDays = (iso: string, days: number) => {
  const date = new Date(iso);
  date.setDate(date.getDate() + days);
  return date.toISOString();
};
