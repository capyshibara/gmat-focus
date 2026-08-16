export type SectionId = "Quant" | "Verbal" | "DI";
export type Difficulty = "Easy" | "Medium" | "Hard";
export type QuestionFormat = "single" | "matrix" | "dropdown" | "twoPart";

export type Choice = { id: string; text: string };
export type Statement = { id: string; text: string };
export type Support =
  | { kind: "passage"; title: string; text: string }
  | { kind: "sources"; title: string; sources: { label: string; content: string }[] }
  | { kind: "table"; title: string; columns: string[]; rows: (string | number)[][] }
  | { kind: "chart"; chartType: string; title: string; unit: string; labels: string[]; series: { name: string; values: number[] }[] };

export type Question = {
  id: string;
  section: SectionId;
  type: string;
  topic: string;
  subtopic: string;
  skillId: string;
  difficulty: Difficulty;
  format: QuestionFormat;
  prompt: string;
  support?: Support;
  choices?: Choice[];
  responseOptions?: string[];
  statements?: Statement[];
  blanks?: { id: string; sentence: string; choices: Choice[] }[];
  tasks?: { id: string; label: string }[];
  rows?: Choice[];
  correct: string | Record<string, string>;
  explanation: string;
  distractorExplanations: Record<string, string>;
  trap: string;
  approach: string;
  targetSeconds: number;
  prerequisites: string[];
  source: "original practice content";
  validationNotes: string;
};

export type Skill = {
  id: string;
  section: SectionId;
  title: string;
  eyebrow: string;
  minutes: number;
  prerequisites: string[];
  summary: string;
  lesson: string[];
  example: { prompt: string; steps: string[] };
  traps: string[];
  process: string;
  mastery: string;
};
