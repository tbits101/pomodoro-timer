const { test, expect } = require('@playwright/test');

test.describe('Kitchen Mode Tests', () => {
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
        await page.click('button[data-category="kitchen"]', { force: true });
    });

    test('should run Multi-Timer Dashboard', async ({ page }) => {
        await page.click('button[data-mode="multi"]', { force: true });
        const addBtn = page.locator('#add-timer-btn');
        await expect(addBtn).toBeVisible();

        await addBtn.click();
        const timerCards = page.locator('.timer-card');
        await expect(timerCards).toHaveCount(1);

        // Add another one with preset
        await page.click('.preset-time-btn[data-time="180"]');
        await expect(timerCards).toHaveCount(2);
        await expect(timerCards.nth(1).locator('.timer-digits')).toHaveText('03:00');
    });
});

test.describe('Utility Mode Tests', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.click('button[data-category="utility"]', { force: true });
    });

    test('should run General Countdown', async ({ page }) => {
        await page.click('button[data-mode="countdown"]', { force: true });
        await expect(page.locator('#time-display')).toHaveText('10:00');
    });

    test('should handle Deadline Timer', async ({ page }) => {
        await page.click('button[data-mode="deadline"]', { force: true });
        const deadlineInput = page.locator('#deadline-input');
        await expect(deadlineInput).toBeVisible();

        // Set a future date (two days ahead, built from local parts to avoid
        // timezone drift from toISOString() making the diff under 24 hours)
        const future = new Date();
        future.setDate(future.getDate() + 2);
        const pad = (n) => String(n).padStart(2, '0');
        const dateStr = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`;
        await deadlineInput.fill(dateStr);

        await page.click('#start-btn', { force: true });
        await expect(page.locator('#time-display')).toContainText('d');

        // Deadline mode has no meaningful progress, so the ring and other
        // visualisation graphics must stay hidden instead of covering the readout.
        await expect(page.locator('.progress-ring')).toBeHidden();
        await expect(page.locator('.viz-circular')).toBeHidden();
        await expect(page.locator('[data-info-id="info-start-time"]')).toHaveCount(0);
        await expect(page.locator('[data-info-id="info-end-time"]')).toBeVisible();
    });
});
