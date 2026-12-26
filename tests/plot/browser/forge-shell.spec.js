import { test, expect } from '@playwright/test';

test('long title, cloud and account controls fit without header clipping', async ({ page }) => {
  await page.route('**/*', route => /^(localhost|127\.0\.0\.1)$/.test(new URL(route.request().url()).hostname) ? route.continue() : route.abort());
  await page.goto('/');
  await page.locator('#new-project').click();
  await expect(page.locator('#save-state')).toHaveText('Saved');
  await expect(page.locator('.header-actions .forge-account')).toHaveCount(1);
  await expect(page.locator('.document-heading [role=status]')).toHaveCount(1);
  await expect(page.locator('.app-header .export-menu:not(.browser-download) summary svg')).toHaveCount(1);
  await page.locator('#document-title').fill('Long title '.repeat(14));
  await page.locator('#document-title').press('Tab');
  await expect(page.locator('#save-state')).toHaveText('Saved');
  await page.locator('.editor-title-row').evaluate(row => {
    const button = document.createElement('button');
    button.className = 'forge-sync-icon';
    row.append(button);
  });
  for (const width of [1280,720,480,375]) {
    await page.setViewportSize({ width, height:800 });
    const overflow = await page.locator('.app-header').evaluate(header => {
      const bounds = header.getBoundingClientRect();
      return [...header.querySelectorAll('.brand-name,#document-title,.save-state,.forge-sync-icon,.header-actions > button,.header-actions summary')]
        .filter(el => { const r = el.getBoundingClientRect(); return r.top < bounds.top || r.bottom > bounds.bottom || r.left < 0 || r.right > innerWidth || !r.width; })
        .map(el => el.id || el.className);
    });
    expect(overflow, String(width)).toEqual([]);
  }
  await page.locator('.forge-account summary').click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.forge-account summary')).toBeFocused();
  await page.locator('.header-actions #settings,.header-actions #screenplay-settings').click();
  await expect(page.locator('.forge-about')).toContainText('Version');
});
