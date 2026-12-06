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

    test('opens the guide from the sidebar and explains categories and the single main timer rule', async ({ page }) => {
        await page.click('#help-btn');

        await expect(page.locator('#settings-modal')).toHaveClass(/open/);
        await expect(page.locator('.settings-tab-btn[data-tab="guide"]')).toHaveClass(/active/);
        await expect(page.locator('[data-tab-panel="guide"]')).toBeVisible();
        await expect(page.locator('[data-tab-panel="guide"]')).toContainText('Only one main timer runs at a time');
        await expect(page.locator('[data-tab-panel="guide"]')).toContainText('Focus, Health, Sport, Utility, Family and the Kitchen Cook Timer');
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

    test('warns before starting a second main timer pauses the first', async ({ page }) => {
        await page.click('#start-btn');
        await page.waitForTimeout(1100);

        await page.click('button[data-category="sport"]', { force: true });
        await expect(page.locator('#active-timer-banner')).toBeVisible();
        await expect(page.locator('.banner-hint')).toContainText('Starting another main timer will pause this one');

        await page.click('#start-btn');
        await expect(page.locator('#timer-switch-modal')).toHaveClass(/open/);
        await expect(page.locator('#timer-switch-message')).toContainText('Focus is still running');
        await expect(page.locator('#timer-switch-message')).toContainText('Starting Sport (Interval) will pause it');
        await expect(page.locator('#timer-switch-confirm')).toHaveText('Start Sport (Interval)');

        await page.click('#timer-switch-cancel');
        await expect(page.locator('#timer-switch-modal')).not.toHaveClass(/open/);
        await expect(page.locator('#start-btn')).toHaveText('Start');

        await page.click('button[data-category="focus"]', { force: true });
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        const focusTime = await page.locator('#time-display').innerText();
        expect(focusTime).not.toBe('25:00');

        await page.click('button[data-category="sport"]', { force: true });
        await page.click('#start-btn');
        await page.click('#timer-switch-confirm');
        await expect(page.locator('#timer-switch-modal')).not.toHaveClass(/open/);
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await page.click('#active-timers-btn');
        const runningCards = page.locator('.active-timer-card.running');
        const pausedCards = page.locator('.active-timer-card.paused');
        await expect(runningCards).toContainText('Interval');
        await expect(pausedCards).toContainText('Focus');
    });

    test('shows the single main timer note on the dashboard', async ({ page }) => {
        await page.click('#active-timers-btn');
        const note = page.locator('.timers-concurrency-note');
        await expect(note).toBeVisible();
        await expect(note).toContainText('One main timer at a time');
        await expect(note).toContainText('Kitchen multi-timers and grill timers can run alongside it');
    });

    test('warns before resuming a different main timer from the dashboard', async ({ page }) => {
        await page.click('#start-btn');
        await page.waitForTimeout(1100);

        await page.click('button[data-category="health"]', { force: true });
        await page.click('#start-btn');
        await page.click('#timer-switch-confirm');
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await page.click('#active-timers-btn');
        const pausedFocus = page.locator('.active-timer-card.paused', { hasText: 'Focus' });
        await expect(pausedFocus).toBeVisible();
        await pausedFocus.locator('[data-timer-action="toggle"]').click();

        await expect(page.locator('#timer-switch-modal')).toHaveClass(/open/);
        await expect(page.locator('#timer-switch-message')).toContainText('Health');
        await expect(page.locator('#timer-switch-confirm')).toContainText('Focus');

        await page.keyboard.press('Escape');
        await expect(page.locator('#timer-switch-modal')).not.toHaveClass(/open/);
        await expect(page.locator('.active-timer-card.running')).toContainText('Health');
        await expect(page.locator('.active-timer-card.paused', { hasText: 'Focus' })).toBeVisible();
    });
});
