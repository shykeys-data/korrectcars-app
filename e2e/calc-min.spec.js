// Pay Small Small calculator minimum (Dec 2026): typed prices under ₦7m get no estimate; car lists start at ₦7m.
const { test, expect } = require('@playwright/test');

test('home calculator: under ₦7m shows the minimum, no estimate; ₦7m and up shows the estimate', async ({ page }) => {
  await page.goto('/');
  const select = page.locator('#calc-car');
  await expect(select).toBeVisible();
  const prices = await select.locator('option').allTextContents();
  for (const t of prices.filter((x) => /₦/.test(x))) {
    const n = Number(t.split('₦').pop().replace(/[^0-9]/g, ''));
    expect(n, t).toBeGreaterThanOrEqual(7000000);
  }
  await select.selectOption('-1');
  const input = page.locator('#bnpl-price');
  await input.fill('5000000');
  await expect(page.locator('#bnpl-price-hint')).toContainText('starts from ₦7,000,000');
  await expect(page.getByRole('link', { name: 'Apply through our credit partners' })).toHaveCount(0);
  await input.fill('7000000');
  await expect(page.getByRole('link', { name: 'Apply through our credit partners' })).toBeVisible();
});

test('Pay Small Small page: a typed price under ₦7m cannot go to the next step', async ({ page }) => {
  await page.goto('/pay-small-small?price=4000000');
  await expect(page.locator('#pss-price-hint')).toContainText('starts from ₦7,000,000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('alert')).toContainText('starts from ₦7,000,000');
  await page.locator('#pss-price').fill('9000000');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.locator('#pss-price')).toHaveCount(0); // moved on to "Your details"
});
