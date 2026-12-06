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

test.describe('Reusable Routines & Multi-Step Workflows', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await freezeAnimations(page);
    });

    test.describe('Routine Management & Validation', () => {
        test('opens Routines section, shows built-in templates, and supports search/filter/favorite', async ({ page }) => {
            await expect(page.locator('#routines-btn')).toBeVisible();
            await page.click('#routines-btn');

            await expect(page.locator('body')).toHaveClass(/routines-view/);
            await expect(page.locator('#routines-dashboard')).toBeVisible();
            await expect(page.locator('#routines-title')).toHaveText('Routines');

            // 5 built-in example routines seeded on first run
            await expect(page.locator('#routines-grid .routine-card')).toHaveCount(5);
            await expect(page.locator('#routines-grid')).toContainText('Morning Reset');
            await expect(page.locator('#routines-grid')).toContainText('Deep Work Session');
            await expect(page.locator('#routines-grid')).toContainText('Quick Workout');
            await expect(page.locator('#routines-grid')).toContainText('Cooking Dinner');
            await expect(page.locator('#routines-grid')).toContainText('Evening Wind Down');
            await expect(page.locator('.routine-builtin-badge').first()).toHaveText('Template');

            // Variable duration indicator on Morning Reset (has stopwatch + manual)
            const morningCard = page.locator('.routine-card', { hasText: 'Morning Reset' });
            await expect(morningCard.locator('.routine-metric.is-estimate')).toContainText('Est.');

            // Favorite toggle & filter
            await morningCard.locator('[data-routine-action="favorite"]').click();
            await expect(morningCard.locator('[data-routine-action="favorite"]')).toHaveAttribute('aria-pressed', 'true');
            await page.selectOption('#routine-category-filter', 'favorites');
            await expect(page.locator('#routines-grid .routine-card')).toHaveCount(1);
            await expect(page.locator('#routines-grid')).toContainText('Morning Reset');

            // Search filter
            await page.selectOption('#routine-category-filter', 'all');
            await page.fill('#routine-search-input', 'Oven Preheat');
            await expect(page.locator('#routines-grid .routine-card')).toHaveCount(1);
            await expect(page.locator('#routines-grid')).toContainText('Cooking Dinner');

            // Empty search result + clear filters
            await page.fill('#routine-search-input', 'nonexistent-xyz');
            await expect(page.locator('#routines-empty-state')).toBeVisible();
            await page.click('#clear-routine-filters-btn');
            await expect(page.locator('#routines-grid .routine-card')).toHaveCount(5);
        });

        test('creates, validates, edits, duplicates, deletes, and persists routines across reload', async ({ page }) => {
            await page.click('#routines-btn');
            await page.click('#new-routine-btn');

            // Validation: empty routine name & zero-duration timed step blocked
            await page.fill('#routine-editor-name', '');
            await page.locator('.routine-editor-step [data-step-field="durationMins"]').first().fill('0');
            await page.locator('.routine-editor-step [data-step-field="durationSecs"]').first().fill('0');
            await page.click('#routine-editor-save-btn');

            await expect(page.locator('#routine-editor-errors')).toBeVisible();
            await expect(page.locator('#routine-editor-errors')).toContainText('Routine name is required');
            await expect(page.locator('#routine-editor-errors')).toContainText('requires a duration greater than 0');

            // Fill valid routine with countdown + stopwatch + manual steps
            await page.fill('#routine-editor-name', 'Study Flow');
            await page.selectOption('#routine-editor-category', 'focus');
            await page.fill('#routine-editor-description', 'Prep, study, review');

            const firstStep = page.locator('.routine-editor-step').nth(0);
            await firstStep.locator('[data-step-field="name"]').fill('Warm Reading');
            await firstStep.locator('[data-step-field="durationMins"]').fill('2');
            await firstStep.locator('[data-step-field="durationSecs"]').fill('30');

            // Add manual & stopwatch steps via quick add buttons
            await page.click('[data-add-step-type="manual"]');
            await page.click('[data-add-step-type="stopwatch"]');
            await expect(page.locator('.routine-editor-step')).toHaveCount(3);

            // Live preview shows estimated duration because of manual/stopwatch steps
            await expect(page.locator('#routine-editor-summary')).toContainText('3 steps');
            await expect(page.locator('#routine-editor-summary')).toContainText('Est. ~2m 30s+');

            // Reorder steps: move step 2 (manual) to top
            await page.locator('.routine-editor-step').nth(1).locator('[data-step-action="move-up"]').click();
            await expect(page.locator('.routine-editor-step').nth(0).locator('[data-step-field="name"]')).toHaveValue('Manual Check');

            // Duplicate step and remove it
            await page.locator('.routine-editor-step').nth(0).locator('[data-step-action="duplicate"]').click();
            await expect(page.locator('.routine-editor-step')).toHaveCount(4);
            await page.locator('.routine-editor-step').nth(1).locator('[data-step-action="remove"]').click();
            await expect(page.locator('.routine-editor-step')).toHaveCount(3);

            // Save routine
            await page.click('#routine-editor-save-btn');
            await expect(page.locator('#routines-library-view')).toBeVisible();
            const customCard = page.locator('.routine-card', { hasText: 'Study Flow' });
            await expect(customCard).toBeVisible();

            // Reload and confirm persistence
            await page.reload();
            await page.waitForLoadState('networkidle');
            await page.click('#routines-btn');
            await expect(page.locator('.routine-card', { hasText: 'Study Flow' })).toBeVisible();

            // Duplicate and Delete
            await page.locator('.routine-card', { hasText: 'Study Flow' }).locator('[data-routine-action="duplicate"]').click();
            await expect(page.locator('.routine-card', { hasText: 'Study Flow (Copy)' })).toBeVisible();

            await page.locator('.routine-card', { hasText: 'Study Flow (Copy)' }).locator('[data-routine-action="delete"]').click();
            await expect(page.locator('.routine-card', { hasText: 'Study Flow (Copy)' })).toHaveCount(0);
        });

        test('allows deleting built-in routines without forcing them back on reload, and restores on request', async ({ page }) => {
            await page.click('#routines-btn');
            const countBefore = await page.locator('#routines-grid .routine-card').count();
            expect(countBefore).toBe(5);

            // Delete all 5 built-in routines
            for (let i = 0; i < 5; i++) {
                await page.locator('#routines-grid .routine-card').first().locator('[data-routine-action="delete"]').click();
            }
            await expect(page.locator('#routines-grid .routine-card')).toHaveCount(0);
            await expect(page.locator('#routines-empty-state')).toBeVisible();

            await page.reload();
            await page.waitForLoadState('networkidle');
            await page.click('#routines-btn');
            await expect(page.locator('#routines-grid .routine-card')).toHaveCount(0);

            // User can restore built-in examples explicitly
            await page.click('#restore-builtin-routines-btn');
            await expect(page.locator('#routines-grid .routine-card')).toHaveCount(5);
        });
    });

    test.describe('Execution, Controls & Step Types', () => {
        test('executes countdown, stopwatch, manual, and breathing steps end-to-end with completion screen', async ({ page }) => {
            // Create a fast routine with 2s countdown, stopwatch, manual, and 2s breathing
            await page.evaluate(() => {
                addRoutine({
                    name: 'E2E Flow',
                    icon: '⚡',
                    category: 'health',
                    steps: [
                        { name: 'Quick Breath', type: 'breath', category: 'health', durationSeconds: 2, config: { breathSession: 'micro' } },
                        { name: 'Free Stretch', type: 'stopwatch', category: 'sport', durationSeconds: 0 },
                        { name: 'Drink Water', type: 'manual', category: 'utility', durationSeconds: 0, preparationInstructions: 'Drink a glass of water.' },
                        { name: 'Mini Focus', type: 'countdown', category: 'focus', durationSeconds: 2 }
                    ]
                });
            });

            await page.click('#routines-btn');
            const card = page.locator('.routine-card', { hasText: 'E2E Flow' });
            await card.locator('[data-routine-action="launch"]').click();

            // Step 1: Breathing (auto-expires after ~2s -> auto-advances to Stopwatch)
            await expect(page.locator('#routines-execution-view')).toBeVisible();
            await expect(page.locator('#routine-exec-name')).toHaveText('E2E Flow');
            await expect(page.locator('#routine-exec-step-counter')).toHaveText('Step 1 of 4');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Quick Breath');
            await expect(page.locator('#routine-exec-guidance')).toContainText(/Inhale|Hold|Exhale/);

            // Pause and Resume
            await page.click('#routine-pause-resume-btn');
            await expect(page.locator('#routine-exec-status')).toHaveText('Paused');
            await page.click('#routine-pause-resume-btn');
            await expect(page.locator('#routine-exec-status')).toHaveText('Running');

            // Wait for 2s breathing step to auto-complete and advance to Step 2 (Stopwatch)
            await expect(page.locator('#routine-exec-step-counter')).toHaveText('Step 2 of 4', { timeout: 5000 });
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Free Stretch');

            // Wait 1.2s so stopwatch ticks > 00:00, then click Finish Step
            await page.waitForTimeout(1200);
            await expect(page.locator('#routine-exec-timer')).not.toHaveText('00:00');
            await page.click('#routine-finish-stopwatch-btn');

            // Step 3: Manual step
            await expect(page.locator('#routine-exec-step-counter')).toHaveText('Step 3 of 4');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Drink Water');
            await expect(page.locator('#routines-execution-view')).toContainText('Drink a glass of water.');
            await page.click('#routine-complete-step-btn');

            // Step 4: Countdown (2s) -> completes routine
            await expect(page.locator('#routine-exec-step-counter')).toHaveText('Step 4 of 4');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Mini Focus');
            await expect(page.locator('#routines-completion-view')).toBeVisible({ timeout: 5000 });
            await expect(page.locator('.routine-completion-title')).toHaveText('E2E Flow');
            await expect(page.locator('.routine-completion-stats')).toContainText('4 / 4');
            await expect(page.locator('.routine-completion-stats')).toContainText('0');
        });

        test('supports skip, restart, previous step, manual confirmation mode, and stop confirmation', async ({ page }) => {
            await page.evaluate(() => {
                routineSettings.autoAdvance = false;
                saveRoutineSettings();
                addRoutine({
                    name: 'Confirm Flow',
                    category: 'focus',
                    steps: [
                        { name: 'Step One', type: 'countdown', category: 'focus', durationSeconds: 2, skippable: true },
                        { name: 'Step Two', type: 'countdown', category: 'focus', durationSeconds: 60, skippable: false },
                        { name: 'Step Three', type: 'countdown', category: 'focus', durationSeconds: 60, skippable: true }
                    ]
                });
            });

            await page.click('#routines-btn');
            await page.locator('.routine-card', { hasText: 'Confirm Flow' }).locator('[data-routine-action="launch"]').click();

            // Step 1 expires after 2s and waits for user confirmation (autoAdvance = false)
            await expect(page.locator('#routine-exec-status')).toHaveText('Waiting for Confirmation', { timeout: 5000 });
            await expect(page.locator('#routine-confirm-next-btn')).toBeVisible();
            await page.click('#routine-confirm-next-btn');

            // Step 2: not skippable -> Skip button hidden; Previous step available
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Step Two');
            await expect(page.locator('#routine-skip-step-btn')).toHaveCount(0);

            // Restart Step 2 resets timer back to 01:00
            await page.waitForTimeout(1100);
            await page.click('#routine-restart-step-btn');
            await expect(page.locator('#routine-exec-timer')).toHaveText('01:00');

            // Previous step goes back to Step 1
            await page.click('#routine-prev-step-btn');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Step One');

            // Skip Step 1 -> back to Step 2
            await page.click('#routine-skip-step-btn');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Step Two');

            // Stop confirmation dialog prevents accidental interruption
            await page.click('#routine-stop-btn');
            await expect(page.locator('#routine-stop-confirm')).toBeVisible();
            await page.click('#routine-cancel-stop-btn');
            await expect(page.locator('#routine-stop-confirm')).toHaveCount(0);
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Step Two');

            // Confirm stop -> returns to library
            await page.click('#routine-stop-btn');
            await page.click('#routine-confirm-stop-btn');
            await expect(page.locator('#routines-library-view')).toBeVisible();
        });
    });

    test.describe('Timer Engine, Independent Timers & Active Timers Dashboard', () => {
        test('runs routine alongside independent timers without interference and integrates with Active Timers', async ({ page }) => {
            // Start an independent Focus timer AND an independent Kitchen multi-timer
            await page.click('#start-btn');
            await page.waitForTimeout(1100);
            const focusTimeBefore = await page.locator('#time-display').innerText();
            expect(focusTimeBefore).not.toBe('25:00');

            await page.evaluate(() => {
                createTimer(180, 'Pasta');
                toggleMultiTimer(multiTimers[0].id);
                addRoutine({
                    name: 'Parallel Routine',
                    icon: '🚀',
                    category: 'sport',
                    steps: [
                        { name: 'Sprint', type: 'countdown', category: 'sport', durationSeconds: 90 },
                        { name: 'Cool', type: 'countdown', category: 'health', durationSeconds: 60 }
                    ]
                });
            });

            await page.click('#routines-btn');
            await page.locator('.routine-card', { hasText: 'Parallel Routine' }).locator('[data-routine-action="launch"]').click();

            // Verify routine uses unified timer engine (getAllRunningTimers includes routine + independent Focus timer)
            const runningState = await page.evaluate(() => {
                const running = getAllRunningTimers();
                return {
                    count: running.length,
                    hasRoutineTimer: running.some(t => t.isRoutineTimer),
                    hasFocusTimer: running.some(t => !t.isRoutineTimer && t.category === 'focus')
                };
            });
            expect(runningState.count).toBe(2);
            expect(runningState.hasRoutineTimer).toBe(true);
            expect(runningState.hasFocusTimer).toBe(true);

            // Open Active Timers Dashboard -> only active routine step appears (NOT future step 'Cool')
            await page.click('#active-timers-btn');
            await expect(page.locator('.active-timer-card')).toHaveCount(3);
            const routineCard = page.locator('.active-timer-card.is-routine-card');
            await expect(routineCard).toHaveCount(1);
            await expect(routineCard).toContainText('Parallel Routine');
            await expect(routineCard).toContainText('Step 1/2');
            await expect(routineCard).toContainText('Sprint');
            await expect(page.locator('#active-timers-list')).not.toContainText('Cool');

            // Navigate to Focus category -> independent Focus timer kept running & background banner points to routine
            await page.click('button[data-category="focus"]');
            await expect(page.locator('#start-btn')).toHaveText('Pause');
            await expect(page.locator('#active-timer-banner')).toBeVisible();

            // Return from Active Timers directly into Routine Execution View
            await page.click('#active-timers-btn');
            await routineCard.locator('[data-timer-action="open"]').click();
            await expect(page.locator('#routines-execution-view')).toBeVisible();
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Sprint');

            // Skipping routine step does NOT disturb independent Focus or Kitchen timers
            await page.click('#routine-skip-step-btn');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Cool');

            const independentStillRunning = await page.evaluate(() => ({
                focusRunning: Boolean(categoryTimers.focus[0].run),
                kitchenRunning: Boolean(multiTimers[0].isRunning)
            }));
            expect(independentStillRunning.focusRunning).toBe(true);
            expect(independentStillRunning.kitchenRunning).toBe(true);
        });

        test('recovers active routine after page reload and handles inactivity/expired steps accurately', async ({ page }) => {
            await page.evaluate(() => {
                addRoutine({
                    id: 'routine-reload-test',
                    name: 'Reload Recovery',
                    category: 'utility',
                    steps: [
                        { name: 'Step A', type: 'countdown', category: 'utility', durationSeconds: 60 },
                        { name: 'Step B', type: 'countdown', category: 'utility', durationSeconds: 60 }
                    ]
                });
            });

            await page.click('#routines-btn');
            await page.locator('.routine-card', { hasText: 'Reload Recovery' }).locator('[data-routine-action="launch"]').click();
            await page.waitForTimeout(1200);

            // Simulate editing & deleting the routine from library while it executes
            await page.evaluate(() => {
                deleteRoutine('routine-reload-test');
            });

            // Reload page -> active routine survives via routineSnapshot!
            await page.reload();
            await page.waitForLoadState('networkidle');
            await freezeAnimations(page);

            await expect(page.locator('#routines-execution-view')).toBeVisible();
            await expect(page.locator('#routine-exec-name')).toHaveText('Reload Recovery');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Step A');
            const timerText = await page.locator('#routine-exec-timer').innerText();
            expect(timerText).not.toBe('01:00');

            // Simulate browser inactivity where Step A expired 10s ago -> reload advances into Step B with ~50s left
            await page.evaluate(() => {
                const raw = JSON.parse(localStorage.getItem('pomodoroActiveRoutine'));
                const now = Date.now();
                raw.stepStartTime = now - 70000;
                raw.timer.run.expectedEndTime = now - 10000;
                localStorage.setItem('pomodoroActiveRoutine', JSON.stringify(raw));
            });

            await page.reload();
            await page.waitForLoadState('networkidle');
            await freezeAnimations(page);

            await expect(page.locator('#routines-execution-view')).toBeVisible();
            await expect(page.locator('#routine-exec-step-counter')).toHaveText('Step 2 of 2');
            await expect(page.locator('#routine-exec-step-name')).toHaveText('Step B');
        });
    });

    test.describe('History & Responsive Mobile Layout', () => {
        test('records completed and interrupted routines without duplicates even after routine deletion', async ({ page }) => {
            await page.evaluate(() => {
                addRoutine({
                    id: 'hist-routine',
                    name: 'History Test Routine',
                    category: 'focus',
                    steps: [
                        { name: 'Task 1', type: 'manual', category: 'focus', durationSeconds: 0 },
                        { name: 'Task 2', type: 'manual', category: 'focus', durationSeconds: 0 }
                    ]
                });
            });

            // Complete routine
            await page.click('#routines-btn');
            await page.locator('.routine-card', { hasText: 'History Test Routine' }).locator('[data-routine-action="launch"]').click();
            await page.click('#routine-complete-step-btn');
            await page.click('#routine-complete-step-btn');
            await expect(page.locator('#routines-completion-view')).toBeVisible();

            // Delete original routine and reload -> history must remain intact and not duplicate
            await page.evaluate(() => deleteRoutine('hist-routine'));
            await page.reload();
            await page.waitForLoadState('networkidle');

            await page.click('#history-btn');
            await expect(page.locator('#history-list .history-item')).toHaveCount(1);
            await expect(page.locator('#history-list')).toContainText('Routine: History Test Routine');
            await expect(page.locator('#history-list')).toContainText('2/2 steps');
        });

        test('works cleanly on mobile viewport without horizontal overflow', async ({ page }) => {
            await page.setViewportSize({ width: 390, height: 844 });
            await expect(page.locator('#mobile-routines-btn')).toBeVisible();
            await page.click('#mobile-routines-btn');

            await expect(page.locator('#routines-dashboard')).toBeVisible();
            await expect(page.locator('#routines-grid .routine-card').first()).toBeVisible();

            // Launch Morning Reset on mobile
            await page.locator('.routine-card', { hasText: 'Morning Reset' }).locator('[data-routine-action="launch"]').click();
            await expect(page.locator('#routines-execution-view')).toBeVisible();
            await expect(page.locator('#routine-pause-resume-btn')).toBeVisible();

            const hasOverflow = await page.evaluate(() => {
                return document.documentElement.scrollWidth > window.innerWidth + 2;
            });
            expect(hasOverflow).toBe(false);
        });
    });
});
