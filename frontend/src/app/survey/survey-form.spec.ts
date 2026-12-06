import { ComponentFixture, TestBed } from '@angular/core/testing';

import contract from '../../../../shared/validation-cases.json';
import { Answers, SurveyDefinition } from '../core/models';
import { SurveyForm } from './survey-form';

const definition = contract.definition as unknown as SurveyDefinition;

describe('SurveyForm', () => {
  let fixture: ComponentFixture<SurveyForm>;
  let emitted: Answers[];

  async function render(
    answers: Answers,
    previous: { label: string; answers: Answers } | null = null,
  ) {
    fixture = TestBed.createComponent(SurveyForm);
    fixture.componentRef.setInput('definition', definition);
    fixture.componentRef.setInput('initialAnswers', answers);
    fixture.componentRef.setInput('previous', previous);
    emitted = [];
    fixture.componentInstance.changed.subscribe((value) => emitted.push(value));
    await fixture.whenStable();
  }

  const element = () => fixture.nativeElement as HTMLElement;
  const question = (key: string) => element().querySelector(`[data-question="${key}"]`);

  function type(key: string, value: string) {
    const input = element().querySelector<HTMLInputElement>(`#q-${key}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('renders a field for every visible question', async () => {
    await render({});
    expect(question('total')).not.toBeNull();
    expect(question('by_type')).not.toBeNull();
    expect(question('crypto_volume')).toBeNull(); // only when has_crypto is yes
  });

  it('shows the conditional question when its condition is answered', async () => {
    await render({ has_crypto: true });
    expect(question('crypto_volume')).not.toBeNull();
  });

  it('shows a rule message under the question and emits cleaned answers', async () => {
    await render({ ...contract.valid_answers });
    expect(element().querySelector('[data-testid="checks"]')).toBeNull();

    type('high', '15');
    await fixture.whenStable();

    expect(question('high')?.textContent).toContain('Split');
    expect(element().querySelector('[data-testid="checks"]')?.textContent).toContain('High');
    expect(emitted.at(-1)?.['high']).toBe(15);
  });

  it('fills a table from cells pasted from Excel', async () => {
    await render({});
    const first = element().querySelector<HTMLInputElement>('[data-cell="persons.customers"]')!;
    // jsdom has no DataTransfer: give the event only the clipboard text, as Excel puts it there.
    const paste = new Event('paste', { cancelable: true });
    Object.defineProperty(paste, 'clipboardData', {
      value: { getData: () => '12,345\r\n678\r\n' },
    });
    first.dispatchEvent(paste);
    await fixture.whenStable();

    expect(paste.defaultPrevented).toBe(true);
    expect(emitted.at(-1)?.['by_type']).toEqual({
      persons: { customers: 12345 },
      companies: { customers: 678 },
    });
    expect(element().querySelector('[data-total="customers"]')?.textContent).toContain('13,023');
  });

  it('flags a large change against the previous period', async () => {
    await render({ total: 300 }, { label: '2025-H2', answers: { total: 100 } });
    const hint = question('total')?.querySelector('[data-testid="previous-hint"]');
    expect(hint?.textContent).toContain('Last period (2025-H2): 100');
    expect(hint?.textContent).toContain('+200%');
  });
});
