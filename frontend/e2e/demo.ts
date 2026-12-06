import { APIRequestContext, Page, expect } from '@playwright/test';

export const API = 'http://127.0.0.1:8000/api';
export const PASSWORD = 'demo1234';

/** Every test starts from the seeded demo data. */
export async function resetDemo(request: APIRequestContext): Promise<void> {
  const login = await request.post(`${API}/auth/login`, {
    form: { username: 'supervisor@authority.demo', password: PASSWORD },
  });
  const { access_token } = await login.json();
  const reset = await request.post(`${API}/demo/reset`, {
    headers: { Authorization: `Bearer ${access_token}` },
  });
  expect(reset.status()).toBe(204);
}

/** Uses the one-click demo buttons on the login page. */
export async function loginAs(page: Page, email: string): Promise<void> {
  await page.goto('/login');
  await expect(page.getByTestId('api-state')).toContainText('online');
  await page.getByTestId(`login-${email}`).click();
}

export async function openCurrentReturn(page: Page): Promise<void> {
  await page.getByTestId('open-return').click();
  await expect(page.getByRole('heading', { name: /AML\/CFT risk return 2026-H1/ })).toBeVisible();
}

export function field(page: Page, key: string) {
  return page.locator(`#q-${key}`);
}
