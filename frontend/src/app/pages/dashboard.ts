import { Component, computed, inject, signal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { filter, switchMap } from 'rxjs';

import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth';
import { formatChange, formatDate, formatNumber, saveBlob } from '../core/format';
import { InstitutionRow } from '../core/models';
import { comparisonChart, riskMatrixChart } from '../shared/charts';
import { ChartComponent } from '../shared/chart';
import { RiskBadge, StatusBadge } from '../shared/ui';

type ExportFile = 'scores.csv' | 'answers.csv' | 'report.pdf';

/** Supervisor home: status of the period, risk per institution and the change since last period. */
@Component({
  selector: 'app-dashboard',
  imports: [ChartComponent, RiskBadge, StatusBadge],
  templateUrl: './dashboard.html',
  styles: `
    .toolbar select {
      min-width: 9rem;
    }
    td.code {
      color: var(--muted);
      font-size: 0.85rem;
    }
    .reset {
      margin-top: 2rem;
      text-align: right;
    }
  `,
})
export class DashboardPage {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly periods = toSignal(this.api.periods(), { initialValue: [] });
  private readonly chosenPeriod = signal<number | null>(null);
  /** The chosen period, or the open one by default. */
  protected readonly periodId = computed(
    () =>
      this.chosenPeriod() ??
      this.periods().find((p) => p.is_open)?.id ??
      this.periods()[0]?.id ??
      null,
  );

  protected readonly overview = toSignal(
    toObservable(this.periodId).pipe(
      filter((id): id is number => id !== null),
      switchMap((id) => this.api.periodOverview(id)),
    ),
  );

  protected readonly kpis = computed(() => {
    const data = this.overview();
    if (!data) return null;
    const c = data.status_counts;
    const total = data.institutions.length;
    return {
      received: c.submitted + c.accepted + c.returned,
      total,
      awaitingReview: c.submitted,
      returned: c.returned,
      outstanding: c.draft + c.not_started,
      average: data.average_residual,
      change:
        data.average_residual !== null && data.previous_average_residual !== null
          ? Math.round((data.average_residual - data.previous_average_residual) * 100) / 100
          : null,
    };
  });

  protected readonly barChart = computed(() => {
    const data = this.overview();
    return data
      ? comparisonChart(data.institutions, data.period.label, data.previous_period?.label ?? null)
      : null;
  });

  protected readonly matrixChart = computed(() => {
    const data = this.overview();
    return data ? riskMatrixChart(data.institutions) : null;
  });

  protected readonly downloading = signal<ExportFile | null>(null);
  protected readonly confirmReset = signal(false);

  protected readonly number = formatNumber;
  protected readonly change = formatChange;
  protected readonly date = formatDate;

  protected selectPeriod(value: string): void {
    this.chosenPeriod.set(Number(value));
  }

  protected open(row: InstitutionRow): void {
    if (row.submission_id)
      void this.router.navigate(['/supervisor/submissions', row.submission_id]);
  }

  protected download(file: ExportFile): void {
    const data = this.overview();
    if (!data) return;
    this.downloading.set(file);
    const name = {
      'scores.csv': `risk-scores-${data.period.label}.csv`,
      'answers.csv': `answers-${data.period.label}.csv`,
      'report.pdf': `aml-risk-report-${data.period.label}.pdf`,
    }[file];
    this.api.download(data.period.id, file).subscribe({
      next: (blob) => {
        saveBlob(blob, name);
        this.downloading.set(null);
      },
      error: () => this.downloading.set(null),
    });
  }

  protected resetDemo(): void {
    if (!this.confirmReset()) {
      this.confirmReset.set(true);
      return;
    }
    this.api.resetDemo().subscribe(() => this.auth.logout('reset'));
  }
}
