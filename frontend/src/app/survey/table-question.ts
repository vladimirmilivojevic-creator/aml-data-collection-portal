import { Component, inject, input } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';

import { LanguageService, formatNumber } from '../core/format';
import { Question } from '../core/models';

/** A table question (rows x columns of whole numbers) with a live total and paste from Excel. */
@Component({
  selector: 'app-table-question',
  imports: [ReactiveFormsModule],
  template: `
    <table class="grid-table">
      <thead>
        <tr>
          <th></th>
          @for (column of question().columns; track column.key) {
            <th class="num">{{ language.t(column.label) }}</th>
          }
        </tr>
      </thead>
      <tbody>
        @for (row of question().rows; track row.key; let r = $index) {
          <tr>
            <th scope="row">{{ language.t(row.label) }}</th>
            @for (column of question().columns; track column.key; let c = $index) {
              <td>
                <input
                  type="number"
                  min="0"
                  step="1"
                  [formControl]="cell(row.key, column.key)"
                  (paste)="paste($event, r, c)"
                  [attr.aria-label]="language.t(row.label) + ' – ' + language.t(column.label)"
                  [attr.data-cell]="row.key + '.' + column.key"
                />
              </td>
            }
          </tr>
        }
      </tbody>
      <tfoot>
        <tr>
          <th>{{ language.lang() === 'de' ? 'Summe' : 'Total' }}</th>
          @for (column of question().columns; track column.key) {
            <td class="num" [attr.data-total]="column.key">{{ total(column.key) }}</td>
          }
        </tr>
      </tfoot>
    </table>
  `,
  styles: `
    .grid-table {
      border-collapse: collapse;
      margin-top: 0.4rem;
    }
    th,
    td {
      padding: 0.3rem 0.5rem;
      border-bottom: 1px solid var(--line);
      text-align: left;
      font-weight: 500;
    }
    .num {
      text-align: right;
      font-variant-numeric: tabular-nums;
    }
    input {
      width: 9rem;
      text-align: right;
    }
    tfoot th,
    tfoot td {
      font-weight: 650;
      border-bottom: none;
    }
  `,
})
export class TableQuestion {
  readonly question = input.required<Question>();
  readonly group = input.required<FormGroup>();
  protected readonly language = inject(LanguageService);

  protected cell(row: string, column: string): FormControl<number | null> {
    return this.group().get([row, column]) as FormControl<number | null>;
  }

  protected total(column: string): string {
    const values = this.question().rows!.map((row) => this.cell(row.key, column).value);
    const numbers = values.filter((value): value is number => typeof value === 'number');
    return numbers.length ? formatNumber(numbers.reduce((sum, value) => sum + value, 0)) : '–';
  }

  /** Cells copied from Excel arrive as tab-separated lines: fill the table from the pasted cell on. */
  protected paste(event: ClipboardEvent, startRow: number, startColumn: number): void {
    const text = event.clipboardData?.getData('text/plain') ?? '';
    if (!/[\t\n]/.test(text.trim())) return; // a single value: normal paste
    event.preventDefault();

    const rows = this.question().rows!;
    const columns = this.question().columns!;
    const lines = text
      .replace(/\r/g, '')
      .split('\n')
      .filter((line) => line.trim() !== '');
    lines.forEach((line, i) =>
      line.split('\t').forEach((raw, j) => {
        const row = rows[startRow + i];
        const column = columns[startColumn + j];
        if (!row || !column) return;
        // Counts only: drop thousand separators such as "12,345", "12.345" or "12 345".
        const digits = raw.trim().replace(/[\s.,'’]/g, '');
        this.cell(row.key, column.key).setValue(digits === '' ? null : Number(digits));
      }),
    );
    this.group().markAsDirty();
  }
}
