import contract from '../../../../shared/validation-cases.json';
import { Answers, Issue, SurveyDefinition } from '../core/models';
import { cleanAnswers, isVisible, ruleAnchor, validate } from './survey-engine';

interface ContractCase {
  name: string;
  final: boolean;
  answers: Answers;
  use_valid_answers?: boolean;
  expected: string[];
}

const definition = contract.definition as unknown as SurveyDefinition;
const keys = (issues: Issue[]) =>
  issues.map((i) => (i.rule ? `rule:${i.rule}` : `${i.question}:${i.code}`)).sort();

describe('survey engine', () => {
  // The API runs exactly these cases too (backend/tests/test_domain.py).
  describe('shared validation contract', () => {
    for (const testCase of contract.cases as ContractCase[]) {
      it(testCase.name, () => {
        const answers = {
          ...(testCase.use_valid_answers ? contract.valid_answers : {}),
          ...testCase.answers,
        };
        expect(keys(validate(definition, answers, testCase.final))).toEqual(testCase.expected);
      });
    }
  });

  it('shows limits in the translated messages', () => {
    const [issue] = validate(definition, { high: -1 }, false);
    expect(issue.message).toEqual({ en: 'Must be at least 0.', de: 'Muss mindestens 0 sein.' });
  });

  it('shows a conditional question only when its condition matches', () => {
    const crypto = definition.sections[0].questions.find((q) => q.key === 'crypto_volume')!;
    expect(isVisible(crypto, { has_crypto: true })).toBe(true);
    expect(isVisible(crypto, { has_crypto: false })).toBe(false);
    expect(isVisible(crypto, {})).toBe(false);
  });

  it('drops hidden, unknown and empty answers before saving', () => {
    const answers = { has_crypto: false, crypto_volume: 5, unknown: 1, total: null, low: 3 };
    expect(cleanAnswers(definition, answers)).toEqual({ has_crypto: false, low: 3 });
  });

  it('anchors rule messages next to the last related question', () => {
    expect(definition.rules.map(ruleAnchor)).toEqual(['high', 'by_type', 'high_risk_countries']);
  });
});
