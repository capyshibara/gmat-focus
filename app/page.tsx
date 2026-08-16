"use client";
/* Client hydration, timed-run resets, and per-question state intentionally synchronize inside effects. */
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/purity, react-hooks/exhaustive-deps */

import { useEffect, useMemo, useRef, useState } from "react";
import { questions as rawQuestions, questionTypes } from "../content/questions.mjs";
import { sprintDays as rawSprintDays, sprintPhases as rawSprintPhases, sprintScoreGates as rawSprintScoreGates } from "../content/sprint.mjs";
import { sections, skills as rawSkills, skillMap as rawSkillMap } from "../content/skills.mjs";
import type { Question, Skill, Support } from "../content/types";
import { accuracy, isAnswerCorrect, median, pickQuestions, recommendation, recurringErrors, sectionReadiness, skillMetrics } from "../lib/adaptive";
import { addDays, createDefaultState, downloadBackup, loadState, parseImportedState, saveState, type AppState, type Confidence, type ErrorCategory } from "../lib/storage";

const questions = rawQuestions as Question[];
const questionById = new Map(questions.map((question) => [question.id, question]));
const skills = rawSkills as Skill[];
const skillMap = rawSkillMap as Record<string, Skill>;
type SprintDay = { day: number; phase: string; title: string; hours: number; skillIds: string[]; tasks: string[]; gate?: string };
type SprintPhase = { id: string; days: string; title: string; description: string };
type SprintScoreGate = { id: string; day: number; title: string; target: string; guidance: string };
type SprintMockScores = Record<string, { total?: string; quant?: string; verbal?: string; di?: string }>;
const sprintDays = rawSprintDays as SprintDay[];
const sprintPhases = rawSprintPhases as SprintPhase[];
const sprintScoreGates = rawSprintScoreGates as SprintScoreGate[];
const navItems = ["Dashboard", "Learn", "Practice", "Review", "Error Log", "Mock Exams", "Analytics"] as const;
type View = (typeof navItems)[number];
const mobilePrimary: View[] = ["Dashboard", "Learn", "Practice", "Review"];
const mobileMore: View[] = ["Error Log", "Mock Exams", "Analytics"];
const navGlyphs: Record<View, string> = { Dashboard: "⌂", Learn: "◫", Practice: "▶", Review: "↻", "Error Log": "!", "Mock Exams": "◷", Analytics: "↗" };
type Answer = string | Record<string, string>;
const confidenceOptions: Confidence[] = ["Guessing", "Unsure", "Fairly sure", "Certain"];
const errorCategories: ErrorCategory[] = ["Concept gap", "Misread question", "Calculation error", "Logic error", "Fell for a trap", "Poor time management", "Careless mistake", "Guessed"];

const regradeState = (state: AppState) => {
  const correctedErrorKeys = new Set<string>();
  const sessionDeltas = new Map<string, number>();
  const attempts = state.attempts.map((attempt) => {
    const question = questionById.get(attempt.questionId);
    if (!question) return attempt;
    const correct = isAnswerCorrect(question, attempt.answer);
    if (correct === attempt.correct) return attempt;
    sessionDeltas.set(attempt.createdAt, (sessionDeltas.get(attempt.createdAt) || 0) + (correct ? 1 : -1));
    if (correct) correctedErrorKeys.add(`${attempt.questionId}|${attempt.createdAt}`);
    return { ...attempt, correct };
  });
  if (!sessionDeltas.size) return state;
  return {
    ...state,
    attempts,
    errors: state.errors.filter((error) => !correctedErrorKeys.has(`${error.questionId}|${error.createdAt}`)),
    sessions: state.sessions.map((session) => {
      const delta = sessionDeltas.get(session.completedAt) || 0;
      return delta ? { ...session, correct: Math.max(0, Math.min(session.total, session.correct + delta)) } : session;
    }),
  };
};

const configureSprintState = (state: AppState): AppState => {
  if (state.extensions.sprint675Configured === true) return state;
  const now = new Date();
  const target = new Date(now);
  target.setDate(target.getDate() + 30);
  return {
    ...state,
    profile: { ...state.profile, targetDate: target.toISOString().slice(0, 10), targetScore: "675", weeklyHours: 27, baseline: "Theory-first 30-day sprint" },
    extensions: {
      ...state.extensions,
      sprint675Configured: true,
      sprintStartDate: now.toISOString().slice(0, 10),
      sprintPlanCompleted: Array.isArray(state.extensions.sprintPlanCompleted) ? state.extensions.sprintPlanCompleted : [],
      theoryCompleted: Array.isArray(state.extensions.theoryCompleted) ? state.extensions.theoryCompleted : [],
      sprintMockScores: state.extensions.sprintMockScores && typeof state.extensions.sprintMockScores === "object" ? state.extensions.sprintMockScores : {},
    },
  };
};

const prepareState = (state: AppState) => regradeState(configureSprintState(state));

const formatTime = (seconds: number) => `${Math.floor(Math.max(0, seconds) / 60)}:${String(Math.max(0, seconds) % 60).padStart(2, "0")}`;
const sameDay = (a: string, b: string) => a.slice(0, 10) === b.slice(0, 10);
const answerComplete = (question: Question, answer: Answer | null) => {
  if (!answer) return false;
  if (typeof question.correct === "string") return typeof answer === "string" && answer.length > 0;
  if (typeof answer !== "object") return false;
  return Object.keys(question.correct).every((key) => Boolean(answer[key]));
};

const supportCopyText = (support?: Support) => {
  if (!support) return "";
  if (support.kind === "passage") return `${support.title}\n${support.text}`;
  if (support.kind === "sources") return [support.title, ...support.sources.map((source) => `${source.label}\n${source.content}`)].join("\n\n");
  if (support.kind === "table") return [support.title, support.columns.join(" | "), ...support.rows.map((row) => row.join(" | "))].join("\n");
  return [
    `${support.title} (${support.unit})`,
    ["Period", ...support.series.map((series) => series.name)].join(" | "),
    ...support.labels.map((label, index) => [label, ...support.series.map((series) => series.values[index])].join(" | ")),
  ].join("\n");
};

const questionCopyText = (question: Question) => {
  const responseGuide = question.choices?.map((choice) => `${choice.id}. ${choice.text}`)
    || question.statements?.map((statement) => `${statement.id}. ${statement.text} — ${question.responseOptions?.join(" / ")}`)
    || question.blanks?.map((blank) => `${blank.sentence}\n${blank.choices.map((choice) => `${choice.id}. ${choice.text}`).join("\n")}`)
    || question.rows?.map((row) => `${row.id}. ${row.text}`)
    || [];
  const taskGuide = question.tasks?.length ? [`Tasks: ${question.tasks.map((task) => task.label).join(" | ")}`] : [];
  return [
    `${question.type} · ${question.topic} · ${question.difficulty}`,
    supportCopyText(question.support),
    `Question\n${question.prompt}`,
    [...taskGuide, ...responseGuide].join("\n"),
  ].filter(Boolean).join("\n\n");
};

const answerValueText = (question: Question, answer: Answer) => {
  if (typeof answer === "string") {
    const choice = question.choices?.find((item) => item.id === answer);
    return choice ? `${choice.id}. ${choice.text}` : answer;
  }
  return Object.entries(answer).map(([key, value]) => {
    const label = question.statements?.find((item) => item.id === key)?.text
      || question.blanks?.find((item) => item.id === key)?.sentence
      || question.tasks?.find((item) => item.id === key)?.label
      || key;
    const resolved = question.blanks?.find((item) => item.id === key)?.choices.find((item) => item.id === value)?.text
      || question.rows?.find((item) => item.id === value)?.text
      || value;
    return `${label}: ${resolved}`;
  }).join("\n");
};

const answerCopyText = (question: Question, answer?: Answer | null) => [
  answer ? `Your answer\n${answerValueText(question, answer)}` : "",
  `Correct answer\n${answerValueText(question, question.correct)}`,
  `Explanation\n${question.explanation}`,
  `Recommended approach\n${question.approach}`,
  `Common trap\n${question.trap}`,
  `Why the distractors fail\n${Object.entries(question.distractorExplanations).map(([key, value]) => `${key}: ${value}`).join("\n")}`,
].filter(Boolean).join("\n\n");

