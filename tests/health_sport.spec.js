const { test, expect } = require('@playwright/test');

test.describe('Health Mode Tests', () => {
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
        await page.click('button[data-category="health"]', { force: true });
    });

    test('should display Breathing instructions', async ({ page }) => {
        await page.click('button[data-mode="breath"]', { force: true });
        const instruction = page.locator('#breath-instruction');
        await expect(instruction).toBeVisible();
        await expect(instruction).toHaveText('Ready?');
    });

    test('should change breathing pattern', async ({ page }) => {
        await page.click('button[data-mode="breath"]', { force: true });
        const sessionItems = page.locator('.breath-session-item');
        await expect(sessionItems).toHaveCount(6); // Box, 4-7-8, Relax, Prep, Deep, Custom

        await page.click('button[data-session="box"]');
        await expect(page.locator('#time-display')).toHaveText('02:00'); // Based on script.js BREATH_SESSIONS.box.duration
    });

    test('should handle Grounding mode', async ({ page }) => {
        await page.click('button[data-mode="grounding"]', { force: true });
        const instruction = page.locator('#grounding-instruction');
        await expect(instruction).toBeVisible();
        await expect(page.locator('#time-display')).toHaveText('05:00');

        await page.click('#start-btn', { force: true });
        await expect(instruction).toContainText('Focus on');
    });
});

