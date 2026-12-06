import { HttpErrorResponse } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { finalize, map, switchMap } from 'rxjs';

import { ApiService } from '../core/api.service';
import {
  LanguageService,
  formatChange,
  formatDate,
  formatNumber,
  percentChange,
} from '../core/format';
import {
  Answers,
  HistoryEvent,
  InstitutionTrend,
  Question,
  Submission,
  SurveyDefinition,
} from '../core/models';
import { questions, tableCell } from '../survey/survey-engine';
import { trendChart } from '../shared/charts';
import { ChartComponent } from '../shared/chart';
import { RiskBadge, StatusBadge } from '../shared/ui';

/** A change of this size against last period is flagged for the reviewer. */
const FLAG_PERCENT = 50;

interface AnswerRow {
  label: string;
  current: string;
  previous: string;
  change: number | null;
  flagged: boolean;
}

/** Supervisor: one institution's return with scores, comparison and the accept / return decision. */
@Component({
  selector: 'app-review',
  imports: [RouterLink, FormsModule, ChartComponent, RiskBadge, StatusBadge],
  templateUrl: './review.html',
  styles: `
    .scores {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 0.75rem;
    }
    .score-pill {
      display: inline-block;
      min-width: 1.8rem;
      text-align: center;
      border-radius: 6px;
      font-weight: 700;
    }
    tr.flagged td {
      background: #fff8ec;
    }
    textarea {
      width: 100%;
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
export class ReviewPage implements OnInit {
  readonly id = input.required<string>();

  private readonly api = inject(ApiService);
  protected readonly language = inject(LanguageService);

  protected readonly submission = signal<Submission | null>(null);
  protected readonly definition = signal<SurveyDefinition | null>(null);
  protected readonly history = signal<HistoryEvent[]>([]);
  protected readonly trend = signal<InstitutionTrend | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected comment = '';

  protected readonly trendChart = computed(() => {
    const trend = this.trend();
    return trend && trend.points.length ? trendChart(trend.points) : null;
  });

  /** Indicator scores of this period next to the previous period's. */
  protected readonly indicators = computed(() => {
    const submission = this.submission();
    const definition = this.definition();
    if (!submission?.indicator_scores || !definition?.indicators) return [];
    const before = new Map(
      (submission.previous?.indicator_scores ?? []).map((score) => [score.key, score]),
    );
    return submission.indicator_scores.map((score) => {
      const indicator = definition.indicators!.find((i) => i.key === score.key)!;
      const previous = before.get(score.key);
      // A choice indicator scores a select answer: show the option label, not its code.
      const question = questions(definition).find((q) => q.key === indicator.measure?.question);
      const value = (raw: unknown) =>
        indicator.measure?.type === 'choice' && question
          ? this.answerText(question, raw)
          : this.show(raw);
      return {
        label: this.language.t(indicator.label),
        group: score.group === 'inherent' ? 'Inherent risk' : 'Controls',
        value: value(score.value),
        score: score.score,
        thresholds: indicator.thresholds?.join(' / ') ?? 'by answer',
        previousValue: previous ? value(previous.value) : '–',
        previousScore: previous?.score ?? null,
        weight: score.weight,
      };
    });
  });

  /** Every answer next to last period's, large changes flagged. */
  protected readonly answers = computed<AnswerRow[]>(() => {
    const submission = this.submission();
    const definition = this.definition();
    if (!submission || !definition) return [];
    const before = submission.previous?.answers ?? {};
    return questions(definition).flatMap((question) =>
      this.rowsFor(question, submission.answers, before),
    );
  });

  protected readonly flaggedCount = computed(
    () => this.answers().filter((row) => row.flagged).length,
  );
  protected readonly number = formatNumber;
  protected readonly change = formatChange;
  protected readonly date = formatDate;

  ngOnInit(): void {
    const id = Number(this.id());
    this.api
      .submission(id)
      .pipe(
        switchMap((submission) =>
          this.api.periods().pipe(
            map((periods) => periods.find((p) => p.id === submission.period_id)!),
            switchMap((period) => this.api.survey(period.survey_id)),
            map((survey) => ({ submission, survey })),
          ),
        ),
      )
      .subscribe(({ submission, survey }) => {
        this.definition.set(survey.definition);
        this.submission.set(submission);
        this.api.institutionTrend(submission.institution.id).subscribe((t) => this.trend.set(t));
        this.loadHistory(id);
      });
  }

  private loadHistory(id: number): void {
    this.api.history(id).subscribe((events) => this.history.set(events));
  }

  protected decide(decision: 'accept' | 'return'): void {
    const submission = this.submission()!;
    if (decision === 'return' && !this.comment.trim()) {
      this.error.set('Write what the institution has to correct before you return the return.');
      return;
    }
    this.error.set(null);
    this.busy.set(true);
    this.api
      .review(submission.id, decision, this.comment)
      .pipe(finalize(() => this.busy.set(false)))
      .subscribe({
        next: (updated) => {
          this.submission.set(updated);
          this.comment = '';
          this.loadHistory(updated.id);
          this.api.institutionTrend(updated.institution.id).subscribe((t) => this.trend.set(t));
        },
        error: (error: HttpErrorResponse) =>
          this.error.set(error.error?.detail ?? 'The decision could not be saved.'),
      });
  }

  private rowsFor(question: Question, current: Answers, before: Answers): AnswerRow[] {
    const label = this.language.t(question.label);
    if (question.type === 'table') {
      return question.rows!.flatMap((row) =>
        question.columns!.map((column) =>
          this.row(
            `${label} – ${this.language.t(row.label)} – ${this.language.t(column.label)}`,
            tableCell(current[question.key], row.key, column.key),
            tableCell(before[question.key], row.key, column.key),
            question,
          ),
        ),
      );
    }
    if (current[question.key] === undefined && before[question.key] === undefined) return [];
    return [this.row(label, current[question.key], before[question.key], question)];
  }

  private row(label: string, current: unknown, previous: unknown, question: Question): AnswerRow {
    const change = percentChange(current, previous);
    return {
      label,
      current: this.answerText(question, current),
      previous: this.answerText(question, previous),
      change,
      flagged: change !== null && Math.abs(change) >= FLAG_PERCENT,
    };
  }

  private answerText(question: Question, value: unknown): string {
    if (value === undefined || value === null || value === '') return '–';
    if (question.type === 'boolean') return value ? 'Yes' : 'No';
    if (question.type === 'select') {
      const option = question.options?.find((o) => o.value === value);
      return option ? this.language.t(option.label) : String(value);
    }
    return this.show(value);
  }

  private show(value: unknown): string {
    return typeof value === 'number' ? formatNumber(value) : String(value);
  }
}
