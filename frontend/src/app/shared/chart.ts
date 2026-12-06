import { Component, DestroyRef, ElementRef, effect, inject, input, viewChild } from '@angular/core';
import { Chart, ChartConfiguration, registerables } from 'chart.js';

Chart.register(...registerables);

/** Renders any Chart.js configuration; redraws when the configuration changes. */
@Component({
  selector: 'app-chart',
  template: `<canvas #canvas [attr.aria-label]="label()" role="img"></canvas>`,
  host: { class: 'chart' },
})
export class ChartComponent {
  readonly config = input.required<ChartConfiguration>();
  readonly label = input('Chart');
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private chart?: Chart;

  constructor() {
    effect(() => {
      const config = this.config();
      this.chart?.destroy();
      this.chart = new Chart(this.canvas().nativeElement, {
        ...config,
        options: { responsive: true, maintainAspectRatio: false, ...config.options },
      });
    });
    inject(DestroyRef).onDestroy(() => this.chart?.destroy());
  }
}