const fallbackCopy = (text: string) => {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  return copied;
};

function CopyButton({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      if (window.isSecureContext && window.navigator.clipboard?.writeText) await window.navigator.clipboard.writeText(text);
      else if (!fallbackCopy(text)) throw new Error("Copy failed");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      if (fallbackCopy(text)) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    }
  };
  return <button type="button" className={`copy-button ${copied ? "copied" : ""}`} onClick={copy} aria-label={copied ? `${label} copied` : label}><span aria-hidden="true">{copied ? "✓" : "⧉"}</span>{copied ? "Copied" : label}</button>;
}

function Brand() {
  return <div className="brand"><span className="brand-mark" aria-hidden="true">C</span><span><b>Clarity</b><small>GMAT lab</small></span></div>;
}

function SectionPill({ section }: { section: string }) {
  const match = sections.find((item) => item.id === section);
  return <span className={`section-pill section-${section.toLowerCase()}`}>{match?.short || section}</span>;
}

function SupportView({ support }: { support?: Support }) {
  const [sourceTab, setSourceTab] = useState(0);
  if (!support) return null;
  if (support.kind === "passage") return <article className="passage"><span className="micro-label">{support.title}</span><p>{support.text}</p></article>;
  if (support.kind === "sources") return <section className="source-panel" aria-label={support.title}>
    <div className="source-tabs" role="tablist">{support.sources.map((source, index) => <button key={source.label} role="tab" aria-selected={sourceTab === index} onClick={() => setSourceTab(index)}>{source.label}</button>)}</div>
    <p>{support.sources[sourceTab].content}</p>
  </section>;
  if (support.kind === "table") return <div className="table-wrap"><table><caption>{support.title}</caption><thead><tr>{support.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead><tbody>{support.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, index) => index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>)}</tr>)}</tbody></table></div>;
  const max = Math.max(...support.series.flatMap((series) => series.values));
  return <figure className="chart-card" aria-labelledby={`chart-${support.title.replaceAll(" ", "-")}`}>
    <figcaption id={`chart-${support.title.replaceAll(" ", "-")}`}><b>{support.title}</b><span>{support.unit}</span></figcaption>
    <div className="legend">{support.series.map((series, index) => <span key={series.name}><i className={`legend-dot series-${index}`} />{series.name}</span>)}</div>
    <div className="chart" role="img" aria-label={`${support.title}, measured in ${support.unit}`}>
      {support.labels.map((label, labelIndex) => <div className="chart-group" key={label}><div className="bars">{support.series.map((series, seriesIndex) => <div key={series.name} className={`bar series-${seriesIndex}`} style={{ height: `${Math.max(8, (series.values[labelIndex] / max) * 100)}%` }}><span>{series.values[labelIndex]}</span></div>)}</div><small>{label}</small></div>)}
    </div>
    <details className="data-details"><summary>View chart data</summary><div className="table-wrap"><table><thead><tr><th>Period</th>{support.series.map((series) => <th key={series.name}>{series.name}</th>)}</tr></thead><tbody>{support.labels.map((label, index) => <tr key={label}><th>{label}</th>{support.series.map((series) => <td key={series.name}>{series.values[index]}</td>)}</tr>)}</tbody></table></div></details>
  </figure>;
}

function QuestionInput({ question, answer, setAnswer, disabled = false }: { question: Question; answer: Answer | null; setAnswer: (answer: Answer) => void; disabled?: boolean }) {
  if (question.format === "single") return <div className="answer-list">{question.choices?.map((choice) => <label className={`answer-choice ${answer === choice.id ? "selected" : ""}`} key={choice.id}><input disabled={disabled} type="radio" name={`${question.id}-single`} checked={answer === choice.id} onChange={() => setAnswer(choice.id)} /><span className="choice-letter">{choice.id}</span><span>{choice.text}</span></label>)}</div>;
  if (question.format === "matrix") return <div className="matrix"><div className="matrix-head"><span>Statement</span>{question.responseOptions?.map((option) => <span key={option}>{option}</span>)}</div>{question.statements?.map((statement) => <div className="matrix-row" key={statement.id}><p>{statement.text}</p>{question.responseOptions?.map((option) => <label key={option}><input disabled={disabled} type="radio" name={`${question.id}-${statement.id}`} checked={typeof answer === "object" && answer?.[statement.id] === option} onChange={() => setAnswer({ ...(typeof answer === "object" ? answer : {}), [statement.id]: option })} /><span>{option}</span></label>)}</div>)}</div>;
  if (question.format === "dropdown") return <div className="dropdown-list">{question.blanks?.map((blank) => <label key={blank.id}><span>{blank.sentence.replace("___", "")}</span><select disabled={disabled} value={typeof answer === "object" ? answer?.[blank.id] || "" : ""} onChange={(event) => setAnswer({ ...(typeof answer === "object" ? answer : {}), [blank.id]: event.target.value })}><option value="">Choose…</option>{blank.choices.map((choice) => <option key={choice.id} value={choice.id}>{choice.text}</option>)}</select></label>)}</div>;
  return <div className="two-part table-wrap"><table><thead><tr><th>Option</th>{question.tasks?.map((task) => <th key={task.id}>{task.label}</th>)}</tr></thead><tbody>{question.rows?.map((row) => <tr key={row.id}><th>{row.text}</th>{question.tasks?.map((task) => <td key={task.id}><input aria-label={`${task.label}: ${row.text}`} disabled={disabled} type="radio" name={`${question.id}-${task.id}`} checked={typeof answer === "object" && answer?.[task.id] === row.id} onChange={() => setAnswer({ ...(typeof answer === "object" ? answer : {}), [task.id]: row.id })} /></td>)}</tr>)}</tbody></table></div>;
}

function Explanation({ question, correct, answer }: { question: Question; correct: boolean; answer: Answer }) {
  return <section className={`explanation ${correct ? "correct" : "incorrect"}`} aria-live="polite">
    <div className="explanation-heading"><div className="result-heading"><span>{correct ? "✓" : "×"}</span><div><p>{correct ? "Correct" : "Not yet"}</p><small>{correct ? "The process held up." : "Use the miss to improve the process."}</small></div></div><CopyButton label="Copy answer" text={answerCopyText(question, answer)} /></div>
    <p>{question.explanation}</p>
    <div className="explain-grid"><div><span className="micro-label">Recommended approach</span><p>{question.approach}</p></div><div><span className="micro-label">Common trap</span><p>{question.trap}</p></div></div>
    <details><summary>Why the distractors fail</summary><ul>{Object.entries(question.distractorExplanations).map(([key, value]) => <li key={key}><b>{key}</b> — {value}</li>)}</ul></details>
  </section>;
}

