import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';

import { LanguageService, formatNumber, percentChange } from '../core/format';
import { Answers, Issue, Question, SurveyDefinition, TableValue } from '../core/models';
import { cleanAnswers, isVisible, questions, ruleAnchor, validate } from './survey-engine';
import { TableQuestion } from './table-question';

/** Big changes against last period's accepted answers are flagged for the form filler. */
const LARGE_CHANGE_PERCENT = 50;

/**
 * Renders a questionnaire from its JSON definition as an Angular reactive form.
 * Validation runs on every change with the same rules the API uses on submit.
 */
@Component({
  selector: 'app-survey-form',
  imports: [ReactiveFormsModule, TableQuestion],
  templateUrl: './survey-form.html',
  styleUrl: './survey-form.css',
})
export class SurveyForm {
  readonly definition = input.required<SurveyDefinition>();
  readonly initialAnswers = input.required<Answers>();
  readonly previous = input<{ label: string; answers: Answers } | null>(null);
  readonly readonly = input(false);
  /** After a submit attempt, missing required answers are shown as errors too. */
  readonly showRequired = input(false);
  /** Issues reported by the server (it is the authority). */
  readonly serverIssues = input<Issue[]>([]);
  readonly changed = output<Answers>();

  protected readonly language = inject(LanguageService);
  protected form = new FormGroup<Record<string, AbstractControl>>({});
  private readonly current = signal<Answers>({});
  private subscription?: Subscription;

  protected readonly issues = computed(() =>
    validate(this.definition(), this.current(), this.showRequired()),
  );

  /** Issues grouped by the question they are shown under. */
  protected readonly issuesByQuestion = computed(() => {
    const rules = new Map(this.definition().rules.map((rule) => [rule.id, rule]));
    const grouped = new Map<string, Issue[]>();
    const seen = new Set<string>();
    for (const issue of [...this.issues(), ...this.serverIssues()]) {
      const key =
        issue.question ??
        (issue.rule && rules.has(issue.rule) ? ruleAnchor(rules.get(issue.rule)!) : '');
      const id = `${key}|${issue.message.en}`;
      if (seen.has(id)) continue;
      seen.add(id);
      grouped.set(key, [...(grouped.get(key) ?? []), issue]);
    }
    return grouped;
  });

  /** The same issues as a flat list in form order, for the summary at the top. */
  protected readonly checkList = computed(() => {
    const order = questions(this.definition()).map((q) => q.key);
    return [...this.issuesByQuestion()]
      .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
      .flatMap(([key, list]) => list.map((issue) => ({ key, issue })));
  });

  protected readonly issueCount = computed(() => this.checkList().length);

  constructor() {
    effect(() => {
      const definition = this.definition();
      const answers = this.initialAnswers();
      untracked(() => this.build(definition, answers));
    });
    effect(() => {
      const disabled = this.readonly();
      untracked(() =>
        disabled ? this.form.disable({ emitEvent: false }) : this.form.enable({ emitEvent: false }),
      );
    });
    inject(DestroyRef).onDestroy(() => this.subscription?.unsubscribe());
  }

  private build(definition: SurveyDefinition, answers: Answers): void {
    const controls: Record<string, AbstractControl> = {};
    for (const question of questions(definition)) {
      controls[question.key] =
        question.type === 'table'
          ? tableGroup(question, answers[question.key] as TableValue | undefined)
          : new FormControl(answers[question.key] ?? null);
    }
    this.form = new FormGroup(controls);
    if (this.readonly()) this.form.disable({ emitEvent: false });
    this.current.set(this.form.getRawValue());

    this.subscription?.unsubscribe();
    this.subscription = this.form.valueChanges.subscribe(() => {
      const raw = this.form.getRawValue();
      this.current.set(raw);
      this.changed.emit(cleanAnswers(definition, raw));
    });
  }

  protected visible(question: Question): boolean {
    return isVisible(question, this.current());
  }

  protected control(key: string): FormControl {
    return this.form.get(key) as FormControl;
  }

  protected group(key: string): FormGroup {
    return this.form.get(key) as FormGroup;
  }

  protected issuesFor(key: string): Issue[] {
    return this.issuesByQuestion().get(key) ?? [];
  }

  protected label(key: string): string {
    const question = questions(this.definition()).find((q) => q.key === key);
    return question ? this.language.t(question.label) : '';
  }

  protected scrollTo(key: string): void {
    document
      .querySelector(`[data-question="${key}"]`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /** "Last period: 12,345" under a question, with a warning for large changes. */
  protected previousHint(question: Question): { text: string; warn: boolean } | null {
    const previous = this.previous();
    if (!previous || question.type === 'table' || question.type === 'text') return null;
    const before = previous.answers[question.key];
    if (before === undefined || before === null) return null;

    const de = this.language.lang() === 'de';
    let shown: string;
    if (question.type === 'select') {
      const option = question.options?.find((o) => o.value === before);
      shown = option ? this.language.t(option.label) : String(before);
    } else if (question.type === 'boolean') {
      shown = before ? (de ? 'Ja' : 'Yes') : de ? 'Nein' : 'No';
    } else {
      shown = formatNumber(before);
    }
    const text = `${de ? 'Letzte Periode' : 'Last period'} (${previous.label}): ${shown}`;
    const change = percentChange(this.current()[question.key], before);
    if (change !== null && Math.abs(change) >= LARGE_CHANGE_PERCENT) {
      const sign = change > 0 ? '+' : '';
      const check = de
        ? 'bitte prüfen oder in den Anmerkungen erklären'
        : 'please check or explain in the comments';
      return { text: `${text} · ${sign}${change}% – ${check}`, warn: true };
    }
    return { text, warn: false };
  }
}

function tableGroup(question: Question, value: TableValue | undefined): FormGroup {
  const rows: Record<string, FormGroup> = {};
  for (const row of question.rows!) {
    const cells: Record<string, FormControl<number | null>> = {};
    for (const column of question.columns!) {
      cells[column.key] = new FormControl<number | null>(value?.[row.key]?.[column.key] ?? null);
    }
    rows[row.key] = new FormGroup(cells);
  }
  return new FormGroup(rows);
}