test.describe('Sport Mode Tests', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await page.click('button[data-category="sport"]', { force: true });
    });

    test('should configure and run Intervals', async ({ page }) => {
        await page.click('button[data-mode="interval"]', { force: true });
        const workInput = page.locator('#interval-work');
        const restInput = page.locator('#interval-rest');

        await workInput.fill('30');
        await restInput.fill('15');

        await page.click('#start-btn', { force: true });
        await expect(page.locator('#time-display')).toHaveText('00:30');
        await expect(page.locator('#session-counter')).toContainText('Cycle 1');
    });

    test('should run Stopwatch', async ({ page }) => {
        await page.click('button[data-mode="stopwatch"]', { force: true });
        await expect(page.locator('#time-display')).toHaveText('00:00');

        await page.click('#start-btn', { force: true });
        await page.waitForTimeout(1100);
        const time = await page.locator('#time-display').innerText();
        expect(time).not.toBe('00:00');
    });

    test('should load Interval, Workout, and Tabata presets', async ({ page }) => {
        await page.click('button[data-mode="interval"]', { force: true });

        // Interval presets (6 total)
        await expect(page.locator('[data-sport-preset-id]')).toHaveCount(6);
        await page.click('[data-sport-preset-id="int-15-45-10"]');
        await expect(page.locator('#interval-work')).toHaveValue('15');
        await expect(page.locator('#interval-rest')).toHaveValue('45');
        await expect(page.locator('#interval-cycles')).toHaveValue('10');
        await expect(page.locator('#time-display')).toHaveText('00:15');
        await expect(page.locator('#interval-total-summary')).toContainText('09:15');

        // Workout presets (45/15 x10, 30/30 x12, 50/10 x10)
        await page.click('button[data-sport-group="workout"]');
        await expect(page.locator('[data-sport-preset-id]')).toHaveCount(3);
        await page.click('[data-sport-preset-id="wo-45-15-10"]');
        await expect(page.locator('#interval-work')).toHaveValue('45');
        await expect(page.locator('#interval-rest')).toHaveValue('15');
        await expect(page.locator('#interval-cycles')).toHaveValue('10');
        await expect(page.locator('#interval-total-summary')).toContainText('09:45');

        await page.click('[data-sport-preset-id="wo-30-30-12"]');
        await expect(page.locator('#interval-cycles')).toHaveValue('12');

        await page.click('[data-sport-preset-id="wo-50-10-10"]');
        await expect(page.locator('#interval-work')).toHaveValue('50');
        await expect(page.locator('#interval-rest')).toHaveValue('10');

        // Tabata presets (Classic, Double, Triple)
        await page.click('button[data-sport-group="tabata"]');
        await expect(page.locator('[data-sport-preset-id]')).toHaveCount(3);
        await page.click('[data-sport-preset-id="tab-16"]');
        await expect(page.locator('#interval-work')).toHaveValue('20');
        await expect(page.locator('#interval-rest')).toHaveValue('10');
        await expect(page.locator('#interval-cycles')).toHaveValue('16');
        await expect(page.locator('#interval-total-summary')).toContainText('07:50');
    });

    test('should load Full Body named workout presets with exact totals', async ({ page }) => {
        await page.click('button[data-mode="interval"]', { force: true });
        await page.click('button[data-sport-group="fullbody"]');
        await expect(page.locator('[data-sport-preset-id]')).toHaveCount(4);

        const expectations = [
            { id: 'fb-5m', total: '05:00', firstEx: 'Jumping Jacks' },
            { id: 'fb-7m', total: '07:00', firstEx: 'Jumping Jacks' },
            { id: 'fb-10m', total: '10:00', firstEx: 'Push-ups' },
            { id: 'fb-15m', total: '15:00', firstEx: 'Push-ups' }
        ];

        for (const item of expectations) {
            await page.click(`[data-sport-preset-id="${item.id}"]`);
            await expect(page.locator('#interval-total-summary')).toContainText(item.total);
            await expect(page.locator('#interval-exercise-display')).toHaveText(item.firstEx);
        }

        // Advance past work into rest and verify next exercise preview
        await page.click('[data-sport-preset-id="fb-10m"]');
        await page.click('#skip-btn');
        await expect(page.locator('#session-counter')).toContainText('Set 1/2 · Cycle 1/5 - REST');
        await expect(page.locator('#interval-exercise-display')).toContainText('Next: Bodyweight Squats');
    });

    test('should run Sets mode with pause between sets', async ({ page }) => {
        await page.click('button[data-mode="sets"]', { force: true });
        await expect(page.locator('#interval-sets')).toHaveValue('3');
        await expect(page.locator('#interval-cycles')).toHaveValue('5');
        await expect(page.locator('#interval-set-pause')).toHaveValue('60');
        await expect(page.locator('#session-counter')).toContainText('Set 1/3 · Cycle 1/5 - WORK');

        // Configure quick 2 sets x 2 cycles with 30s pause between sets
        await page.locator('#interval-work').fill('10');
        await page.locator('#interval-rest').fill('5');
        await page.locator('#interval-cycles').fill('2');
        await page.locator('#interval-sets').fill('2');
        await page.locator('#interval-set-pause').fill('30');
        await expect(page.locator('#interval-total-summary')).toContainText('01:20');

        // Skip through Set 1: C1 work -> C1 rest -> C2 work -> set pause -> Set 2 C1 work
        await page.click('#skip-btn');
        await expect(page.locator('#session-counter')).toContainText('Set 1/2 · Cycle 1/2 - REST');

        await page.click('#skip-btn');
        await expect(page.locator('#session-counter')).toContainText('Set 1/2 · Cycle 2/2 - WORK');

        await page.click('#skip-btn');
        await expect(page.locator('#session-counter')).toContainText('Set 1/2 Complete - PAUSE');
        await expect(page.locator('#time-display')).toHaveText('00:30');

        await page.click('#skip-btn');
        await expect(page.locator('#session-counter')).toContainText('Set 2/2 · Cycle 1/2 - WORK');
        await expect(page.locator('#time-display')).toHaveText('00:10');
    });

    test('should allow adding, editing, and clearing custom exercise names', async ({ page }) => {
        await page.click('button[data-mode="interval"]', { force: true });
        await page.locator('.interval-exercises-summary').click();

        await page.locator('#interval-exercise-input').fill('Push-ups');
        await page.click('#add-interval-exercise-btn');
        await page.locator('#interval-exercise-input').fill('Squats');
        await page.click('#add-interval-exercise-btn');

        await expect(page.locator('#interval-exercises-count')).toHaveText('2 named');
        await expect(page.locator('#interval-exercise-display')).toHaveText('Push-ups');

        await page.locator('.interval-exercise-edit[data-exercise-index="0"]').fill('Burpees');
        await expect(page.locator('#interval-exercise-display')).toHaveText('Burpees');

        await page.click('#clear-interval-exercises-btn');
        await expect(page.locator('#interval-exercises-count')).toHaveText('None');
        await expect(page.locator('#interval-exercise-display')).toBeHidden();
    });
});
