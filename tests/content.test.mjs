import test from "node:test";
import assert from "node:assert/strict";
import { validateContent } from "../lib/validate-content.mjs";
import { questions, questionTypes } from "../content/questions.mjs";

test("question and curriculum content passes structural validation", () => {
  const result = validateContent();
  assert.deepEqual(result.errors, []);
  assert.equal(result.questionCount, 94);
  assert.equal(Object.keys(result.counts).length, 8);
});

test("every official question type has at least ten original questions", () => {
  for (const type of questionTypes) {
    const matching = questions.filter((question) => question.type === type);
    assert.ok(matching.length >= 10, `${type} has only ${matching.length}`);
    assert.ok(matching.every((question) => question.source === "original practice content"));
  }
});

test("the bank can construct a non-repeating current-format mock", () => {
  const quant = questions.filter((question) => question.section === "Quant");
  const verbal = questions.filter((question) => question.section === "Verbal");
  const di = questions.filter((question) => question.section === "DI");
  assert.ok(quant.length >= 21);
  assert.ok(verbal.length >= 23);
  assert.ok(di.length >= 20);
  assert.equal(new Set(questions.map((question) => question.id)).size, questions.length);
});

test("data sufficiency statements are evaluated independently", () => {
  const percentBase = questions.find((question) => question.id === "D-DS-005");
  assert.ok(percentBase);
  assert.equal(percentBase.correct, "A");
  assert.match(percentBase.explanation, /statement \(2\) is insufficient/i);
  assert.match(percentBase.trap, /cannot be imported|testing the statements independently/i);
});
