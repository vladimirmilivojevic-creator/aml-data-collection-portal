import { bandClass, bandForScore, daysUntil, formatChange, percentChange } from './format';

describe('formatting helpers', () => {
  it('maps a residual score to the same bands as the API', () => {
    expect(bandForScore(1.75)).toBe('Low');
    expect(bandForScore(1.76)).toBe('Medium-low');
    expect(bandForScore(2.5)).toBe('Medium-low');
    expect(bandForScore(3.25)).toBe('Medium-high');
    expect(bandForScore(3.26)).toBe('High');
    expect(bandForScore(null)).toBeNull();
    expect(bandClass('Medium-high')).toBe('band-medium-high');
  });

  it('computes the change against last period only when it makes sense', () => {
    expect(percentChange(150, 100)).toBe(50);
    expect(percentChange(40, 100)).toBe(-60);
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange('x', 1)).toBeNull();
    expect(formatChange(0.214)).toBe('+0.21');
    expect(formatChange(-0.3)).toBe('-0.30');
    expect(formatChange(null)).toBe('–');
  });

  it('counts the deadline day as a full day', () => {
    expect(daysUntil('2026-12-31', new Date('2026-12-31T08:00:00'))).toBe(1);
    expect(daysUntil('2026-12-31', new Date('2026-12-30T08:00:00'))).toBe(2);
  });
});