function QuestionCard({ question, state, updateState, mode, onFinished, delayed = false }: { question: Question; state: AppState; updateState: (fn: (state: AppState) => AppState) => void; mode: string; onFinished?: (correct: boolean) => void; delayed?: boolean }) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [confidence, setConfidence] = useState<Confidence | "">("");
  const [elapsed, setElapsed] = useState(0);
  const [outcome, setOutcome] = useState<boolean | null>(null);
  useEffect(() => { setAnswer(null); setConfidence(""); setElapsed(0); setOutcome(null); }, [question.id]);
  useEffect(() => { if (outcome !== null) return; const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000); return () => window.clearInterval(timer); }, [outcome, question.id]);
  const bookmarked = state.bookmarks.includes(question.id);
  const submit = () => {
    if (!answer || !confidence || !answerComplete(question, answer)) return;
    const correct = isAnswerCorrect(question, answer);
    const now = new Date().toISOString();
    updateState((previous) => ({ ...previous, attempts: [...previous.attempts, { id: crypto.randomUUID(), questionId: question.id, skillId: question.skillId, section: question.section, correct, elapsed, target: question.targetSeconds, confidence, answer, mode, createdAt: now }], errors: correct ? previous.errors : [...previous.errors, { id: crypto.randomUUID(), questionId: question.id, skillId: question.skillId, category: confidence === "Guessing" ? "Guessed" : "Logic error", lesson: "", createdAt: now, resolved: false }] }));
    setOutcome(correct);
  };
  return <article className="question-card">
    <header className="question-meta"><div><SectionPill section={question.section} /><span>{question.type}</span><span>•</span><span>{question.difficulty}</span></div><div><span className={elapsed > question.targetSeconds ? "over-time" : ""}>{formatTime(elapsed)} / {formatTime(question.targetSeconds)}</span><button className={`icon-button ${bookmarked ? "active" : ""}`} aria-pressed={bookmarked} onClick={() => updateState((previous) => ({ ...previous, bookmarks: bookmarked ? previous.bookmarks.filter((id) => id !== question.id) : [...previous.bookmarks, question.id] }))}>◇ {bookmarked ? "Saved" : "Bookmark"}</button></div></header>
    <SupportView support={question.support} />
    <div className="question-prompt-heading"><h2 className="question-prompt">{question.prompt}</h2><CopyButton label="Copy question" text={questionCopyText(question)} /></div>
    <QuestionInput question={question} answer={answer} setAnswer={setAnswer} disabled={outcome !== null} />
    <details className="scratchpad"><summary>Open scratchpad</summary><textarea aria-label="Scratchpad" placeholder="Your private notes stay on this question only…" /></details>
    {outcome === null ? <footer className="submit-row"><label>Confidence<select value={confidence} onChange={(event) => setConfidence(event.target.value as Confidence)}><option value="">Choose before submitting…</option>{confidenceOptions.map((option) => <option key={option}>{option}</option>)}</select></label><button className="primary-button" disabled={!confidence || !answerComplete(question, answer)} onClick={submit}>Submit answer</button></footer> : <>{!delayed && answer && <Explanation question={question} correct={outcome} answer={answer} />}{onFinished && <button className="primary-button next-button" onClick={() => onFinished(outcome)}>Next question →</button>}</>}
  </article>;
}

function Dashboard({ state, setView, updateState, startRecommended }: { state: AppState; setView: (view: View) => void; updateState: (fn: (state: AppState) => AppState) => void; startRecommended: (skillId: string) => void }) {
  const rec = recommendation(state, skills);
  const todayAttempts = state.attempts.filter((attempt) => sameDay(attempt.createdAt, new Date().toISOString()));
  const recent = state.attempts.slice(-20);
  const due = Object.values(state.reviews).filter((review) => new Date(review.dueAt) <= new Date()).length;
  const studyDays = new Set(state.attempts.map((attempt) => attempt.createdAt.slice(0, 10))).size;
  const daysLeft = Math.max(0, Math.ceil((new Date(state.profile.targetDate).getTime() - Date.now()) / 86400000));
  return <div className="view dashboard-view">
    <header className="hero"><div><span className="eyebrow">Today · Build the next reliable skill</span><h1>Turn mistakes into <em>clear next moves.</em></h1><p>Accuracy first. Timing second. Every session explains what it is training and why it comes next.</p><div className="hero-actions"><button className="primary-button" onClick={() => startRecommended(rec.skill.id)}>Start today’s drill →</button><button className="secondary-button" onClick={() => setView("Learn")}>Open lesson</button></div></div><div className="target-orbit"><span>{daysLeft}</span><b>days to test</b><small>Target {state.profile.targetScore}</small></div></header>
    <section className="today-grid">
      <article className="assignment-card"><div className="card-head"><span className="micro-label">Daily assignment · ~25 min</span><SectionPill section={rec.skill.section} /></div><h2>{rec.skill.title}</h2><p>{rec.skill.summary}</p><div className="reason"><span>Why this now</span>{rec.reasons.slice(0, 2).join(" · ")}</div><div className="progress-line"><span style={{ width: `${rec.metrics.mastery}%` }} /></div><small>{rec.metrics.mastery}% mastery signal · unofficial</small></article>
      <div className="metric-stack"><article><span className="metric-value">{todayAttempts.length}</span><p>questions today</p><small>{todayAttempts.length ? `${Math.round(accuracy(todayAttempts) * 100)}% accurate` : "Your first set is ready"}</small></article><article><span className="metric-value">{due}</span><p>reviews due</p><small>Old skills stay available</small></article><article><span className="metric-value">{studyDays}</span><p>active study days</p><small>Consistency, not guilt</small></article></div>
    </section>
    <section className="section-block"><div className="section-heading"><div><span className="eyebrow">Readiness map</span><h2>Three signals, kept separate</h2></div><button className="text-button" onClick={() => setView("Analytics")}>Full analytics →</button></div><div className="readiness-grid">{sections.map((section) => { const value = sectionReadiness(state, section.id, skills); return <article key={section.id}><div className={`readiness-ring section-${section.id.toLowerCase()}`} style={{ "--value": `${value * 3.6}deg` } as React.CSSProperties}><span>{value}%</span></div><div><h3>{section.label}</h3><p>{value < 35 ? "Build foundations" : value < 70 ? "Stabilize under time" : "Ready for mixed pressure"}</p></div></article>; })}</div></section>
    <section className="section-block split-block"><article><span className="eyebrow">Recent pattern</span><h2>{recent.length ? `${Math.round(accuracy(recent) * 100)}% accuracy across your last ${recent.length}` : "Your baseline starts with one honest set"}</h2><p>{recent.length ? `Median response time: ${formatTime(Math.round(median(recent.map((attempt) => attempt.elapsed))))}. Accuracy and speed are never collapsed into one vanity number.` : "The first attempts calibrate recommendations. No score is inferred from an empty history."}</p></article><ProfileCard state={state} updateState={updateState} /></section>
  </div>;
}

function ProfileCard({ state, updateState }: { state: AppState; updateState: (fn: (state: AppState) => AppState) => void }) {
  const profile = state.profile;
  const patchProfile = (patch: Partial<AppState["profile"]>) => updateState((previous) => ({ ...previous, profile: { ...previous.profile, ...patch } }));
  return <article className="profile-card"><span className="micro-label">Study profile</span><div className="form-grid"><label>Test date<input type="date" value={profile.targetDate} onChange={(event) => patchProfile({ targetDate: event.target.value })} /></label><label>Target score<input inputMode="numeric" value={profile.targetScore} onChange={(event) => patchProfile({ targetScore: event.target.value })} /></label><label>Hours / week<input type="number" min="1" max="40" value={profile.weeklyHours} onChange={(event) => patchProfile({ weeklyHours: Number(event.target.value) })} /></label><label>Weakest area<select value={profile.weakest} onChange={(event) => patchProfile({ weakest: event.target.value })}><option>Balanced / unknown</option><option>Quant</option><option>Verbal</option><option>Data Insights</option></select></label></div><small>Sprint default: 30 days, 675 target, 27 hours/week. Progress is saved only on this device.</small></article>;
}

