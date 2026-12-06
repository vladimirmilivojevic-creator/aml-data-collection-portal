import { expect, test } from '@playwright/test';

import { PASSWORD, loginAs, openCurrentReturn, resetDemo } from './demo';

test.beforeEach(async ({ request }) => resetDemo(request));

test('the supervisor sees the period at a glance and exports it', async ({ page }) => {
  await loginAs(page, 'supervisor@authority.demo');

  await expect(page.getByTestId('kpi-received')).toHaveText('5 / 8');
  // Riskiest institution first.
  await expect(page.getByTestId('institutions').locator('tbody tr').first()).toContainText(
    'Vienna Digital Bank',
  );
  await expect(page.locator('canvas')).toHaveCount(2);

  const csv = page.waitForEvent('download');
  await page.getByTestId('export-scores').click();
  expect((await csv).suggestedFilename()).toBe('risk-scores-2026-H1.csv');

  const pdf = page.waitForEvent('download');
  await page.getByTestId('export-pdf').click();
  expect((await pdf).suggestedFilename()).toBe('aml-risk-report-2026-H1.pdf');

  // Earlier periods stay available.
  await page.getByTestId('period').selectOption({ label: '2025-H2' });
  await expect(page.getByTestId('kpi-received')).toHaveText('8 / 8');
});

test('a returned return comes back to the bank with the comment', async ({ page }) => {
  await loginAs(page, 'supervisor@authority.demo');
  await page.getByTestId('row-TPB').click();

  await expect(page.getByRole('heading', { name: 'Tyrol Private Bank' })).toBeVisible();
  await page.getByTestId('return').click();
  await expect(page.getByTestId('decision')).toContainText('Write what the institution');

  await page.getByTestId('comment').fill('Please explain the cash volume.');
  await page.getByTestId('return').click();
  await expect(page.getByTestId('status')).toContainText('Returned');
  await expect(page.getByTestId('history')).toContainText('Please explain the cash volume.');

  // The bank logs in with email and password and sees what to correct.
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByText('Log in with email and password').click();
  await page.getByLabel('Email').fill('mlro@tpb.demo');
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Log in', exact: true }).click();

  await openCurrentReturn(page);
  await expect(page.getByTestId('review-comment')).toContainText('Please explain the cash volume.');
  await expect(page.getByTestId('submit')).toBeEnabled();
});

test('the supervisor accepts a return', async ({ page }) => {
  await loginAs(page, 'supervisor@authority.demo');
  await page.getByTestId('row-VDB').click();
  await page.getByTestId('accept').click();
  await expect(page.getByTestId('status')).toContainText('Accepted');
  await expect(page.getByTestId('decision')).toBeHidden();
});
