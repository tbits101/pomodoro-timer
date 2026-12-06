const { test, expect } = require('@playwright/test');

async function freezeAnimations(page) {
    await page.addStyleTag({
        content: `
        *, *::before, *::after {
            animation-duration: 0s !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0s !important;
            scroll-behavior: auto !important;
        }
    `});
}

test.describe('Help and timer concurrency guidance', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await freezeAnimations(page);
    });

    test('opens the guide from the sidebar and explains independent timers', async ({ page }) => {
        await page.click('#help-btn');

        await expect(page.locator('#settings-modal')).toHaveClass(/open/);
        await expect(page.locator('.settings-tab-btn[data-tab="guide"]')).toHaveClass(/active/);
        await expect(page.locator('[data-tab-panel="guide"]')).toBeVisible();
        await expect(page.locator('[data-tab-panel="guide"]')).toContainText('Run as many timers as you need');
        await expect(page.locator('[data-tab-panel="guide"]')).toContainText('Each category can hold up to six independent timers');
        await expect(page.locator('[data-tab-panel="guide"]')).toContainText('without affecting any other timer');
        await expect(page.locator('.guide-category-card')).toHaveCount(6);

        await page.click('#guide-open-timers-btn');
        await expect(page.locator('#settings-modal')).not.toHaveClass(/open/);
        await expect(page.locator('#active-timers-dashboard')).toBeVisible();
    });

    test('shows the guide from the Active Timers dashboard', async ({ page }) => {
        await page.click('#active-timers-btn');
        await page.click('#dashboard-guide-btn');

        await expect(page.locator('#settings-modal')).toHaveClass(/open/);
        await expect(page.locator('[data-tab-panel="guide"]')).toBeVisible();

        await page.click('#close-modal-btn');
        await expect(page.locator('#active-timers-dashboard')).toBeVisible();
    });

    test('keeps an earlier main timer running when a second category starts its own timer', async ({ page }) => {
        await page.click('#start-btn');
        await page.waitForTimeout(1100);

        await page.click('button[data-category="sport"]', { force: true });
        await expect(page.locator('#active-timer-banner')).toBeVisible();
        await expect(page.locator('.banner-hint')).toContainText('Other timers keep running independently');

        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        await expect(page.locator('#timer-switch-modal')).toHaveCount(0);

        await page.click('#active-timers-btn');
        const mainCards = page.locator('.active-timer-card[data-source="main"]');
        await expect(mainCards).toHaveCount(2);
        await expect(page.locator('.active-timer-card.running', { hasText: 'Focus' })).toHaveCount(1);
        await expect(page.locator('.active-timer-card.running', { hasText: 'Interval' })).toHaveCount(1);
        await expect(page.locator('#summary-running-count')).toHaveText('2');
    });

    test('shows the independent timer note on the dashboard', async ({ page }) => {
        await page.click('#active-timers-btn');
        const note = page.locator('.timers-concurrency-note');
        await expect(note).toBeVisible();
        await expect(note).toContainText('Every timer runs independently');
        await expect(note).toContainText('Kitchen multi-timers and grill timers keep working alongside them');
    });

    test('resumes a paused timer from the dashboard without pausing a running one', async ({ page }) => {
        await page.click('#start-btn');
        await page.waitForTimeout(1100);
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Start');

        await page.click('button[data-category="health"]', { force: true });
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await page.click('#active-timers-btn');
        const pausedFocus = page.locator('.active-timer-card.paused', { hasText: 'Focus' });
        await expect(pausedFocus).toBeVisible();

        await pausedFocus.locator('[data-timer-action="toggle"]').click();

        await expect(page.locator('#timer-switch-modal')).toHaveCount(0);
        await expect(page.locator('.active-timer-card.running', { hasText: 'Focus' })).toHaveCount(1);
        await expect(page.locator('.active-timer-card.running', { hasText: 'Breathing' })).toHaveCount(1);
        await expect(page.locator('#summary-running-count')).toHaveText('2');
        await expect(page.locator('#summary-paused-count')).toHaveText('0');
    });
});