function Learn({ state, updateState, startSkill }: { state: AppState; updateState: (fn: (state: AppState) => AppState) => void; startSkill: (skillId: string) => void }) {
  const [mode, setMode] = useState<"plan" | "theory">("plan");
  const [section, setSection] = useState("All");
  const [selected, setSelected] = useState(skills[0].id);
  const visible = skills.filter((skill) => section === "All" || skill.section === section);
  const skill = skillMap[selected] || visible[0];
  useEffect(() => { if (!visible.some((item) => item.id === selected)) setSelected(visible[0]?.id); }, [section, selected, visible]);
  if (!skill) return null;
  const metrics = skillMetrics(state, skill.id);
  const prereqs = skill.prerequisites.map((id) => skillMap[id]);
  const planCompleted = Array.isArray(state.extensions.sprintPlanCompleted) ? state.extensions.sprintPlanCompleted.filter((item): item is string => typeof item === "string") : [];
  const theoryCompleted = Array.isArray(state.extensions.theoryCompleted) ? state.extensions.theoryCompleted.filter((item): item is string => typeof item === "string") : [];
  const mockScores = state.extensions.sprintMockScores && typeof state.extensions.sprintMockScores === "object" ? state.extensions.sprintMockScores as SprintMockScores : {};
  const sprintStart = typeof state.extensions.sprintStartDate === "string" ? state.extensions.sprintStartDate : new Date().toISOString().slice(0, 10);
  const elapsedDays = Math.floor((new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00`).getTime() - new Date(`${sprintStart}T00:00:00`).getTime()) / 86400000);
  const currentDay = Math.max(1, Math.min(30, elapsedDays + 1));
  const totalTasks = sprintDays.reduce((sum, day) => sum + day.tasks.length, 0);
  const completedTasks = planCompleted.filter((id) => id.startsWith("day-")).length;
  const totalHours = sprintDays.reduce((sum, day) => sum + day.hours, 0);
  const toggleExtensionItem = (key: "sprintPlanCompleted" | "theoryCompleted", id: string) => updateState((previous) => {
    const existing = Array.isArray(previous.extensions[key]) ? previous.extensions[key].filter((item): item is string => typeof item === "string") : [];
    return { ...previous, extensions: { ...previous.extensions, [key]: existing.includes(id) ? existing.filter((item) => item !== id) : [...existing, id] } };
  });
  const updateMockScore = (gateId: string, field: "total" | "quant" | "verbal" | "di", value: string) => updateState((previous) => {
    const existing = previous.extensions.sprintMockScores && typeof previous.extensions.sprintMockScores === "object" ? previous.extensions.sprintMockScores as SprintMockScores : {};
    return { ...previous, extensions: { ...previous.extensions, sprintMockScores: { ...existing, [gateId]: { ...(existing[gateId] || {}), [field]: value.replace(/[^0-9]/g, "").slice(0, 3) } } } };
  });
  const openTheory = (skillId: string) => { setSelected(skillId); setSection("All"); setMode("theory"); window.scrollTo({ top: 0, behavior: "smooth" }); };

  if (mode === "plan") return <div className="view learn-sprint"><header className="sprint-hero"><div><span className="eyebrow">675 sprint · 30 days</span><h1>Theory first.<br /><em>Then prove it.</em></h1><p>Fourteen days complete the 18-mechanism theory map before three official score gates. The plan requires about 27 hours each week—8 hours is not enough for this scope unless your baseline is already close.</p></div><div className="sprint-hero-actions"><button className="secondary-button" onClick={() => setMode("theory")}>Open theory library</button><span>Day {currentDay} of 30</span></div></header>
    <section className="sprint-metrics" aria-label="Sprint commitments"><article><b>30</b><span>days</span></article><article><b>27h</b><span>per week</span></article><article><b>≈{Math.round(totalHours)}h</b><span>total work</span></article><article><b>3</b><span>official mocks</span></article></section>
    <section className="sprint-reality"><div><span className="micro-label">Reality check</span><h2>675 is an ambitious outcome, not a guaranteed one.</h2><p>The 30-day schedule is defensible only if you can protect roughly four focused hours a day and respond honestly to the official-mock gates. If Mock 1 is below 615 or Mock 3 is materially below 665, more calendar time is the rigorous answer.</p></div><div className="sprint-progress"><span><b>{completedTasks}</b> / {totalTasks} tasks</span><div><i style={{ width: `${Math.round((completedTasks / totalTasks) * 100)}%` }} /></div><small>{Math.round((completedTasks / totalTasks) * 100)}% complete</small></div></section>
    <section className="theory-gate"><div><span className="micro-label">Theory gate · before Official Mock 1</span><h2>{theoryCompleted.length} of {skills.length} mechanisms reviewed</h2><p>Mark a theory lesson complete only when you can state its trigger, decision sequence, and verification step without looking.</p></div><button className="secondary-button" onClick={() => setMode("theory")}>{theoryCompleted.length === skills.length ? "Theory gate complete ✓" : "Continue theory →"}</button></section>
    <section className="score-gate-section"><div className="section-heading"><div><span className="eyebrow">Official evidence</span><h2>Score gates that can change the plan</h2></div><p>Enter official practice-exam scores. Clarity does not convert its own accuracy into a GMAT score.</p></div><div className="score-gates">{sprintScoreGates.map((gate) => <article className="score-gate" key={gate.id}><header><span>Day {gate.day}</span><b>Target {gate.target}</b></header><h3>{gate.title}</h3><p>{gate.guidance}</p><div className="score-fields">{([['total', 'Total'], ['quant', 'Q'], ['verbal', 'V'], ['di', 'DI']] as const).map(([field, label]) => <label key={field}>{label}<input inputMode="numeric" aria-label={`${gate.title} ${label} score`} placeholder="—" value={mockScores[gate.id]?.[field] || ""} onChange={(event) => updateMockScore(gate.id, field, event.target.value)} /></label>)}</div></article>)}</div></section>
    <section className="sprint-plan"><div className="section-heading"><div><span className="eyebrow">Daily execution</span><h2>Your 30-day checklist</h2></div><p>Each checked task is saved on this device and included in exported backups.</p></div>{sprintPhases.map((phase) => { const phaseDays = sprintDays.filter((day) => day.phase === phase.id); const phaseTaskIds = phaseDays.flatMap((day) => day.tasks.map((_, index) => `day-${day.day}-task-${index}`)); const phaseDone = phaseTaskIds.filter((id) => planCompleted.includes(id)).length; return <details className="sprint-phase" key={phase.id} open={phase.id === "foundation" ? true : undefined}><summary><div><span>{phase.days}</span><h3>{phase.title}</h3><p>{phase.description}</p></div><b>{phaseDone}/{phaseTaskIds.length}</b></summary><div className="sprint-days">{phaseDays.map((day) => { const dayIds = day.tasks.map((_, index) => `day-${day.day}-task-${index}`); const dayDone = dayIds.filter((id) => planCompleted.includes(id)).length; return <article className={`sprint-day ${day.day === currentDay ? "current" : ""} ${dayDone === day.tasks.length ? "complete" : ""}`} key={day.day}><header><span>Day {day.day}{day.day === currentDay ? " · Today" : ""}</span><b>{day.hours}h</b></header><h4>{day.title}</h4>{day.gate && <div className="official-gate-label">Official score gate</div>}<div className="sprint-task-list">{day.tasks.map((task, index) => { const id = `day-${day.day}-task-${index}`; return <label className={planCompleted.includes(id) ? "checked" : ""} key={id}><input type="checkbox" checked={planCompleted.includes(id)} onChange={() => toggleExtensionItem("sprintPlanCompleted", id)} /><span>{task}</span></label>; })}</div>{day.skillIds.length > 0 && <div className="day-theory-links">{day.skillIds.filter((id) => skillMap[id]).map((id) => <button key={id} onClick={() => openTheory(id)}>Open {skillMap[id].title}</button>)}</div>}<footer><span>{dayDone}/{day.tasks.length} complete</span><i><b style={{ width: `${(dayDone / day.tasks.length) * 100}%` }} /></i></footer></article>; })}</div></details>; })}</section>
  </div>;

  return <div className="view"><header className="view-header theory-header"><div><span className="eyebrow">Theory library · {theoryCompleted.length}/{skills.length} reviewed</span><h1>Learn the process,<br />then earn the speed.</h1></div><div className="learn-header-controls"><button className="secondary-button" onClick={() => setMode("plan")}>← 30-day plan</button><div className="segmented">{["All", "Quant", "Verbal", "DI"].map((item) => <button key={item} className={section === item ? "active" : ""} onClick={() => setSection(item)}>{item === "DI" ? "Data" : item}</button>)}</div></div></header><section className="theory-map-progress"><div><b>{Math.round((theoryCompleted.length / skills.length) * 100)}%</b><span>Theory map reviewed</span></div><i><b style={{ width: `${(theoryCompleted.length / skills.length) * 100}%` }} /></i><p>Completion means you can recall the trigger, method, and check—not merely that you opened the page.</p></section><div className="learn-layout"><aside className="skill-list">{visible.map((item, index) => { const mastery = skillMetrics(state, item.id).mastery; const done = theoryCompleted.includes(item.id); return <button key={item.id} className={`${selected === item.id ? "active" : ""} ${done ? "theory-done" : ""}`} onClick={() => setSelected(item.id)}><span>{done ? "✓" : String(index + 1).padStart(2, "0")}</span><div><b>{item.title}</b><small>{item.eyebrow}</small></div><em>{mastery}%</em></button>; })}</aside><article className="lesson-card"><div className="lesson-top"><div><SectionPill section={skill.section} /><span>{skill.eyebrow} · {Math.round(skill.minutes / 60)}h first pass</span></div><span className="mastery-badge">{metrics.mastery}% signal</span></div><h2>{skill.title}</h2><p className="lesson-deck">{skill.summary}</p>{prereqs.length > 0 && <div className="prereqs"><span className="micro-label">Builds on</span>{prereqs.map((item) => <button key={item.id} onClick={() => setSelected(item.id)}>{item.title}</button>)}</div>}<section><span className="micro-label">Decision sequence</span><ol className="lesson-steps">{skill.lesson.map((item, index) => <li key={item}><span>{index + 1}</span>{item}</li>)}</ol></section><section className="worked-example"><span className="micro-label">Worked example</span><h3>{skill.example.prompt}</h3>{skill.example.steps.map((step, index) => <p key={step}><b>{index + 1}.</b> {step}</p>)}</section><div className="lesson-columns"><section><span className="micro-label">Common traps</span><ul>{skill.traps.map((trap) => <li key={trap}>{trap}</li>)}</ul></section><section><span className="micro-label">Solving process</span><p>{skill.process}</p><small>Mastery: {skill.mastery}</small></section></div><div className="lesson-actions"><button className={theoryCompleted.includes(skill.id) ? "secondary-button theory-complete" : "primary-button"} onClick={() => toggleExtensionItem("theoryCompleted", skill.id)}>{theoryCompleted.includes(skill.id) ? "Theory reviewed ✓" : "Mark theory reviewed"}</button><button className="secondary-button" onClick={() => startSkill(skill.id)}>Practice this skill →</button><button className="secondary-button" onClick={() => { const now = new Date().toISOString(); updateState((previous) => ({ ...previous, reviews: { ...previous.reviews, [skill.id]: { skillId: skill.id, level: 0, interval: 1, lastAt: now, dueAt: addDays(now, 1) } } })); }}>Add to review</button></div></article></div></div>;
}

function Practice({ state, updateState, initialSkill, clearInitialSkill }: { state: AppState; updateState: (fn: (state: AppState) => AppState) => void; initialSkill: string | null; clearInitialSkill: () => void }) {
  const [section, setSection] = useState("");
  const [type, setType] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [timed, setTimed] = useState(true);
  const [queue, setQueue] = useState<Question[]>([]);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState(0);
  useEffect(() => { if (initialSkill) { const chosen = pickQuestions(state, questions, { skillId: initialSkill, count: 5 }); setQueue(chosen); setIndex(0); setScore(0); clearInitialSkill(); } }, [initialSkill, state, clearInitialSkill]);
  const availableTypes = questionTypes.filter((candidate) => !section || questions.some((question) => question.section === section && question.type === candidate));
  const start = () => { setQueue(pickQuestions(state, questions, { section: section || undefined, type: type || undefined, difficulty: difficulty || undefined, count: 5 })); setIndex(0); setScore(0); };
  if (queue.length && index < queue.length) return <div className="view practice-active"><div className="practice-bar"><button className="text-button" onClick={() => setQueue([])}>← Exit set</button><div><span>Question {index + 1} of {queue.length}</span><div className="set-progress"><i style={{ width: `${((index + 1) / queue.length) * 100}%` }} /></div></div><span>{score} correct</span></div><QuestionCard key={`${queue[index].id}-${index}`} question={queue[index]} state={state} updateState={updateState} mode={timed ? "timed-topic" : "untimed"} onFinished={(correct) => { if (correct) setScore((value) => value + 1); setIndex((value) => value + 1); }} delayed={state.settings.explanationTiming === "delayed"} /></div>;
  if (queue.length && index >= queue.length) return <div className="view"><section className="completion-card"><span className="completion-mark">{score >= 4 ? "↗" : "↺"}</span><span className="eyebrow">Set complete</span><h1>{score} of {queue.length}</h1><p>{score >= 4 ? "Accuracy is stable enough to add timing pressure or mix an older skill." : "Review the misses by cause, then repeat the process on fresh questions."}</p><div><button className="primary-button" onClick={start}>Build another set</button><button className="secondary-button" onClick={() => setQueue([])}>Change filters</button></div></section></div>;
  return <div className="view"><header className="view-header"><div><span className="eyebrow">Deliberate practice</span><h1>Build a set with<br />a reason behind it.</h1></div><p>Five fresh questions. Recent items rotate to the back automatically.</p></header><section className="builder-card"><div className="builder-grid"><label>Section<select value={section} onChange={(event) => { setSection(event.target.value); setType(""); }}><option value="">Mixed sections</option>{sections.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label><label>Question type<select value={type} onChange={(event) => setType(event.target.value)}><option value="">Mixed types</option>{availableTypes.map((item) => <option key={item}>{item}</option>)}</select></label><label>Difficulty<select value={difficulty} onChange={(event) => setDifficulty(event.target.value)}><option value="">Adaptive mix</option><option>Easy</option><option>Medium</option><option>Hard</option></select></label></div><div className="mode-row"><button className={timed ? "active" : ""} onClick={() => setTimed(true)}><b>Timed</b><small>Pacing target visible</small></button><button className={!timed ? "active" : ""} onClick={() => setTimed(false)}><b>Untimed</b><small>Process over pace</small></button></div><div className="builder-summary"><div><span>5</span><p>original questions</p></div><div><span>{section ? sections.find((item) => item.id === section)?.minutes || 45 : "≈10"}</span><p>{section ? "official section min" : "minutes"}</p></div><div><span>100%</span><p>full explanations</p></div><button className="primary-button" onClick={start}>Start practice →</button></div></section><section className="format-strip"><span className="micro-label">Official formats covered</span><div>{questionTypes.map((item) => <span key={item}>{item}</span>)}</div></section></div>;
}

function Review({ state, updateState }: { state: AppState; updateState: (fn: (state: AppState) => AppState) => void }) {
  const now = new Date();
  const ranked = [...skills].sort((a, b) => { const ra = state.reviews[a.id]; const rb = state.reviews[b.id]; return Number(!ra) - Number(!rb) || new Date(ra?.dueAt || 0).getTime() - new Date(rb?.dueAt || 0).getTime() || skillMetrics(state, a.id).mastery - skillMetrics(state, b.id).mastery; });
  const [index, setIndex] = useState(0);
  const skill = ranked[index % ranked.length];
  const review = state.reviews[skill.id];
  const rate = (gotIt: boolean) => { const currentLevel = review?.level || 0; const intervals = [1, 3, 7, 14, 30]; const nextLevel = gotIt ? Math.min(4, currentLevel + 1) : Math.max(0, currentLevel - 1); const interval = gotIt ? intervals[nextLevel] : 1; const timestamp = new Date().toISOString(); updateState((previous) => ({ ...previous, reviews: { ...previous.reviews, [skill.id]: { skillId: skill.id, level: nextLevel, interval, lastAt: timestamp, dueAt: addDays(timestamp, interval) } } })); setIndex((value) => value + 1); };
  const dueCount = Object.values(state.reviews).filter((item) => new Date(item.dueAt) <= now).length;
  return <div className="view"><header className="view-header"><div><span className="eyebrow">Spaced review</span><h1>Recall the pattern,<br />not the old answer.</h1></div><p>{dueCount} scheduled review{dueCount === 1 ? "" : "s"} due. Ratings change the next interval.</p></header><div className="review-layout"><article className="review-card"><div className="review-card-top"><SectionPill section={skill.section} /><span>{review && new Date(review.dueAt) <= now ? "Due now" : review ? `Due ${new Date(review.dueAt).toLocaleDateString()}` : "New review"}</span></div><span className="micro-label">Reasoning pattern</span><h2>{skill.title}</h2><p className="review-prompt">Without looking back, explain the process in your own words. What decision must happen first?</p><details><summary>Reveal the process</summary><div className="reveal"><p>{skill.process}</p><ul>{skill.lesson.map((item) => <li key={item}>{item}</li>)}</ul><div className="trap-callout"><b>Trap to recognize</b>{skill.traps[0]}</div></div></details><div className="review-actions"><button className="needs-button" onClick={() => rate(false)}>Needs review <small>again tomorrow</small></button><button className="got-button" onClick={() => rate(true)}>Got it <small>expand interval</small></button></div></article><aside className="review-queue"><span className="micro-label">Priority queue</span>{ranked.slice(index + 1, index + 6).map((item) => <button key={item.id} onClick={() => setIndex(ranked.indexOf(item))}><SectionPill section={item.section} /><span>{item.title}</span><small>{skillMetrics(state, item.id).mastery}%</small></button>)}</aside></div></div>;
}

function ErrorLog({ state, updateState }: { state: AppState; updateState: (fn: (state: AppState) => AppState) => void }) {
  const recurring = recurringErrors(state);
  const [filter, setFilter] = useState("Open");
  const entries = state.errors.filter((entry) => filter === "All" || (filter === "Open" ? !entry.resolved : entry.resolved));
  const updateError = (id: string, patch: Partial<AppState["errors"][number]>) => updateState((previous) => ({ ...previous, errors: previous.errors.map((entry) => entry.id === id ? { ...entry, ...patch } : entry) }));
  return <div className="view"><header className="view-header"><div><span className="eyebrow">Error lab</span><h1>Name the cause.<br />Keep the lesson.</h1></div><div className="segmented">{["Open", "Resolved", "All"].map((item) => <button className={filter === item ? "active" : ""} key={item} onClick={() => setFilter(item)}>{item}</button>)}</div></header>{recurring.length > 0 && <section className="pattern-banner"><span className="micro-label">Recurring pattern</span><h2>{recurring[0][0]} appears most often.</h2><p>{recurring[0][1]} open {recurring[0][1] === 1 ? "entry" : "entries"}. Use the note field to turn each miss into a future decision rule.</p></section>}<section className="error-list">{entries.length ? entries.slice().reverse().map((entry) => { const question = questions.find((item) => item.id === entry.questionId); return <article key={entry.id}><div className="error-head"><div><SectionPill section={question?.section || "DI"} /><b>{question?.id}</b><span>{question?.type}</span></div><label className="resolve-toggle"><input type="checkbox" checked={entry.resolved} onChange={(event) => updateError(entry.id, { resolved: event.target.checked })} />Resolved</label></div><p>{question?.prompt.split("\n")[0]}</p><div className="error-fields"><label>Why did it happen?<select value={entry.category} onChange={(event) => updateError(entry.id, { category: event.target.value as ErrorCategory })}>{errorCategories.map((category) => <option key={category}>{category}</option>)}</select></label><label>Lesson learned<textarea value={entry.lesson} onChange={(event) => updateError(entry.id, { lesson: event.target.value })} placeholder="Next time, I will…" /></label></div><details><summary>See the underlying trap</summary><p>{question?.trap}</p></details></article>; }) : <div className="empty-state"><span>○</span><h2>No {filter.toLowerCase()} errors</h2><p>Missed practice questions arrive here automatically.</p></div>}</section></div>;
}

type MockResponse = { answer: Answer; confidence: Confidence; elapsed: number; initialAnswer: Answer };
type MockConfig = { kind: "full" | "section"; section?: "Quant" | "Verbal" | "DI"; order: ("Quant" | "Verbal" | "DI")[]; breakAfter: 1 | 2 };

function selectMockQuestions(section: "Quant" | "Verbal" | "DI") {
  if (section === "Quant") return questions.filter((question) => question.section === "Quant").slice(0, 21);
  if (section === "Verbal") return questions.filter((question) => question.section === "Verbal").slice(0, 23);
  const types = ["Data Sufficiency", "Multi-Source Reasoning", "Table Analysis", "Graphics Interpretation", "Two-Part Analysis"];
  return types.flatMap((type) => questions.filter((question) => question.type === type).slice(0, 4));
}

function MockRunner({ config, updateState, exit }: { config: MockConfig; updateState: (fn: (state: AppState) => AppState) => void; exit: () => void }) {
  const order = config.kind === "section" ? [config.section!] : config.order;
  const sectionSets = useMemo(() => order.map((section) => ({ section, questions: selectMockQuestions(section) })), [order]);
  const [sectionIndex, setSectionIndex] = useState(0);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [timeLeft, setTimeLeft] = useState(2700);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [confidence, setConfidence] = useState<Confidence | "">("");
  const [responses, setResponses] = useState<Record<string, MockResponse>>({});
  const [bookmarks, setBookmarks] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [reviewTarget, setReviewTarget] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<string, number>>({});
  const [breakActive, setBreakActive] = useState(false);
  const [breakTime, setBreakTime] = useState(600);
  const [finished, setFinished] = useState(false);
  const questionStarted = useRef(Date.now());
  const currentSet = sectionSets[sectionIndex];
  const activeIndex = reviewTarget ?? questionIndex;
  const question = currentSet?.questions[activeIndex];

  const finishSection = () => {
    if (sectionIndex >= sectionSets.length - 1) { finalize(); return; }
    if (config.kind === "full" && sectionIndex + 1 === config.breakAfter) { setBreakActive(true); setBreakTime(600); return; }
    setSectionIndex((value) => value + 1); setQuestionIndex(0); setTimeLeft(2700); setReviewing(false); setReviewTarget(null); setAnswer(null); setConfidence(""); questionStarted.current = Date.now();
  };
  const continueAfterBreak = () => { setBreakActive(false); setSectionIndex((value) => value + 1); setQuestionIndex(0); setTimeLeft(2700); setReviewing(false); setReviewTarget(null); setAnswer(null); setConfidence(""); questionStarted.current = Date.now(); };
  const finalize = () => {
    const now = new Date().toISOString();
    const allQuestions = sectionSets.flatMap((set) => set.questions);
    const newAttempts = allQuestions.filter((item) => responses[item.id]).map((item) => { const response = responses[item.id]; return { id: crypto.randomUUID(), questionId: item.id, skillId: item.skillId, section: item.section, correct: isAnswerCorrect(item, response.answer), elapsed: response.elapsed, target: item.targetSeconds, confidence: response.confidence, answer: response.answer, mode: config.kind === "full" ? "full-mock" : "section-test", createdAt: now } as AppState["attempts"][number]; });
    const missed = newAttempts.filter((attempt) => !attempt.correct);
    updateState((previous) => ({ ...previous, attempts: [...previous.attempts, ...newAttempts], errors: [...previous.errors, ...missed.map((attempt) => ({ id: crypto.randomUUID(), questionId: attempt.questionId, skillId: attempt.skillId, category: attempt.confidence === "Guessing" ? "Guessed" as ErrorCategory : "Logic error" as ErrorCategory, lesson: "", createdAt: now, resolved: false }))], sessions: [...previous.sessions, { id: crypto.randomUUID(), kind: config.kind === "full" ? "Full simulation" : `${config.section} section test`, completedAt: now, correct: newAttempts.filter((attempt) => attempt.correct).length, total: newAttempts.length, seconds: newAttempts.reduce((sum, attempt) => sum + attempt.elapsed, 0) }] }));
    setFinished(true);
  };
  useEffect(() => { if (finished || breakActive) return; const timer = window.setInterval(() => setTimeLeft((value) => { if (value <= 1) { window.setTimeout(finishSection, 0); return 0; } return value - 1; }), 1000); return () => window.clearInterval(timer); });
  useEffect(() => { if (!breakActive) return; const timer = window.setInterval(() => setBreakTime((value) => { if (value <= 1) { window.setTimeout(continueAfterBreak, 0); return 0; } return value - 1; }), 1000); return () => window.clearInterval(timer); });
  useEffect(() => { if (!question) return; const stored = responses[question.id]; setAnswer(stored?.answer || null); setConfidence(stored?.confidence || ""); questionStarted.current = Date.now(); }, [question?.id, reviewTarget]);

  const saveAndAdvance = () => {
    if (!question || !answer || !confidence || !answerComplete(question, answer)) return;
    const existing = responses[question.id];
    const isEdit = Boolean(existing) && JSON.stringify(existing.answer) !== JSON.stringify(answer);
    if (reviewTarget !== null && isEdit && (edits[currentSet.section] || 0) >= 3) return;
    const elapsed = Math.max(1, Math.round((Date.now() - questionStarted.current) / 1000));
    setResponses((previous) => ({ ...previous, [question.id]: { answer, confidence, elapsed: (existing?.elapsed || 0) + elapsed, initialAnswer: existing?.initialAnswer || answer } }));
    if (reviewTarget !== null) { if (isEdit) setEdits((previous) => ({ ...previous, [currentSet.section]: (previous[currentSet.section] || 0) + 1 })); setReviewTarget(null); setAnswer(null); setConfidence(""); return; }
    if (questionIndex < currentSet.questions.length - 1) { setQuestionIndex((value) => value + 1); setAnswer(null); setConfidence(""); }
    else { setReviewing(true); setReviewTarget(null); }
  };
  if (finished) {
    const all = sectionSets.flatMap((set) => set.questions).filter((item) => responses[item.id]);
    const correctCount = all.filter((item) => isAnswerCorrect(item, responses[item.id].answer)).length;
    const missed = all.filter((item) => !isAnswerCorrect(item, responses[item.id].answer));
    return <div className="view"><section className="mock-result"><span className="eyebrow">Unofficial practice analysis</span><h1>{correctCount} / {all.length}</h1><p>This is raw accuracy, not an official GMAT score. Review the process patterns before taking another simulation.</p><div className="mock-summary-grid">{order.map((section) => { const set = all.filter((item) => item.section === section); return <article key={section}><SectionPill section={section} /><b>{set.filter((item) => isAnswerCorrect(item, responses[item.id].answer)).length}/{set.length}</b><small>{Math.round(accuracy(set.map((item) => ({ correct: isAnswerCorrect(item, responses[item.id].answer) } as AppState["attempts"][number]))) * 100)}% accuracy</small></article>; })}</div><button className="primary-button" onClick={exit}>Return to mock exams</button></section><section className="post-analysis"><h2>Missed-question analysis</h2>{missed.map((item) => <details key={item.id}><summary><SectionPill section={item.section} /> {item.id} · {item.type}</summary><div className="post-analysis-copy"><CopyButton label="Copy question" text={questionCopyText(item)} /><CopyButton label="Copy answer" text={answerCopyText(item, responses[item.id].answer)} /></div><p>{item.explanation}</p><div className="trap-callout"><b>Process repair</b>{item.approach}</div></details>)}</section></div>;
  }
  if (breakActive) return <div className="view"><section className="break-screen"><span className="eyebrow">Optional break</span><h1>{formatTime(breakTime)}</h1><p>On test day, follow the proctor and on-screen rules. Return on time; an overrun may reduce the next section’s time.</p><button className="primary-button" onClick={continueAfterBreak}>End break and continue</button></section></div>;
  if (reviewing && reviewTarget === null) return <div className="view"><section className="review-screen"><span className="eyebrow">{currentSet.section} · Question Review & Edit</span><h1>{formatTime(timeLeft)} remaining</h1><p>You may revisit any question and edit at most three answers. Edits used: <b>{edits[currentSet.section] || 0} / 3</b>.</p><div className="review-grid">{currentSet.questions.map((item, index) => <button key={item.id} className={`${bookmarks.includes(item.id) ? "bookmarked" : ""} ${responses[item.id] ? "answered" : ""}`} onClick={() => setReviewTarget(index)}><span>{index + 1}</span>{bookmarks.includes(item.id) && <i>◇</i>}</button>)}</div><button className="primary-button" onClick={finishSection}>{sectionIndex === sectionSets.length - 1 ? "Finish exam" : "Finish section"} →</button></section></div>;
  if (!question) return null;
  const saved = responses[question.id];
  const editLimitReached = reviewTarget !== null && Boolean(saved) && JSON.stringify(saved.answer) !== JSON.stringify(answer) && (edits[currentSet.section] || 0) >= 3;
  return <div className="view mock-active"><header className="mock-bar"><button className="text-button" onClick={exit}>Exit</button><div><b>{currentSet.section}</b><span>{reviewTarget !== null ? `Review question ${reviewTarget + 1}` : `${questionIndex + 1} of ${currentSet.questions.length}`}</span></div><span className={timeLeft < 300 ? "danger" : ""}>{formatTime(timeLeft)}</span></header><article className="question-card"><header className="question-meta"><div><SectionPill section={question.section} /><span>{question.type}</span><span>•</span><span>{question.difficulty}</span></div><button className={`icon-button ${bookmarks.includes(question.id) ? "active" : ""}`} onClick={() => setBookmarks((previous) => previous.includes(question.id) ? previous.filter((id) => id !== question.id) : [...previous, question.id])}>◇ Bookmark</button></header><SupportView support={question.support} /><div className="question-prompt-heading"><h2 className="question-prompt">{question.prompt}</h2><CopyButton label="Copy question" text={questionCopyText(question)} /></div><QuestionInput question={question} answer={answer} setAnswer={setAnswer} /><details className="scratchpad"><summary>Open scratchpad</summary><textarea aria-label="Scratchpad" /></details><footer className="submit-row"><label>Confidence<select value={confidence} onChange={(event) => setConfidence(event.target.value as Confidence)}><option value="">Choose…</option>{confidenceOptions.map((option) => <option key={option}>{option}</option>)}</select></label><button className="primary-button" disabled={!confidence || !answerComplete(question, answer) || editLimitReached} onClick={saveAndAdvance}>{reviewTarget !== null ? "Save review" : questionIndex === currentSet.questions.length - 1 ? "Open review screen" : "Save & next"}</button></footer>{editLimitReached && <p className="form-error">Three-answer edit limit reached for this section.</p>}</article></div>;
}

function MockExams({ state, updateState }: { state: AppState; updateState: (fn: (state: AppState) => AppState) => void }) {
  const [config, setConfig] = useState<MockConfig | null>(null);
  const [section, setSection] = useState<"Quant" | "Verbal" | "DI">("Quant");
  const [order, setOrder] = useState<("Quant" | "Verbal" | "DI")[]>(state.profile.sectionOrder);
  const [breakAfter, setBreakAfter] = useState<1 | 2>(1);
  if (config) return <MockRunner config={config} updateState={updateState} exit={() => setConfig(null)} />;
  const rotateOrder = () => setOrder(([first, second, third]) => [second, third, first]);
  return <div className="view"><header className="view-header"><div><span className="eyebrow">Exam conditions</span><h1>Rehearse decisions,<br />not a fake score.</h1></div><p>Official counts, 45-minute sections, optional break, bookmarks, and a three-edit limit. Scoring remains explicitly unofficial.</p></header><div className="mock-grid"><article className="mock-card featured"><span className="micro-label">Full simulation · 2h 15m + optional break</span><h2>64 questions. Three clean sections.</h2><div className="exam-route">{order.map((item, index) => <span key={item}><SectionPill section={item} />{index + 1 === breakAfter && <i>10-min break</i>}</span>)}</div><div className="config-row"><button className="secondary-button" onClick={rotateOrder}>Rotate order</button><label>Break after<select value={breakAfter} onChange={(event) => setBreakAfter(Number(event.target.value) as 1 | 2)}><option value={1}>Section 1</option><option value={2}>Section 2</option></select></label></div><button className="primary-button" onClick={() => { updateState((previous) => ({ ...previous, profile: { ...previous.profile, sectionOrder: order } })); setConfig({ kind: "full", order, breakAfter }); }}>Start full simulation →</button><small>Questions are original. Item selection and results do not reproduce GMAC adaptivity or scoring.</small></article><article className="mock-card"><span className="micro-label">Section test · 45 min</span><h2>Practice one pacing system.</h2><label>Section<select value={section} onChange={(event) => setSection(event.target.value as typeof section)}>{sections.map((item) => <option key={item.id} value={item.id}>{item.label} · {item.questions} questions</option>)}</select></label><button className="secondary-button" onClick={() => setConfig({ kind: "section", section, order: [section], breakAfter: 1 })}>Start section test</button></article></div><section className="past-sessions"><div className="section-heading"><div><span className="eyebrow">Post-test history</span><h2>Recent timed sessions</h2></div></div>{state.sessions.length ? state.sessions.slice(-5).reverse().map((session) => <article key={session.id}><div><b>{session.kind}</b><small>{new Date(session.completedAt).toLocaleDateString()}</small></div><span>{session.correct}/{session.total}</span><small>{formatTime(session.seconds)} active response time</small></article>) : <p>No completed simulation yet. Start with a section test if full-length stamina is new.</p>}</section></div>;
}

function MiniBars({ values, labels }: { values: number[]; labels: string[] }) {
  const max = Math.max(1, ...values);
  return <div className="mini-bars" aria-label={labels.map((label, index) => `${label}: ${values[index]}`).join(", ")}>{values.map((value, index) => <div key={labels[index]}><i style={{ height: `${Math.max(6, (value / max) * 100)}%` }} /><span>{labels[index]}</span></div>)}</div>;
}

function Analytics({ state }: { state: AppState }) {
  const recent = state.attempts.slice(-30);
  const bySection = sections.map((section) => { const attempts = state.attempts.filter((attempt) => attempt.section === section.id); return { ...section, attempts, accuracy: Math.round(accuracy(attempts) * 100), median: Math.round(median(attempts.map((attempt) => attempt.elapsed))) }; });
  const confidence = confidenceOptions.map((label) => { const attempts = state.attempts.filter((attempt) => attempt.confidence === label); return { label, value: Math.round(accuracy(attempts) * 100), count: attempts.length }; });
  const errorData = recurringErrors(state);
  const rec = recommendation(state, skills);
  return <div className="view"><header className="view-header"><div><span className="eyebrow">Performance signals</span><h1>See accuracy.<br />See speed. Don’t blur them.</h1></div><p>Readiness is a transparent learning signal, never an official score estimate.</p></header><section className="analytics-grid"><article className="analytics-card wide"><div className="card-head"><div><span className="micro-label">Last 30 responses</span><h2>Accuracy over time</h2></div><b>{recent.length ? Math.round(accuracy(recent) * 100) : 0}%</b></div><MiniBars values={recent.map((attempt) => attempt.correct ? 100 : 12)} labels={recent.map((_, index) => String(index + 1))} /><small>Full-height bar = correct. Short bar = missed. Sequence is oldest to newest.</small></article><article className="analytics-card recommendation-card"><span className="micro-label">Recommended next</span><SectionPill section={rec.skill.section} /><h2>{rec.skill.title}</h2><p>{rec.reasons.join(" · ")}</p><div className="progress-line"><span style={{ width: `${rec.metrics.mastery}%` }} /></div><small>{rec.metrics.mastery}% mastery signal</small></article></section><section className="analytics-grid thirds">{bySection.map((item) => <article className="analytics-card" key={item.id}><SectionPill section={item.id} /><h3>{item.label}</h3><div className="paired-metrics"><div><b>{item.accuracy}%</b><span>accuracy</span></div><div><b>{item.median ? formatTime(item.median) : "—"}</b><span>median time</span></div></div><small>{item.attempts.length} recorded attempts</small></article>)}</section><section className="analytics-grid"><article className="analytics-card"><span className="micro-label">Confidence calibration</span><h2>When certainty earns trust</h2>{confidence.map((item) => <div className="h-bar" key={item.label}><span>{item.label}<small>{item.count} tries</small></span><div><i style={{ width: `${item.value}%` }} /></div><b>{item.value}%</b></div>)}</article><article className="analytics-card"><span className="micro-label">Error distribution</span><h2>Causes, not just misses</h2>{errorData.length ? errorData.slice(0, 6).map(([label, value]) => <div className="h-bar" key={label}><span>{label}</span><div><i style={{ width: `${Math.min(100, (value / errorData[0][1]) * 100)}%` }} /></div><b>{value}</b></div>) : <p className="muted-copy">Classify a missed question to reveal recurring causes.</p>}</article></section></div>;
}

function DataTools({ state, updateState }: { state: AppState; updateState: (fn: (state: AppState) => AppState) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState("");
  return <div className="data-tools"><button onClick={() => { downloadBackup(state); setMessage("Backup downloaded."); }}>Export backup</button><button onClick={() => inputRef.current?.click()}>Import backup</button><input ref={inputRef} type="file" accept="application/json" hidden onChange={async (event) => { const file = event.target.files?.[0]; if (!file) return; try { const imported = parseImportedState(await file.text()); updateState(() => prepareState(imported)); setMessage("Backup restored."); } catch (error) { setMessage(error instanceof Error ? error.message : "Could not import backup."); } event.target.value = ""; }} />{message && <span role="status">{message}</span>}</div>;
}

export default function Home() {
  const [state, setState] = useState<AppState>(() => createDefaultState());
  const [hydrated, setHydrated] = useState(false);
  const [view, setView] = useState<View>("Dashboard");
  const [initialSkill, setInitialSkill] = useState<string | null>(null);
  useEffect(() => { setState(prepareState(loadState())); setHydrated(true); if ("serviceWorker" in navigator) navigator.serviceWorker.register(new URL("./sw.js", window.location.href).pathname).catch(() => undefined); }, []);
  useEffect(() => { if (hydrated) saveState(state); }, [state, hydrated]);
  useEffect(() => { if (hydrated) window.scrollTo({ top: 0, behavior: "auto" }); }, [view]);
  const updateState = (fn: (state: AppState) => AppState) => setState((previous) => fn(previous));
  const startSkill = (skillId: string) => { setInitialSkill(skillId); setView("Practice"); };
  const renderView = () => {
    if (view === "Dashboard") return <Dashboard state={state} setView={setView} updateState={updateState} startRecommended={startSkill} />;
    if (view === "Learn") return <Learn state={state} updateState={updateState} startSkill={startSkill} />;
    if (view === "Practice") return <Practice state={state} updateState={updateState} initialSkill={initialSkill} clearInitialSkill={() => setInitialSkill(null)} />;
    if (view === "Review") return <Review state={state} updateState={updateState} />;
    if (view === "Error Log") return <ErrorLog state={state} updateState={updateState} />;
    if (view === "Mock Exams") return <MockExams state={state} updateState={updateState} />;
    return <Analytics state={state} />;
  };
  return <main className="app-shell">
    <aside className="sidebar"><Brand /><nav aria-label="Primary navigation">{navItems.map((item) => <button key={item} className={view === item ? "active" : ""} onClick={() => setView(item)}><span aria-hidden="true">{navGlyphs[item]}</span>{item}</button>)}</nav><div className="sidebar-bottom"><DataTools state={state} updateState={updateState} /><p>Independent practice app.<br />Not affiliated with GMAC.</p></div></aside>
    <header className="mobile-header"><Brand /><label><span className="sr-only">Current area</span><select value={view} onChange={(event) => setView(event.target.value as View)}>{navItems.map((item) => <option key={item}>{item}</option>)}</select></label></header>
    <section className="main-canvas">{hydrated ? renderView() : <div className="loading-state"><span /><p>Preparing your study plan…</p></div>}<footer className="site-footer"><p>Clarity GMAT uses original practice content. Readiness and practice results are unofficial.</p><DataTools state={state} updateState={updateState} /></footer></section>
    <nav className="mobile-nav" aria-label="Quick navigation">
      {mobilePrimary.map((item) => <button key={item} className={view === item ? "active" : ""} onClick={() => setView(item)}><span aria-hidden="true">{navGlyphs[item]}</span>{item === "Dashboard" ? "Today" : item}</button>)}
      <label className={mobileMore.includes(view) ? "active" : ""}><span aria-hidden="true">•••</span><b>More</b><select aria-label="More study areas" value={mobileMore.includes(view) ? view : ""} onChange={(event) => setView(event.target.value as View)}><option value="" disabled>More</option>{mobileMore.map((item) => <option key={item}>{item}</option>)}</select></label>
    </nav>
  </main>;
}
