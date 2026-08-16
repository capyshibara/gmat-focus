import type { Attempt, AppState } from "./storage";
import type { Question, Skill } from "../content/types";

const confidenceValue = { Guessing: 0.25, Unsure: 0.45, "Fairly sure": 0.72, Certain: 0.95 } as const;

export function attemptsForSkill(state: AppState, skillId: string) {
  return state.attempts.filter((attempt) => attempt.skillId === skillId).slice(-8);
}

export function skillMetrics(state: AppState, skillId: string) {
  const attempts = attemptsForSkill(state, skillId);
  if (!attempts.length) return { attempts: 0, accuracy: 0, timing: 0, calibration: 0.5, mastery: 0 };
  const accuracy = attempts.filter((attempt) => attempt.correct).length / attempts.length;
  const timing = attempts.reduce((sum, attempt) => sum + Math.min(1, attempt.target / Math.max(1, attempt.elapsed)), 0) / attempts.length;
  const calibrationError = attempts.reduce((sum, attempt) => sum + Math.abs(confidenceValue[attempt.confidence] - (attempt.correct ? 1 : 0)), 0) / attempts.length;
  const calibration = 1 - calibrationError;
  const breadth = Math.min(1, attempts.length / 5);
  const mastery = Math.round(100 * (0.52 * accuracy + 0.2 * timing + 0.13 * calibration + 0.15 * breadth));
  return { attempts: attempts.length, accuracy, timing, calibration, mastery };
}

export function sectionReadiness(state: AppState, section: string, skills: Skill[]) {
  const relevant = skills.filter((skill) => skill.section === section);
  if (!relevant.length) return 0;
  return Math.round(relevant.reduce((sum, skill) => sum + skillMetrics(state, skill.id).mastery, 0) / relevant.length);
}

export function recommendation(state: AppState, skills: Skill[]) {
  const now = Date.now();
  const ranked = skills.map((skill) => {
    const metrics = skillMetrics(state, skill.id);
    const review = state.reviews[skill.id];
    const overdueDays = review ? Math.max(0, (now - new Date(review.dueAt).getTime()) / 86400000) : 0;
    const prerequisiteGap = skill.prerequisites.some((id) => skillMetrics(state, id).mastery < 55);
    const priority = (100 - metrics.mastery) + Math.min(35, overdueDays * 5) + (metrics.attempts === 0 ? 16 : 0) - (prerequisiteGap ? 18 : 0);
    const reasons = [];
    if (review && overdueDays > 0) reasons.push(`review overdue by ${Math.ceil(overdueDays)} day${Math.ceil(overdueDays) === 1 ? "" : "s"}`);
    if (!metrics.attempts) reasons.push("not practiced yet");
    else if (metrics.accuracy < 0.8) reasons.push(`${Math.round(metrics.accuracy * 100)}% recent accuracy`);
    if (metrics.attempts && metrics.timing < 0.8) reasons.push("timing is above target");
    if (prerequisiteGap) reasons.push("a prerequisite still needs work");
    return { skill, metrics, priority, reasons };
  }).sort((a, b) => b.priority - a.priority);
  const best = ranked.find((item) => !item.skill.prerequisites.some((id) => skillMetrics(state, id).mastery < 35)) || ranked[0];
  return { ...best, reasons: best.reasons.length ? best.reasons : ["next step in the prerequisite path"] };
}

export function pickQuestions(state: AppState, questions: Question[], options: { section?: string; type?: string; difficulty?: string; count: number; skillId?: string }) {
  const recentIds = new Set(state.attempts.slice(-12).map((attempt) => attempt.questionId));
  const filtered = questions.filter((question) => (!options.section || question.section === options.section) && (!options.type || question.type === options.type) && (!options.difficulty || question.difficulty === options.difficulty) && (!options.skillId || question.skillId === options.skillId));
  const sorted = [...filtered].sort((a, b) => Number(recentIds.has(a.id)) - Number(recentIds.has(b.id)) || state.attempts.filter((attempt) => attempt.questionId === a.id).length - state.attempts.filter((attempt) => attempt.questionId === b.id).length || a.id.localeCompare(b.id));
  return sorted.slice(0, options.count);
}

export function recurringErrors(state: AppState) {
  const counts = new Map<string, number>();
  for (const error of state.errors.filter((entry) => !entry.resolved)) counts.set(error.category, (counts.get(error.category) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

export function median(values: number[]) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function isAnswerCorrect(question: Question, answer: string | Record<string, string>) {
  if (typeof question.correct === "string") return answer === question.correct;
  if (!answer || typeof answer !== "object") return false;
  return Object.entries(question.correct).every(([key, value]) => answer[key] === value);
}

export function accuracy(attempts: Attempt[]) {
  return attempts.length ? attempts.filter((attempt) => attempt.correct).length / attempts.length : 0;
}
