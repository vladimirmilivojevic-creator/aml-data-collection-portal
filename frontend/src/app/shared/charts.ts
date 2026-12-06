// Chart.js configurations for the supervisor pages. Kept as plain functions so they are easy to test.

import { ChartConfiguration, Plugin } from 'chart.js';

import { InstitutionRow, TrendPoint } from '../core/models';
import { bandForScore } from '../core/format';

const BAND_COLOURS: Record<string, string> = {
  Low: '#3c9a52',
  'Medium-low': '#e0b02a',
  'Medium-high': '#e07b24',
  High: '#c8372d',
};
const GREY = '#c4cdda';

export function bandColour(score: number | null): string {
  const band = bandForScore(score);
  return band ? BAND_COLOURS[band] : GREY;
}

/** Residual risk per institution: this period next to the previous one. */
export function comparisonChart(
  rows: InstitutionRow[],
  period: string,
  previous: string | null,
): ChartConfiguration<'bar'> {
  return {
    type: 'bar',
    data: {
      labels: rows.map((row) => row.institution.code),
      datasets: [
        ...(previous
          ? [
              {
                label: previous,
                data: rows.map((row) => row.previous_residual),
                backgroundColor: GREY,
              },
            ]
          : []),
        {
          label: period,
          data: rows.map((row) => row.residual_risk),
          backgroundColor: rows.map((row) => bandColour(row.residual_risk)),
        },
      ],
    },
    options: {
      scales: {
        y: { min: 1, max: 4, title: { display: true, text: 'Residual risk (1 low – 4 high)' } },
      },
      plugins: {
        tooltip: { callbacks: { title: (items) => rows[items[0].dataIndex].institution.name } },
      },
    },
  };
}

/** Draws the institution code next to every point, and the 2.5 lines that split the quadrants. */
const quadrantLabels: Plugin<'scatter'> = {
  id: 'quadrantLabels',
  afterDatasetsDraw(chart) {
    const { ctx, chartArea, scales } = chart;
    ctx.save();
    ctx.strokeStyle = '#9aa6b8';
    ctx.setLineDash([4, 4]);
    const x = scales['x'].getPixelForValue(2.5);
    const y = scales['y'].getPixelForValue(2.5);
    ctx.beginPath();
    ctx.moveTo(x, chartArea.top);
    ctx.lineTo(x, chartArea.bottom);
    ctx.moveTo(chartArea.left, y);
    ctx.lineTo(chartArea.right, y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#1a2433';
    ctx.font = '600 11px system-ui, sans-serif';
    chart.getDatasetMeta(0).data.forEach((point, index) => {
      const raw = chart.data.datasets[0].data[index] as unknown as { code: string };
      ctx.fillText(raw.code, point.x + 7, point.y - 6);
    });
    ctx.restore();
  },
};

/** Inherent risk against control weakness: top right = high exposure with weak controls. */
export function riskMatrixChart(rows: InstitutionRow[]): ChartConfiguration<'scatter'> {
  const scored = rows.filter((row) => row.residual_risk !== null);
  return {
    type: 'scatter',
    data: {
      datasets: [
        {
          label: 'Institutions',
          data: scored.map((row) => ({
            x: row.inherent_risk!,
            y: row.controls_score!,
            code: row.institution.code,
            name: row.institution.name,
          })),
          pointRadius: 7,
          pointHoverRadius: 9,
          backgroundColor: scored.map((row) => bandColour(row.residual_risk)),
        },
      ],
    },
    options: {
      scales: {
        x: { min: 1, max: 4, title: { display: true, text: 'Inherent risk' } },
        y: { min: 1, max: 4, title: { display: true, text: 'Controls (4 = weak)' } },
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (item) => {
              const raw = item.raw as { name: string; x: number; y: number };
              return `${raw.name}: inherent ${raw.x}, controls ${raw.y}`;
            },
          },
        },
      },
    },
    plugins: [quadrantLabels],
  };
}

/** One institution over time. */
export function trendChart(points: TrendPoint[]): ChartConfiguration<'line'> {
  return {
    type: 'line',
    data: {
      labels: points.map((p) => p.period_label),
      datasets: [
        {
          label: 'Residual',
          data: points.map((p) => p.residual_risk),
          borderColor: '#0f2747',
          borderWidth: 3,
        },
        {
          label: 'Inherent',
          data: points.map((p) => p.inherent_risk),
          borderColor: '#e07b24',
          borderDash: [5, 4],
        },
        {
          label: 'Controls',
          data: points.map((p) => p.controls_score),
          borderColor: '#2f5fa8',
          borderDash: [2, 3],
        },
      ],
    },
    options: { scales: { y: { min: 1, max: 4 } } },
  };
}
