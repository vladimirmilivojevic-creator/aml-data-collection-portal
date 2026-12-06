import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { concatMap, finalize, forkJoin, map, of, switchMap } from 'rxjs';

import { ApiService } from '../core/api.service';
import { daysUntil, formatDate } from '../core/format';
import { Answers, HistoryEvent, Issue, Period, Submission, SurveyDefinition } from '../core/models';
import { isVisible, questions, validate } from '../survey/survey-engine';
import { SurveyForm } from '../survey/survey-form';
import { StatusBadge } from '../shared/ui';

interface Message {
  kind: 'ok' | 'error' | 'warn';
  text: string;
}

/** Form filler: fill in, save and submit the return for one reporting period. */
@Component({
  selector: 'app-return-form',
  imports: [RouterLink, SurveyForm, StatusBadge],
  templateUrl: './return-form.html',
  host: { '(window:beforeunload)': 'confirmLeave($event)' },
  styles: `
    .actions {
      position: sticky;
      bottom: 0;
      background: rgb(244 246 249 / 92%);
      backdrop-filter: blur(4px);
      border-top: 1px solid var(--line);
      padding: 0.75rem 0;
      z-index: 5;
    }
    .progress {
      height: 6px;
      background: var(--line);
      border-radius: 99px;
      overflow: hidden;
      width: 12rem;
    }
    .progress span {
      display: block;
      height: 100%;
      background: var(--accent);
    }
    .timeline {
      list-style: none;
      padding: 0;
      margin: 0;
    }
    .timeline li {
      padding: 0.35rem 0;
      border-bottom: 1px solid var(--line);
    }
  `,
})
export class ReturnFormPage implements OnInit {
  /** Route parameter (component input binding). */
  readonly periodId = input.required<string>();

  private readonly api = inject(ApiService);

  protected readonly period = signal<Period | null>(null);
  protected readonly definition = signal<SurveyDefinition | null>(null);
  protected readonly submission = signal<Submission | null>(null);
  /** Answers the form starts from; replaced only on load and after submit, never while typing. */
  protected readonly initialAnswers = signal<Answers>({});
  protected readonly answers = signal<Answers>({});
  protected readonly history = signal<HistoryEvent[]>([]);
  protected readonly dirty = signal(false);
  protected readonly busy = signal(false);
  protected readonly showRequired = signal(false);
  protected readonly serverIssues = signal<Issue[]>([]);
  protected readonly message = signal<Message | null>(null);
  protected readonly loadError = signal<string | null>(null);

  protected readonly editable = computed(() => {
    const submission = this.submission();
    return (
      !!submission &&
      !!this.period()?.is_open &&
      (submission.status === 'draft' || submission.status === 'returned')
    );
  });

  protected readonly finalIssues = computed(() => {
    const definition = this.definition();
    return definition ? validate(definition, this.answers(), true) : [];
  });

  /** Share of visible required questions that have an answer. */
  protected readonly progress = computed(() => {
    const definition = this.definition();
    if (!definition) return 0;
    const required = questions(definition).filter(
      (q) => q.required && isVisible(q, this.answers()),
    );
    const missing = new Set(
      this.finalIssues()
        .filter((i) => i.code === 'required')
        .map((i) => i.question),
    );
    return required.length
      ? Math.round((100 * required.filter((q) => !missing.has(q.key)).length) / required.length)
      : 100;
  });

  protected readonly previous = computed(() => {
    const previous = this.submission()?.previous;
    return previous ? { label: previous.period_label, answers: previous.answers } : null;
  });

  protected readonly date = formatDate;
  protected readonly daysLeft = (deadline: string) => Math.max(0, daysUntil(deadline));

  ngOnInit(): void {
    const periodId = Number(this.periodId());
    forkJoin({ periods: this.api.periods(), submission: this.api.openReturn(periodId) })
      .pipe(
        switchMap(({ periods, submission }) => {
          const period = periods.find((p) => p.id === periodId)!;
          return this.api
            .survey(period.survey_id)
            .pipe(map((survey) => ({ period, submission, survey })));
        }),
      )
      .subscribe({
        next: ({ period, submission, survey }) => {
          this.period.set(period);
          this.definition.set(survey.definition);
          this.load(submission);
        },
        error: (error: HttpErrorResponse) =>
          this.loadError.set(error.error?.detail ?? 'The return could not be loaded.'),
      });
  }

  private load(submission: Submission): void {
    this.submission.set(submission);
    this.initialAnswers.set(submission.answers);
    this.answers.set(submission.answers);
    this.dirty.set(false);
    this.api.history(submission.id).subscribe((events) => this.history.set(events));
  }

  protected onChanged(answers: Answers): void {
    this.answers.set(answers);
    this.dirty.set(true);
    this.serverIssues.set([]);
  }

  protected save(): void {
    this.message.set(null);
    this.busy.set(true);
    this.saveIfDirty()
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: () => this.message.set({ kind: 'ok', text: 'Draft saved.' }),
        error: (error: HttpErrorResponse) => this.showError(error),
      });
  }

  protected submit(): void {
    this.showRequired.set(true);
    const problems = this.finalIssues().length;
    if (problems > 0) {
      this.message.set({
        kind: 'warn',
        text: `Please fix ${problems} ${problems === 1 ? 'problem' : 'problems'} before you submit.`,
      });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    this.message.set(null);
    this.busy.set(true);
    this.saveIfDirty()
      .pipe(
        concatMap((saved) => this.api.submit(saved.id)),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (submitted) => {
          this.load(submitted);
          this.showRequired.set(false);
          this.message.set({
            kind: 'ok',
            text: 'Submitted. The supervisor will review your return. If anything needs correction, it comes back here with a comment.',
          });
          window.scrollTo({ top: 0, behavior: 'smooth' });
        },
        error: (error: HttpErrorResponse) => this.showError(error),
      });
  }

  /** Saves only when something changed; returns the current submission either way. */
  private saveIfDirty() {
    const current = this.submission()!;
    if (!this.dirty()) return of(current);
    return this.api.saveAnswers(current.id, this.answers(), current.version).pipe(
      map((saved) => {
        this.submission.set(saved);
        this.dirty.set(false);
        return saved;
      }),
    );
  }

  private showError(error: HttpErrorResponse): void {
    if (error.status === 422 && Array.isArray(error.error?.issues)) {
      this.serverIssues.set(error.error.issues);
      this.message.set({
        kind: 'warn',
        text: 'The server found problems in the return. See below.',
      });
    } else {
      const detail = typeof error.error?.detail === 'string' ? error.error.detail : null;
      this.message.set({
        kind: 'error',
        text: detail ?? 'Something went wrong. Please try again.',
      });
    }
  }

  protected confirmLeave(event: BeforeUnloadEvent): void {
    if (this.dirty()) event.preventDefault();
  }
}
