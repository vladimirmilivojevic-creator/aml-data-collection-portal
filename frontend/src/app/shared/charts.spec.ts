import { InstitutionRow } from '../core/models';
import { bandColour, comparisonChart, riskMatrixChart } from './charts';

function row(code: string, residual: number | null, previous: number | null): InstitutionRow {
  return {
    institution: { id: code.length, code, name: `${code} Bank`, sector: 'bank' },
    submission_id: residual === null ? null : 1,
    status: residual === null ? 'not_started' : 'submitted',
    inherent_risk: residual,
    controls_score: residual,
    residual_risk: residual,
    risk_band: null,
    previous_residual: previous,
    change: null,
  };
}

describe('chart configurations', () => {
  const rows = [row('AAA', 3.4, 3.0), row('BB', 1.5, null), row('C', null, 2.0)];

  it('compares this period with the previous one, coloured by band', () => {
    const config = comparisonChart(rows, '2026-H1', '2025-H2');
    expect(config.data.labels).toEqual(['AAA', 'BB', 'C']);
    expect(config.data.datasets.map((d) => d.label)).toEqual(['2025-H2', '2026-H1']);
    expect(config.data.datasets[1].data).toEqual([3.4, 1.5, null]);
    expect(config.data.datasets[1].backgroundColor).toEqual([
      bandColour(3.4),
      bandColour(1.5),
      bandColour(null),
    ]);
  });

  it('has no previous series in the first period', () => {
    expect(comparisonChart(rows, '2024-H2', null).data.datasets).toHaveLength(1);
  });

  it('plots only scored returns in the risk matrix', () => {
    const points = riskMatrixChart(rows).data.datasets[0].data as unknown as { code: string }[];
    expect(points.map((p) => p.code)).toEqual(['AAA', 'BB']);
  });
});
