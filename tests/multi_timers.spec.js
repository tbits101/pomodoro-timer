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

async function addTimer(page) {
    await page.click('#add-category-timer-btn');
    return page.locator('.category-timer-tab').last();
}

test.describe('Multiple timers per category', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await freezeAnimations(page);
    });

    test('adds named timer tabs and caps a category at six timers', async ({ page }) => {
        await expect(page.locator('.category-timer-tab')).toHaveCount(1);
        await expect(page.locator('.timer-tab-name').first()).toHaveText('Focus');

        await addTimer(page);
        await addTimer(page);

        await expect(page.locator('.category-timer-tab')).toHaveCount(3);
        await expect(page.locator('.timer-tab-name')).toHaveText(['Focus', 'Focus 2', 'Focus 3']);
        await expect(page.locator('.category-timer-tab.active .timer-tab-name')).toHaveText('Focus 3');

        for (let index = 0; index < 3; index += 1) {
            await addTimer(page);
        }

        await expect(page.locator('.category-timer-tab')).toHaveCount(6);
        await expect(page.locator('#add-category-timer-btn')).toBeDisabled();
        await expect(page.locator('#add-category-timer-btn')).toHaveAttribute('title', 'This category already has 6 timers');
    });

    test('runs several timers in the same category independently', async ({ page }) => {
        await addTimer(page);
        await addTimer(page);

        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').click();
        await expect(page.locator('#start-btn')).toHaveText('Start');
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await expect(page.locator('.category-timer-tab.running')).toHaveCount(2);

        await page.waitForTimeout(1200);
        const running = await page.evaluate(() => getAllRunningTimers().map(timer => timer.name));
        expect(running).toEqual(['Focus', 'Focus 2']);

        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Start');

        await expect(page.locator('.category-timer-tab.running')).toHaveCount(1);
        await expect(page.locator('.category-timer-tab.running .timer-tab-name')).toHaveText('Focus 2');
        await expect(page.locator('#time-display')).not.toHaveText('25:00');

        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').click();
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await page.click('#active-timers-btn');
        await expect(page.locator('.active-timer-card[data-source="main"]')).toHaveCount(2);
        await expect(page.locator('#summary-running-count')).toHaveText('1');
        await expect(page.locator('#summary-paused-count')).toHaveText('1');
        await expect(page.locator('.active-timer-card.paused .active-timer-name')).toHaveText('Focus');
    });

    test('renames and removes timer tabs without touching the other timers', async ({ page }) => {
        await addTimer(page);
        await addTimer(page);

        page.once('dialog', dialog => dialog.accept('Deep Work'));
        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').dblclick();
        await expect(page.locator('.timer-tab-name').nth(1)).toHaveText('Deep Work');

        await page.locator('.category-timer-tab').nth(2).locator('.timer-tab-select').click();
        await page.locator('.category-timer-tab').nth(2).locator('.timer-tab-remove').click();
        await expect(page.locator('.category-timer-tab')).toHaveCount(2);
        await expect(page.locator('.timer-tab-name')).toHaveText(['Focus', 'Deep Work']);

        await page.reload();
        await page.waitForLoadState('networkidle');
        await expect(page.locator('.timer-tab-name')).toHaveText(['Focus', 'Deep Work']);
        await expect(page.locator('.category-timer-tab')).toHaveCount(2);
    });

    test('scopes countdown settings to the selected timer', async ({ page }) => {
        await page.click('button[data-category="utility"]', { force: true });
        await page.click('#countdown-presets .preset-chip[data-countdown-mins="5"]');
        await expect(page.locator('#time-display')).toHaveText('05:00');
        await page.click('#start-btn');

        await addTimer(page);
        await expect(page.locator('#time-display')).toHaveText('05:00');
        await page.click('#countdown-presets .preset-chip[data-countdown-mins="10"]');
        await expect(page.locator('#time-display')).toHaveText('10:00');
        await page.click('#start-btn');
        await page.waitForTimeout(1100);

        await expect(page.locator('.category-timer-tab.running')).toHaveCount(2);
        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await expect(page.locator('#countdown-presets .preset-chip[data-countdown-mins="5"]')).toHaveClass(/active/);
        await expect(page.locator('#time-display')).toHaveText(/^04:5\d$/);

        await page.click('#active-timers-btn');
        await expect(page.locator('.active-timer-card[data-source="main"]')).toHaveCount(2);
        await expect(page.locator('#summary-running-count')).toHaveText('2');
        const names = await page.locator('.active-timer-card[data-source="main"] .active-timer-name').allInnerTexts();
        expect(names).toEqual(expect.arrayContaining(['Countdown', 'Countdown 2']));
    });

    test('keeps a separate cooking name for each timer', async ({ page }) => {
        await page.click('button[data-category="kitchen"]', { force: true });
        await page.click('button[data-mode="cooking"]');
        await page.locator('#cooking-name-input').fill('Roast Chicken');
        await page.locator('#cooking-name-input').blur();

        await addTimer(page);
        await page.locator('#cooking-name-input').fill('Grilled Corn');
        await page.locator('#cooking-name-input').blur();

        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await expect(page.locator('#cooking-name-input')).toHaveValue('Roast Chicken');
        await page.click('#start-btn');
        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').click();
        await expect(page.locator('#cooking-name-input')).toHaveValue('Grilled Corn');
        await page.click('#start-btn');

        await page.click('#active-timers-btn');
        const names = await page.locator('.active-timer-card[data-source="main"] .active-timer-name').allInnerTexts();
        expect(names).toEqual(expect.arrayContaining(['Roast Chicken', 'Grilled Corn']));

        await page.reload();
        await page.waitForLoadState('networkidle');
        const savedNames = await page.evaluate(() => getAllTimers()
            .filter(timer => timer.category === 'kitchen')
            .map(timer => timer.state.cookingName));
        expect(savedNames).toEqual(['Roast Chicken', 'Grilled Corn']);
    });

    test('keeps each timer deadline target when switching tabs and reloading', async ({ page }) => {
        await page.click('button[data-category="utility"]', { force: true });
        await addTimer(page);

        const deadlineValues = await page.evaluate(() => {
            const toLocalIso = offsetMs => {
                const date = new Date(Date.now() + offsetMs);
                return new Date(date.getTime() - (date.getTimezoneOffset() * 60000))
                    .toISOString()
                    .slice(0, 16);
            };
            return [toLocalIso(3600e3), toLocalIso(7200e3)];
        });

        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await page.click('button[data-mode="deadline"]');
        await page.locator('#deadline-input').fill(deadlineValues[0]);
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').click();
        await page.click('button[data-mode="deadline"]');
        await expect(page.locator('#deadline-input')).toHaveValue('');
        await page.locator('#deadline-input').fill(deadlineValues[1]);
        await page.click('#start-btn');
        await expect(page.locator('.category-timer-tab.running')).toHaveCount(2);

        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await expect(page.locator('#deadline-input')).toHaveValue(deadlineValues[0]);
        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').click();
        await expect(page.locator('#deadline-input')).toHaveValue(deadlineValues[1]);

        await page.reload();
        await page.waitForLoadState('networkidle');

        const targets = await page.evaluate(() => getAllTimers()
            .filter(timer => timer.category === 'utility')
            .map(timer => timer.state.deadlineTarget));
        expect(targets.every(Boolean)).toBe(true);
        expect(new Set(targets).size).toBe(2);
        await expect(page.locator('.category-timer-tab.running')).toHaveCount(2);
    });

    test('migrates a saved single timer session into a running timer tab', async ({ page }) => {
        await page.addInitScript(() => {
            const now = Date.now();
            localStorage.setItem('pomodoroTimerSession', JSON.stringify({
                categoryStates: {
                    focus: {
                        lastMode: 'focus',
                        timeLeft: 120,
                        currentSessionDuration: 1500,
                        sessionStartedAt: now - 1000
                    }
                },
                activeRun: {
                    category: 'focus',
                    mode: 'focus',
                    expectedEndTime: now + 90000,
                    expectedStartTime: null,
                    startedAt: now - 1000
                }
            }));
        });
        await page.reload();
        await page.waitForLoadState('networkidle');

        await expect(page.locator('.category-timer-tab')).toHaveCount(1);
        await expect(page.locator('.timer-tab-name')).toHaveText('Focus');
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        const restored = await page.evaluate(() => ({
            running: getAllRunningTimers().map(timer => timer.name),
            selected: getSelectedTimer()?.name,
            mode: getSelectedTimer()?.run?.mode
        }));
        expect(restored).toEqual({ running: ['Focus'], selected: 'Focus', mode: 'focus' });
    });

    test('completes concurrent focus timers without mixing their state', async ({ page }) => {
        await page.evaluate(() => {
            localStorage.setItem('pomodoroSessionSettings', JSON.stringify({
                autoStartBreaks: false,
                autoStartWork: false,
                longBreakInterval: 4,
                focusCount: 0,
                flowtimeRatio: 5
            }));
        });
        await page.reload();
        await page.waitForLoadState('networkidle');

        await addTimer(page);

        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await page.locator('#time-display').click();
        await page.locator('.timer-input').fill('0:02');
        await page.keyboard.press('Enter');
        await page.click('#start-btn');

        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').click();
        await page.locator('#time-display').click();
        await page.locator('.timer-input').fill('0:03');
        await page.keyboard.press('Enter');
        await page.click('#start-btn');

        await expect(page.locator('#completion-banner')).toBeVisible({ timeout: 8000 });

        const result = await page.evaluate(() => ({
            running: getAllRunningTimers().length,
            focusCount,
            recent: recentCompletions.map(entry => entry.name),
            modes: Object.fromEntries(getAllTimers()
                .filter(timer => timer.category === 'focus')
                .map(timer => [timer.name, getTimerMode(timer)]))
        }));

        expect(result.running).toBe(0);
        expect(result.focusCount).toBe(2);
        expect(result.recent).toEqual(expect.arrayContaining(['Focus', 'Focus 2']));
        expect(result.modes).toEqual({ Focus: 'short', 'Focus 2': 'short' });

        await page.click('#active-timers-btn');
        await expect(page.locator('#summary-running-count')).toHaveText('0');
        await expect(page.locator('#summary-paused-count')).toHaveText('0');
        await expect(page.locator('#summary-completed-count')).toHaveText('2');
    });

    test('keeps timers running across category switches and reloads', async ({ page }) => {
        await addTimer(page);

        await page.locator('.category-timer-tab').nth(0).locator('.timer-tab-select').click();
        await page.click('#start-btn');
        await page.locator('.category-timer-tab').nth(1).locator('.timer-tab-select').click();
        await page.click('#start-btn');
        await page.waitForTimeout(1100);

        await page.click('button[data-category="sport"]', { force: true });
        await page.click('#start-btn');
        await page.waitForTimeout(600);

        await expect(page.locator('#active-banner-text')).toContainText('+1 more running');
        expect(await page.evaluate(() => getAllRunningTimers().length)).toBe(3);

        await page.reload();
        await page.waitForLoadState('networkidle');

        expect(await page.evaluate(() => getAllRunningTimers().length)).toBe(3);
        await page.click('button[data-category="focus"]', { force: true });
        await expect(page.locator('.category-timer-tab.running')).toHaveCount(2);
        await expect(page.locator('#start-btn')).toHaveText('Pause');

        await page.click('#active-timers-btn');
        await expect(page.locator('.active-timer-card[data-source="main"]')).toHaveCount(3);
        await expect(page.locator('#summary-running-count')).toHaveText('3');
    });
});
