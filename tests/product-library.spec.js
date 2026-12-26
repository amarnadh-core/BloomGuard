const { test, expect } = require('@playwright/test');

test('admin registers a category and saves an image with a new product', async ({ page }) => {
  let registry = { PHEROMONE_TRAP: 'Pheromone traps' };
  const products = [];
  await page.route('**/api/v1/admin/**', async route => {
    const req = route.request();
    const type = new URL(req.url()).pathname.split('/').pop();
    const send = data => route.fulfill({ json: { data } });
    if (type === 'STICKY_TRAPS' && req.method() === 'PUT') {
      expect(req.postDataJSON().previous).toBe('Sticky traps');
      registry.STICKY_TRAPS = req.postDataJSON().name;
      return send({ code: type, name: registry.STICKY_TRAPS });
    }
    if (type === 'usage') return send({ count: products.length });
    if (type === 'close') {
      const { target, previous, count, action } = req.postDataJSON();
      expect({ previous, count, action }).toEqual({ previous: 'Sticky cards', count: 1, action: 'merge' });
      products[0].category = target;
      delete registry.STICKY_TRAPS;
      return send({ action, target, moved: count, name: previous });
    }
    if (type === 'categories') {
      if (req.method() === 'POST') {
        registry.STICKY_TRAPS = req.postDataJSON().name;
        return send({ code: 'STICKY_TRAPS', name: registry.STICKY_TRAPS });
      }
      return send(registry);
    }
    if (type === 'products') {
      if (req.method() === 'POST') {
        const payload = req.postDataJSON();
        products.push({ ...payload, _id: 'demo', photo: { id: 'photo', alt: payload.photoAlt } });
        expect(payload.photo.type).toBe('image/png');
        expect(payload.photo.base64.length).toBeGreaterThan(10);
      }
      return send(products);
    }
    return send([]);
  });
  await page.goto('/admin');
  await page.getByLabel('New product category').fill('Sticky traps');
  await page.getByRole('button', { name: 'Register category' }).click();
  await expect(page.getByRole('status')).toContainText('Sticky traps registered');
  await page.getByRole('button', { name: 'Create product' }).click();
  await page.getByLabel('Product name').fill('Demo yellow card');
  await page.locator('select[name=category]').selectOption({ label: 'Sticky traps' });
  await page.locator('input[type=file]').setInputFiles({ name: 'card.png', mimeType: 'image/png',
    buffer: await page.locator('h1').screenshot() });
  await expect(page.getByAltText('Product photo preview')).toBeVisible();
  await page.locator('[name=photoAlt]').fill('Sample yellow card');
  await page.getByRole('button', { name: 'Save product' }).click();
  await expect(page.getByRole('article').filter({ hasText: 'Demo yellow card' })).toContainText('Sticky traps');
  expect(products[0].category).toEqual('STICKY_TRAPS');
  await page.getByText('Rename a custom category').click();
  await page.getByRole('combobox', { name: 'Custom category' }).selectOption('STICKY_TRAPS');
  await page.getByLabel('New display name').fill('Sticky cards');
  await page.getByRole('button', { name: 'Save name', exact: true }).click();
  await expect(page.getByRole('article').filter({ hasText: 'Demo yellow card' })).toContainText('Sticky cards');
  await page.getByText('Merge or retire a category').click();
  await page.getByRole('combobox', { name: 'Source category' }).selectOption('STICKY_TRAPS');
  await expect(page.getByText('1 linked product', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retire category' })).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Destination' }).selectOption(Object.keys(registry)[0]);
  const merge = page.getByRole('button', { name: 'Merge categories' });
  await expect(merge).toBeDisabled();
  await page.getByRole('checkbox', { name: /I understand/ }).check();
  await merge.click();
  await expect(page.getByRole('status')).toContainText('Moved 1 product');
  await expect(page.getByText('Merge or retire a category')).toHaveCount(0);
});
