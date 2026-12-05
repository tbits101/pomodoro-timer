const { test, expect } = require('@playwright/test');

test.describe('Contextual Layout & Navigation', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.addStyleTag({
            content: `
            *, *::before, *::after {
                animation-duration: 0s !important;
                animation-iteration-count: 1 !important;
                transition-duration: 0s !important;
                scroll-behavior: auto !important;
            }
        `});
    });

    test('should show sensible Focus defaults on first visit', async ({ page }) => {
        await expect(page.locator('#category-badge')).toHaveText('Focus');
        await expect(page.locator('#title-display')).toHaveText('Focus');
        await expect(page.locator('#time-display')).toHaveText('25:00');
        await expect(page.locator('#start-btn')).toBeVisible();
        await expect(page.locator('#task-list')).toBeVisible();
        await expect(page.locator('#active-timer-banner')).toBeHidden();
    });

    test('should isolate contextual modes and controls across all six categories', async ({ page }) => {
        // Focus
        await expect(page.locator('.mode-switcher[data-category="focus"]')).toBeVisible();
        await expect(page.locator('#task-list')).toBeVisible();

        // Health
        await page.click('.category-btn[data-category="health"]');
        await expect(page.locator('#category-badge')).toHaveText('Health');
        await expect(page.locator('.mode-switcher[data-category="health"]')).toBeVisible();
        await expect(page.locator('#breath-options')).toBeVisible();
        await expect(page.locator('#task-list')).toBeHidden();

        // Sport
        await page.click('.category-btn[data-category="sport"]');
        await expect(page.locator('#category-badge')).toHaveText('Sport');
        await expect(page.locator('.mode-switcher[data-category="sport"]')).toBeVisible();
        await expect(page.locator('#interval-options')).toBeVisible();
        await expect(page.locator('#breath-options')).toBeHidden();

        // Kitchen
        await page.click('.category-btn[data-category="kitchen"]');
        await expect(page.locator('#category-badge')).toHaveText('Kitchen');
        await expect(page.locator('.mode-switcher[data-category="kitchen"]')).toBeVisible();
        await expect(page.locator('#multi-timer-dashboard')).toBeVisible();
        await expect(page.locator('#interval-options')).toBeHidden();

        // Utility
        await page.click('.category-btn[data-category="utility"]');
        await expect(page.locator('#category-badge')).toHaveText('Utility');
        await expect(page.locator('.mode-switcher[data-category="utility"]')).toBeVisible();
        await expect(page.locator('#countdown-presets')).toBeVisible();
        await expect(page.locator('#multi-timer-dashboard')).toBeHidden();

        // Family
        await page.click('.category-btn[data-category="family"]');
        await expect(page.locator('#category-badge')).toHaveText('Family');
        await expect(page.locator('.mode-switcher[data-category="family"]')).toBeVisible();
        await expect(page.locator('#turns-options')).toBeVisible();
        await expect(page.locator('#countdown-presets')).toBeHidden();
    });

    test('should support reusable presets in Utility Countdown', async ({ page }) => {
        await page.click('.category-btn[data-category="utility"]');
        await expect(page.locator('#time-display')).toHaveText('10:00');
        await page.click('#countdown-presets .preset-chip[data-countdown-mins="5"]');
        await expect(page.locator('#time-display')).toHaveText('05:00');
    });

    test('should persist selected category across page reload', async ({ page }) => {
        await page.click('.category-btn[data-category="sport"]');
        await expect(page.locator('#category-badge')).toHaveText('Sport');

        await page.reload();
        await expect(page.locator('#category-badge')).toHaveText('Sport');
        await expect(page.locator('.category-btn[data-category="sport"]')).toHaveClass(/active/);
    });

    test('should preserve active timer when switching categories and allow returning via banner', async ({ page }) => {
        // Start Focus timer
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        await page.waitForTimeout(1200);

        // Navigate away to Health and Utility
        await page.click('.category-btn[data-category="health"]');
        await expect(page.locator('#active-timer-banner')).toBeVisible();
        await expect(page.locator('#active-banner-text')).toContainText('Focus');
        await expect(page.locator('.category-btn[data-category="focus"]')).toHaveClass(/has-running/);

        await page.click('.category-btn[data-category="utility"]');
        await expect(page.locator('#active-timer-banner')).toBeVisible();

        // Return via banner button
        await page.click('#return-active-btn');
        await expect(page.locator('#category-badge')).toHaveText('Focus');
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        await expect(page.locator('#active-timer-banner')).toBeHidden();

        const currentTime = await page.locator('#time-display').innerText();
        expect(currentTime).not.toBe('25:00');

        // Reload while running and confirm timer state survives
        await page.reload();
        await expect(page.locator('#category-badge')).toHaveText('Focus');
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        const afterReloadTime = await page.locator('#time-display').innerText();
        expect(afterReloadTime).not.toBe('25:00');
    });

    test('should render cleanly without horizontal overflow on desktop, tablet, and mobile', async ({ page }) => {
        const viewports = [
            { width: 1280, height: 800, isMobile: false },
            { width: 768, height: 1024, isMobile: true },
            { width: 375, height: 812, isMobile: true }
        ];

        for (const vp of viewports) {
            await page.setViewportSize({ width: vp.width, height: vp.height });
            const categories = page.locator('.category-btn');
            await expect(categories).toHaveCount(6);
            for (let i = 0; i < 6; i++) {
                await expect(categories.nth(i)).toBeVisible();
            }

            await expect(page.locator('#time-display')).toBeVisible();
            await expect(page.locator('#start-btn')).toBeVisible();

            const hasOverflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth > window.innerWidth;
            });
            expect(hasOverflow).toBe(false);

            if (vp.isMobile) {
                await expect(page.locator('#mobile-settings-btn')).toBeVisible();
                await expect(page.locator('#mobile-history-btn')).toBeVisible();
            } else {
                await expect(page.locator('#settings-btn')).toBeVisible();
                await expect(page.locator('#history-btn')).toBeVisible();
            }
        }
    });
});
