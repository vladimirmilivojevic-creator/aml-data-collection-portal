import { expect, test } from '@playwright/test';

import { field, loginAs, openCurrentReturn, resetDemo } from './demo';

test.beforeEach(async ({ request }) => resetDemo(request));

test('a bank fixes the flagged answers and submits its return', async ({ page }) => {
  await loginAs(page, 'mlro@dcb.demo');
  await openCurrentReturn(page);

  // The seeded draft has a split that does not add up.
  const checks = page.getByTestId('checks');
  await expect(checks).toContainText('must add up to the total number of customers');

  const total = Number(await field(page, 'customers_total').inputValue());
  const low = Number(await field(page, 'customers_low_risk').inputValue());
  const high = Number(await field(page, 'customers_high_risk').inputValue());
  await field(page, 'customers_medium_risk').fill(String(total - low - high));
  await expect(checks).toBeHidden();

  // Submitting reveals the missing required answer.
  await page.getByTestId('submit').click();
  await expect(page.getByTestId('message')).toContainText('Please fix 1 problem');
  await expect(checks).toContainText('This answer is required.');

  await field(page, 'training_completion_pct').fill('91.5');
  await page.getByTestId('submit').click();

  await expect(page.getByTestId('message')).toContainText('Submitted.');
  await expect(page.getByTestId('status')).toContainText('Awaiting review');
  await expect(field(page, 'customers_total')).toBeDisabled();
});

test('a draft is saved and a table can be pasted from Excel', async ({ page }) => {
  await loginAs(page, 'mlro@dcb.demo');
  await openCurrentReturn(page);

  const firstCell = page.locator('[data-cell="natural_persons.customers"]');
  await firstCell.focus();
  // What Excel puts on the clipboard: tab-separated cells, one line per row.
  await firstCell.evaluate((input) => {
    const data = new DataTransfer();
    data.setData('text/plain', '70,000\t5,000\r\n4,000\t300\r\n513\t12\r\n');
    input.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, cancelable: true }));
  });

  await expect(page.locator('[data-cell="legal_entities.high_risk"]')).toHaveValue('300');
  await expect(page.locator('[data-total="customers"]')).toHaveText('74,513');

  await page.getByTestId('save').click();
  await expect(page.getByTestId('message')).toHaveText('Draft saved.');

  await page.reload();
  await expect(page.locator('[data-cell="trusts.customers"]')).toHaveValue('513');
});

test('two people editing the same draft do not overwrite each other', async ({ browser }) => {
  const first = await (await browser.newContext()).newPage();
  const second = await (await browser.newContext()).newPage();
  for (const page of [first, second]) {
    await loginAs(page, 'mlro@dcb.demo');
    await openCurrentReturn(page);
  }

  await field(first, 'str_filed').fill('200');
  await first.getByTestId('save').click();
  await expect(first.getByTestId('message')).toHaveText('Draft saved.');

  await field(second, 'str_filed').fill('201');
  await second.getByTestId('save').click();
  await expect(second.getByTestId('message')).toContainText('Someone else saved this submission');
});

test('each role lands on its own start page and cannot open the other one', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login$/);

  await loginAs(page, 'mlro@alp.demo');
  await expect(page).toHaveURL(/\/returns$/);
  await page.goto('/supervisor');
  await expect(page).toHaveURL(/\/returns$/);
  await page.goto('/');
  await expect(page).toHaveURL(/\/returns$/);
});
