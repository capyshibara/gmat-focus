import { questions, questionTypes } from "../content/questions.mjs";
import { skills } from "../content/skills.mjs";

export function validateContent() {
  const errors = [];
  const ids = new Set();
  const skillIds = new Set(skills.map((skill) => skill.id));
  const validSections = new Set(["Quant", "Verbal", "DI"]);
  const validDifficulties = new Set(["Easy", "Medium", "Hard"]);
  const validFormats = new Set(["single", "matrix", "dropdown", "twoPart"]);

  for (const skill of skills) {
    if (!skill.id || !skill.title || !skill.summary || !skill.lesson?.length) errors.push(`Incomplete skill ${skill.id || "<missing>"}`);
    for (const prerequisite of skill.prerequisites || []) if (!skillIds.has(prerequisite)) errors.push(`Skill ${skill.id} references missing prerequisite ${prerequisite}`);
  }

  for (const question of questions) {
    const label = question.id || "<missing>";
    if (ids.has(label)) errors.push(`Duplicate question ID ${label}`);
    ids.add(label);
    for (const field of ["id", "section", "type", "topic", "subtopic", "skillId", "difficulty", "format", "prompt", "explanation", "trap", "approach", "source", "validationNotes"]) {
      if (!question[field]) errors.push(`${label} missing ${field}`);
    }
    if (!validSections.has(question.section)) errors.push(`${label} invalid section ${question.section}`);
    if (!validDifficulties.has(question.difficulty)) errors.push(`${label} invalid difficulty ${question.difficulty}`);
    if (!validFormats.has(question.format)) errors.push(`${label} invalid format ${question.format}`);
    if (!skillIds.has(question.skillId)) errors.push(`${label} references missing skill ${question.skillId}`);
    for (const prerequisite of question.prerequisites || []) if (!skillIds.has(prerequisite)) errors.push(`${label} references missing prerequisite ${prerequisite}`);
    if (!Number.isFinite(question.targetSeconds) || question.targetSeconds <= 0) errors.push(`${label} invalid targetSeconds`);
    if (question.source !== "original practice content") errors.push(`${label} has invalid source classification`);
    if (!question.distractorExplanations || !Object.keys(question.distractorExplanations).length) errors.push(`${label} missing distractor explanations`);

    if (question.format === "single") {
      if (!Array.isArray(question.choices) || question.choices.length < 2) errors.push(`${label} has invalid choices`);
      if (typeof question.correct !== "string" || !question.choices?.some((choice) => choice.id === question.correct)) errors.push(`${label} has invalid correct answer`);
    }
    if (question.format === "matrix") {
      if (!question.statements?.length || !question.responseOptions?.length) errors.push(`${label} malformed matrix`);
      for (const statement of question.statements || []) if (!question.responseOptions?.includes(question.correct?.[statement.id])) errors.push(`${label} invalid matrix answer ${statement.id}`);
    }
    if (question.format === "dropdown") {
      if (!question.blanks?.length) errors.push(`${label} missing dropdown blanks`);
      for (const blank of question.blanks || []) if (!blank.choices.some((choice) => choice.id === question.correct?.[blank.id])) errors.push(`${label} invalid dropdown answer ${blank.id}`);
    }
    if (question.format === "twoPart") {
      if (question.tasks?.length !== 2 || !question.rows?.length) errors.push(`${label} malformed two-part data`);
      for (const task of question.tasks || []) if (!question.rows?.some((row) => row.id === question.correct?.[task.id])) errors.push(`${label} invalid two-part answer ${task.id}`);
    }

    const support = question.support;
    if (support?.kind === "table") {
      if (!support.columns?.length || !support.rows?.length) errors.push(`${label} malformed table`);
      for (const row of support.rows || []) if (row.length !== support.columns.length) errors.push(`${label} table row width mismatch`);
    }
    if (support?.kind === "chart") {
      if (!support.labels?.length || !support.series?.length) errors.push(`${label} malformed chart`);
      for (const series of support.series || []) if (series.values.length !== support.labels.length || series.values.some((value) => !Number.isFinite(value))) errors.push(`${label} malformed chart series ${series.name}`);
    }
    if (support?.kind === "sources" && (!support.sources?.length || support.sources.some((source) => !source.label || !source.content))) errors.push(`${label} malformed sources`);
  }

  for (const type of questionTypes) if (!questions.some((question) => question.type === type)) errors.push(`Question type not covered: ${type}`);
  const counts = Object.fromEntries(questionTypes.map((type) => [type, questions.filter((question) => question.type === type).length]));
  return { errors, counts, questionCount: questions.length, skillCount: skills.length };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = validateContent();
  if (result.errors.length) {
    console.error(result.errors.join("\n"));
    process.exitCode = 1;
  } else {
    console.log(`Validated ${result.questionCount} questions across ${Object.keys(result.counts).length} official question types and ${result.skillCount} skills.`);
    console.log(JSON.stringify(result.counts));
  }
}
