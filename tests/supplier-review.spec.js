const { test, expect } = require('@playwright/test');

test('admin filters renewal queue and sees a missing document before saving', async ({ page }) => {
  const soon = new Date(Date.now() + 7 * 86400000).toISOString();
  const data = [
    { _id: 'first', name: 'Demo Orchard', status: 'VERIFIED', reviewNote: 'Example', __v: 0,
      authorisations: [{ _id: 'permit', title: 'Training', reference: 'REF-77', reviewNote: 'Demo',
        status: 'APPROVED', category: 'PHEROMONE_TRAP', expiresAt: soon }] },
    { _id: 'second', name: 'Demo Garden', status: 'SUSPENDED', authorisations: [] }
  ];
  await page.route('**/api/v1/admin/suppliers**', route => route.fulfill({ json: { data } }));
  await page.route('**/api/v1/admin/categories', route => route.fulfill({ json: { data: { PHEROMONE_TRAP: 'Pheromone traps' } } }));
  await page.goto('/admin/suppliers');
  await page.getByRole('button', { name: 'Expiring soon (1)' }).click();
  await expect(page.getByRole('article')).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText('File missing');
  const search = page.getByRole('searchbox');
  await search.fill('ref-77');
  await page.getByRole('button', { name: 'Review', exact: true }).click();
  await page.getByLabel(/document reference/i).fill('REF-NEW');
  await page.getByRole('button', { name: 'Save review' }).click();
  await expect(page.locator('form').getByRole('alert')).toContainText('Attach a supporting file');
});
