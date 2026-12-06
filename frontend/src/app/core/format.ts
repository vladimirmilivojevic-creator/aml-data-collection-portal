import { Injectable, signal } from '@angular/core';

import { Lang, RowStatus, Text } from './models';

/** Questionnaire language. The survey schema carries English and German texts. */
@Injectable({ providedIn: 'root' })
export class LanguageService {
  readonly lang = signal<Lang>((localStorage.getItem('aml.lang') as Lang) ?? 'en');

  set(lang: Lang): void {
    localStorage.setItem('aml.lang', lang);
    this.lang.set(lang);
  }

  t(text: Text | undefined): string {
    return text ? (text[this.lang()] ?? text.en) : '';
  }
}

export const STATUS_LABELS: Record<RowStatus, string> = {
  not_started: 'Not started',
  draft: 'Draft',
  submitted: 'Awaiting review',
  returned: 'Returned',
  accepted: 'Accepted',
};

export function formatNumber(value: unknown, digits = 2): string {
  if (typeof value !== 'number') return value === null || value === undefined ? '–' : String(value);
  return value.toLocaleString('en-GB', { maximumFractionDigits: digits });
}

export function formatChange(change: number | null): string {
  if (change === null) return '–';
  return change > 0 ? `+${change.toFixed(2)}` : change.toFixed(2);
}

/** Percentage change from the previous value, or null if it cannot be computed. */
export function percentChange(current: unknown, previous: unknown): number | null {
  if (typeof current !== 'number' || typeof previous !== 'number' || previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 100);
}

export function bandClass(band: string | null): string {
  return band ? 'band-' + band.toLowerCase().replace(/[^a-z]+/g, '-') : 'band-none';
}

export function bandForScore(score: number | null): string | null {
  if (score === null) return null;
  if (score <= 1.75) return 'Low';
  if (score <= 2.5) return 'Medium-low';
  if (score <= 3.25) return 'Medium-high';
  return 'High';
}

export function formatDate(value: string | null): string {
  if (!value) return '–';
  return new Date(value).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

export function daysUntil(isoDate: string, today = new Date()): number {
  const end = new Date(isoDate + 'T23:59:59');
  return Math.ceil((end.getTime() - today.getTime()) / 86_400_000);
}

/** Lets the browser save a file that was downloaded through HttpClient. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
