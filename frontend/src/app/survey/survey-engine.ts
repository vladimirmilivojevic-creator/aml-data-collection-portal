// The questionnaire rules in TypeScript, for instant feedback while typing.
// Same logic as backend/app/domain.py (the API re-checks on submit and is the authority);
// shared/validation-cases.json is run by both test suites so the two cannot drift apart.

import { Answers, Issue, Question, Rule, SurveyDefinition, TableValue, Text } from '../core/models';

const MESSAGES: Record<string, Text> = {
  required: { en: 'This answer is required.', de: 'Diese Angabe ist erforderlich.' },
  number: { en: 'Enter a number.', de: 'Bitte eine Zahl eingeben.' },
  integer: { en: 'Enter a whole number.', de: 'Bitte eine ganze Zahl eingeben.' },
  min: { en: 'Must be at least {limit}.', de: 'Muss mindestens {limit} sein.' },
  max: { en: 'Must be at most {limit}.', de: 'Darf höchstens {limit} sein.' },
  option: { en: 'Choose one of the options.', de: 'Bitte eine der Optionen wählen.' },
  boolean: { en: 'Answer yes or no.', de: 'Bitte mit Ja oder Nein antworten.' },
  text: { en: 'Enter text.', de: 'Bitte Text eingeben.' },
  table: {
    en: 'Fill in every cell with a whole number of 0 or more.',
    de: 'Bitte jede Zelle mit einer ganzen Zahl ab 0 ausfüllen.',
  },
};

export function questions(definition: SurveyDefinition): Question[] {
  return definition.sections.flatMap((section) => section.questions);
}

/** Conditional questions: shown only when another answer has a given value. */
export function isVisible(question: Question, answers: Answers): boolean {
  const condition = question.visibleIf;
  return !condition || answers[condition.question] === condition.equals;
}

export function isEmpty(value: unknown): boolean {
  if (value !== null && typeof value === 'object') {
    return Object.values(value as TableValue).every((row) =>
      Object.values(row ?? {}).every((cell) => isEmpty(cell)),
    );
  }
  return value === null || value === undefined || value === '';
}

/** Keep only answers to known questions that are currently visible (as the API does). */
export function cleanAnswers(definition: SurveyDefinition, answers: Answers): Answers {
  const cleaned: Answers = {};
  for (const question of questions(definition)) {
    const value = answers[question.key];
    if (!isEmpty(value) && isVisible(question, answers)) cleaned[question.key] = value;
  }
  return cleaned;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function issue(question: string, code: string, limit?: number): Issue {
  const template = MESSAGES[code];
  const message = { ...template };
  if (limit !== undefined) {
    for (const lang of Object.keys(message) as (keyof Text)[]) {
      message[lang] = message[lang]!.replace('{limit}', String(limit));
    }
  }
  return { question, rule: null, code, message };
}

export function tableCell(table: unknown, row: string, column: string): unknown {
  const rows = table as TableValue | undefined;
  return rows && typeof rows[row] === 'object' && rows[row] !== null
    ? rows[row][column]
    : undefined;
}

function tableCells(question: Question, value: unknown): unknown[] {
  return question.rows!.flatMap((row) =>
    question.columns!.map((column) => tableCell(value, row.key, column.key)),
  );
}

/** Type and range check for one answered question. */
export function checkValue(question: Question, value: unknown): Issue | null {
  const { key, type } = question;
  switch (type) {
    case 'integer':
    case 'number':
    case 'percent': {
      if (!isNumber(value)) return issue(key, 'number');
      if (type === 'integer' && !Number.isInteger(value)) return issue(key, 'integer');
      const low = type === 'percent' ? 0 : question.min;
      const high = type === 'percent' ? 100 : question.max;
      if (low !== undefined && value < low) return issue(key, 'min', low);
      if (high !== undefined && value > high) return issue(key, 'max', high);
      return null;
    }
    case 'select':
      return question.options!.some((option) => option.value === value)
        ? null
        : issue(key, 'option');
    case 'boolean':
      return typeof value === 'boolean' ? null : issue(key, 'boolean');
    case 'text':
      return typeof value === 'string' ? null : issue(key, 'text');
    case 'table': {
      const bad = tableCells(question, value).some(
        (cell) => !isEmpty(cell) && !(isNumber(cell) && cell >= 0 && Number.isInteger(cell)),
      );
      return bad ? issue(key, 'table') : null;
    }
  }
}

function numberOf(answers: Answers, key: string): number | null {
  const value = answers[key];
  return isNumber(value) ? value : null;
}

/** True or false once every input of the rule is answered; null while the form is incomplete. */
export function ruleHolds(
  rule: Rule,
  answers: Answers,
  definition: SurveyDefinition,
): boolean | null {
  const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  switch (rule.type) {
    case 'sum': {
      const parts = rule.parts.map((key) => numberOf(answers, key));
      const total = numberOf(answers, rule.equals);
      if (total === null || parts.some((part) => part === null)) return null;
      return close(
        parts.reduce((sum: number, part) => sum + part!, 0),
        total,
      );
    }
    case 'column_sum': {
      const table = questions(definition).find((q) => q.key === rule.table)!;
      const cells = table.rows!.map((row) => tableCell(answers[rule.table], row.key, rule.column));
      const total = numberOf(answers, rule.equals);
      if (total === null || !cells.every(isNumber)) return null;
      return close(
        (cells as number[]).reduce((sum, cell) => sum + cell, 0),
        total,
      );
    }
    case 'lte': {
      const left = numberOf(answers, rule.left);
      const right = numberOf(answers, rule.right);
      return left === null || right === null ? null : left <= right;
    }
  }
}

/** All problems with the answers. `final` (submit) also reports missing required answers. */
export function validate(definition: SurveyDefinition, answers: Answers, final: boolean): Issue[] {
  const issues: Issue[] = [];
  for (const question of questions(definition)) {
    if (!isVisible(question, answers)) continue;
    const value = answers[question.key];
    if (isEmpty(value)) {
      if (final && question.required) issues.push(issue(question.key, 'required'));
      continue;
    }
    let problem = checkValue(question, value);
    if (!problem && final && question.type === 'table' && question.required) {
      if (tableCells(question, value).some((cell) => isEmpty(cell)))
        problem = issue(question.key, 'table');
    }
    if (problem) issues.push(problem);
  }
  for (const rule of definition.rules ?? []) {
    if (ruleHolds(rule, answers, definition) === false) {
      issues.push({ question: null, rule: rule.id, code: 'rule', message: rule.message });
    }
  }
  return issues;
}

/** The question a rule message is shown under: where the user typed the last related value. */
export function ruleAnchor(rule: Rule): string {
  switch (rule.type) {
    case 'sum':
      return rule.parts[rule.parts.length - 1];
    case 'column_sum':
      return rule.table;
    case 'lte':
      return rule.left;
  }
}
