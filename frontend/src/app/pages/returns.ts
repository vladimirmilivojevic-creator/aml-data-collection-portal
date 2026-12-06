import { Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';

import { ApiService } from '../core/api.service';
import { AuthService } from '../core/auth';
import { daysUntil, formatDate } from '../core/format';
import { StatusBadge } from '../shared/ui';

/** Form filler home: the open return and the history of earlier periods. */
@Component({
  selector: 'app-returns',
  imports: [RouterLink, StatusBadge],
  template: `
    <div class="page">
      <div class="page-header">
        <div>
          <h1>AML/CFT risk returns</h1>
          <p class="muted">{{ institution() }} · semi-annual return to the supervisory authority</p>
        </div>
      </div>

      @if (returns(); as rows) {
        @if (openReturn(); as open) {
          <section class="card open">
            <div>
              <p class="muted small">Open reporting period</p>
              <h2>{{ open.period.label }} · reference date {{ date(open.period.ends_on) }}</h2>
              <p>
                Deadline <strong>{{ date(open.period.deadline) }}</strong> ({{
                  daysLeft(open.period.deadline)
                }}
                days left) ·
                <app-status [status]="open.submission?.status ?? 'not_started'" />
              </p>
            </div>
            <a
              class="button primary"
              [routerLink]="['/returns', open.period.id]"
              data-testid="open-return"
            >
              {{ open.submission ? 'Continue the return' : 'Start the return' }} →
            </a>
          </section>
        }

        <section class="card">
          <h2>All periods</h2>
          <table class="data">
            <thead>
              <tr>
                <th>Period</th>
                <th>Reference period</th>
                <th>Deadline</th>
                <th>Status</th>
                <th>Submitted</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              @for (row of rows; track row.period.id) {
                <tr>
                  <td>
                    <strong>{{ row.period.label }}</strong>
                  </td>
                  <td>{{ date(row.period.starts_on) }} – {{ date(row.period.ends_on) }}</td>
                  <td>{{ date(row.period.deadline) }}</td>
                  <td><app-status [status]="row.submission?.status ?? 'not_started'" /></td>
                  <td>{{ date(row.submission?.submitted_at ?? null) }}</td>
                  <td>
                    @if (row.submission || row.period.is_open) {
                      <a [routerLink]="['/returns', row.period.id]">{{
                        row.period.is_open ? 'Open' : 'View'
                      }}</a>
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </section>
      } @else {
        <p class="muted">Loading…</p>
      }
    </div>
  `,
  styles: `
    .open {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      border-left: 4px solid var(--accent);
    }
  `,
})
export class ReturnsPage {
  private readonly auth = inject(AuthService);
  protected readonly returns = toSignal(inject(ApiService).myReturns());
  protected readonly openReturn = computed(() => this.returns()?.find((r) => r.period.is_open));
  protected readonly institution = computed(() => this.auth.user()?.institution?.name ?? '');
  protected readonly date = formatDate;
  protected readonly daysLeft = (deadline: string) => Math.max(0, daysUntil(deadline));
}
