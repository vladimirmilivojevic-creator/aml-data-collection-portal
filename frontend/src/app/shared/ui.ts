// Small shared UI pieces: status and risk badges.

import { Component, computed, input } from '@angular/core';

import { RowStatus } from '../core/models';
import { STATUS_LABELS, bandClass, bandForScore, formatNumber } from '../core/format';

@Component({
  selector: 'app-status',
  template: `<span class="badge status-{{ status() }}">{{ label() }}</span>`,
})
export class StatusBadge {
  readonly status = input.required<RowStatus>();
  protected readonly label = computed(() => STATUS_LABELS[this.status()]);
}

@Component({
  selector: 'app-risk',
  template: `@if (score() !== null) {
      <span class="badge {{ cls() }}" [title]="band()">{{ value() }} · {{ band() }}</span>
    } @else {
      <span class="muted">–</span>
    }`,
})
export class RiskBadge {
  readonly score = input.required<number | null>();
  protected readonly band = computed(() => bandForScore(this.score()));
  protected readonly cls = computed(() => bandClass(this.band()));
  protected readonly value = computed(() => formatNumber(this.score()));
}
