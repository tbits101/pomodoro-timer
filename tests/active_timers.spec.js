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

async function addKitchenTimer(page, seconds) {
    await page.evaluate((duration) => {
        createTimer(duration, 'Test Dish');
    }, seconds);
    const id = await page.evaluate(() => multiTimers[multiTimers.length - 1].id);
    return id;
}

test.describe('Global Active Timers Dashboard', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await freezeAnimations(page);
    });

    test('opens from the sidebar with a useful empty state and closes back to the category', async ({ page }) => {
        await expect(page.locator('#active-timers-btn')).toBeVisible();
        await page.click('#active-timers-btn');

        await expect(page.locator('#active-timers-dashboard')).toBeVisible();
        await expect(page.locator('#active-timers-title')).toHaveText('Active Timers');
        await expect(page.locator('#active-timers-empty')).toBeVisible();
        await expect(page.locator('#active-timers-list .active-timer-card')).toHaveCount(0);
        await expect(page.locator('#summary-running-count')).toHaveText('0');
        await expect(page.locator('#summary-paused-count')).toHaveText('0');
        await expect(page.locator('body')).toHaveClass(/timers-view/);

        await page.click('#close-active-timers-btn');
        await expect(page.locator('#active-timers-dashboard')).toBeHidden();
        await expect(page.locator('.timer-stage')).toBeVisible();
        await expect(page.locator('body')).not.toHaveClass(/timers-view/);
    });

    test('aggregates running timers across categories and keeps pause actions isolated', async ({ page }) => {
        await page.click('#start-btn');
        await page.waitForTimeout(1100);

        await page.click('button[data-category="kitchen"]', { force: true });
        await page.click('button[data-mode="multi"]', { force: true });
        const id = await addKitchenTimer(page, 180);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), id);

        await page.click('#active-timers-btn');

        const mainCard = page.locator('.active-timer-card[data-source="main"]');
        const multiCard = page.locator('.active-timer-card[data-source="multi"]');
        await expect(mainCard).toHaveCount(1);
        await expect(multiCard).toHaveCount(1);
        await expect(mainCard.locator('.active-timer-status')).toHaveText(/Running/);
        await expect(multiCard.locator('.active-timer-status')).toHaveText(/Running/);

        await mainCard.locator('[data-timer-action="toggle"]').click();

        await expect(mainCard.locator('.active-timer-status')).toHaveText(/Paused/);
        await expect(multiCard.locator('.active-timer-status')).toHaveText(/Running/);
        await expect(page.locator('#summary-running-count')).toHaveText('1');
        await expect(page.locator('#summary-paused-count')).toHaveText('1');

        await mainCard.locator('[data-timer-action="toggle"]').click();
        await expect(mainCard.locator('.active-timer-status')).toHaveText(/Running/);
        await expect(multiCard.locator('.active-timer-status')).toHaveText(/Running/);
    });

    test('adjusts and opens a specific timer without disturbing the other timers', async ({ page }) => {
        await page.click('button[data-category="kitchen"]', { force: true });
        await page.click('button[data-mode="multi"]', { force: true });

        const firstId = await addKitchenTimer(page, 120);
        const secondId = await addKitchenTimer(page, 300);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), firstId);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), secondId);
        await page.waitForTimeout(1100);

        await page.click('#active-timers-btn');
        const firstCard = page.locator(`.active-timer-card[data-timer-key="multi:${firstId}"]`);
        const secondCard = page.locator(`.active-timer-card[data-timer-key="multi:${secondId}"]`);
        await expect(firstCard).toHaveCount(1);
        await expect(secondCard).toHaveCount(1);

        const firstBefore = await firstCard.locator('.active-timer-time').innerText();
        const secondBefore = await secondCard.locator('.active-timer-time').innerText();

        await firstCard.locator('summary').click();
        await firstCard.locator('[data-timer-action="add"]').click();

        const firstAfter = await firstCard.locator('.active-timer-time').innerText();
        const secondAfter = await secondCard.locator('.active-timer-time').innerText();
        expect(firstAfter).not.toBe(firstBefore);
        expect(secondAfter).toBe(secondBefore);

        await firstCard.locator('[data-timer-action="open"]').click();
        await expect(page.locator('#multi-timer-dashboard')).toBeVisible();
        await expect(page.locator(`#timer-card-${firstId}`)).toBeVisible();
        await expect(page.locator('body')).not.toHaveClass(/timers-view/);
    });

    test('sorts running timers before paused timers and shows the closest finish first', async ({ page }) => {
        await page.click('button[data-category="kitchen"]', { force: true });
        await page.click('button[data-mode="multi"]', { force: true });

        const pausedId = await addKitchenTimer(page, 300);
        const runningId = await addKitchenTimer(page, 60);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), pausedId);
        await page.waitForTimeout(1100);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), pausedId);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), runningId);

        await page.click('#active-timers-btn');
        const cards = page.locator('#active-timers-list .active-timer-card');
        await expect(cards).toHaveCount(2);
        await expect(cards.first()).toHaveClass(/running/);
        await expect(cards.first()).toHaveAttribute('data-timer-key', `multi:${runningId}`);
        await expect(cards.nth(1)).toHaveClass(/paused/);
        await expect(cards.nth(1)).toHaveAttribute('data-timer-key', `multi:${pausedId}`);
    });

    test('records completed timers separately from active ones', async ({ page }) => {
        await page.click('button[data-category="kitchen"]', { force: true });
        await page.click('button[data-mode="multi"]', { force: true });

        const id = await addKitchenTimer(page, 2);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), id);
        await page.waitForTimeout(3300);

        await page.click('#active-timers-btn');

        await expect(page.locator('#completed-timers-section')).toBeVisible();
        await expect(page.locator('#completed-timers-list .completed-timer-card')).toHaveCount(1);
        await expect(page.locator('#completed-timers-list')).toContainText('Test Dish');
        await expect(page.locator('#summary-completed-count')).toHaveText('1');
        await expect(page.locator('#active-timers-list .active-timer-card')).toHaveCount(0);

        await page.click('#clear-completed-timers-btn');
        await expect(page.locator('#completed-timers-section')).toBeHidden();
        await expect(page.locator('#summary-completed-count')).toHaveText('0');
    });

    test('keeps secondary actions inside an accessible menu on mobile', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });

        await page.click('button[data-category="kitchen"]', { force: true });
        await page.click('button[data-mode="multi"]', { force: true });
        const id = await addKitchenTimer(page, 120);
        await page.evaluate((timerId) => toggleMultiTimer(timerId), id);

        await expect(page.locator('#mobile-active-timers-btn')).toBeVisible();
        await page.click('#mobile-active-timers-btn');

        const card = page.locator(`.active-timer-card[data-timer-key="multi:${id}"]`);
        await expect(card).toHaveCount(1);
        await expect(card.locator('[data-timer-action="toggle"]')).toBeVisible();
        await expect(card.locator('[data-timer-action="open"]')).toBeVisible();
        await expect(card.locator('.timer-more-actions')).toBeHidden();

        await card.locator('summary').click();
        await expect(card.locator('.timer-more-actions')).toBeVisible();
        await expect(card.locator('[data-timer-action="reset"]')).toBeVisible();
        await expect(card.locator('[data-timer-action="stop"]')).toBeVisible();
    });

    test('opens a background main timer in its category without losing progress', async ({ page }) => {
        await page.click('#start-btn');
        await page.waitForTimeout(1300);

        await page.click('button[data-category="kitchen"]', { force: true });
        await page.click('#active-timers-btn');

        const mainCard = page.locator('.active-timer-card[data-source="main"]');
        await expect(mainCard).toHaveCount(1);
        const dashboardTime = await mainCard.locator('.active-timer-time').innerText();
        expect(dashboardTime).not.toBe('25:00');

        await mainCard.locator('[data-timer-action="open"]').click();

        await expect(page.locator('body')).not.toHaveClass(/timers-view/);
        await expect(page.locator('#active-timers-dashboard')).toBeHidden();
        await expect(page.locator('#main-workspace')).toBeVisible();
        await expect(page.locator('button[data-category="focus"]')).toHaveClass(/active/);
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        await expect(page.locator('#time-display')).not.toHaveText('25:00');
    });

    test('restores a paused timer on the dashboard after a reload', async ({ page }) => {
        await page.click('#start-btn');
        await page.waitForTimeout(1100);
        await page.click('#active-timers-btn');
        const mainCard = page.locator('.active-timer-card[data-source="main"]');
        await mainCard.locator('[data-timer-action="toggle"]').click();
        await expect(mainCard.locator('.active-timer-status')).toHaveText(/Paused/);

        await page.reload();
        await page.waitForLoadState('networkidle');
        await page.click('#active-timers-btn');

        const restored = page.locator('.active-timer-card[data-source="main"]');
        await expect(restored).toHaveCount(1);
        await expect(restored.locator('.active-timer-status')).toHaveText(/Paused/);
        await expect(restored.locator('.active-timer-time')).not.toHaveText('00:00');
    });
});
