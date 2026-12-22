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

async function createRoutine(page, payload) {
    return page.evaluate((routine) => {
        const result = addRoutine({
            category: 'utility',
            ...routine,
            steps: routine.steps.map(step => ({
                category: 'utility',
                sound: false,
                notification: false,
                ...step
            }))
        });
        renderRoutinesList();
        return result;
    }, payload);
}

async function openRoutines(page) {
    const modal = page.locator('#routines-modal');
    if (await modal.evaluate(el => el.classList.contains('open'))) return;
    const mobileBtn = page.locator('#mobile-routines-btn');
    if (await mobileBtn.isVisible()) {
        await mobileBtn.click();
    } else {
        await page.click('#routines-btn');
    }
    await expect(modal).toHaveClass(/open/);
}

async function startRoutineCard(page, name) {
    const play = page.locator('.routine-card', { hasText: name }).locator('.routine-card-play');
    await play.click();
    await expect(page.locator('#routines-execution-panel')).toBeVisible();
}

test.describe('Reusable Routines', () => {
    test.beforeEach(async ({ page }) => {
        await page.goto('/');
        await freezeAnimations(page);
        await page.evaluate(() => localStorage.clear());
        await page.reload();
        await freezeAnimations(page);
    });

    test('library shows examples and supports search, category and favourites filters', async ({ page }) => {
        await openRoutines(page);
        const cards = page.locator('#routines-list .routine-card');
        await expect(cards).toHaveCount(5);
        await expect(page.locator('#routines-list')).toContainText('Morning Reset');
        await expect(page.locator('#routines-list')).toContainText('Deep Work Session');

        await page.fill('#routines-search', 'deep');
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toContainText('Deep Work Session');

        await page.fill('#routines-search', '');
        await page.selectOption('#routines-category-filter', 'kitchen');
        await expect(cards).toHaveCount(1);
        await expect(cards.first()).toContainText('Cooking Dinner');

        await page.selectOption('#routines-category-filter', 'all');
        const firstCard = cards.first();
        await firstCard.locator('.routine-card-fav').click();
        await page.locator('label[for="routines-favorites-toggle"]').click();
        await expect(page.locator('#routines-favorites-toggle')).toBeChecked();
        await expect(cards).toHaveCount(1);
        await expect(cards.first().locator('.routine-card-fav')).toHaveText('♥');

        await page.locator('label[for="routines-favorites-toggle"]').click();
        await expect(page.locator('#routines-favorites-toggle')).not.toBeChecked();
        page.once('dialog', dialog => dialog.accept());
        await cardByName(page, 'Cooking Dinner').locator('.routine-card-delete').click();
        await expect(cards).toHaveCount(4);

        await page.reload();
        await openRoutines(page);
        await expect(cards).toHaveCount(4);
        await expect(page.locator('#routines-list')).not.toContainText('Cooking Dinner');
    });

    test('creates, validates, edits, duplicates and deletes a routine in the editor', async ({ page }) => {
        await openRoutines(page);
        await page.click('#routines-new-btn');
        await expect(page.locator('#routines-editor-panel')).toBeVisible();

        await page.click('#routine-save-btn');
        await expect(page.locator('#routine-editor-errors')).toBeVisible();
        await expect(page.locator('#routine-editor-errors')).toContainText('Routine name is required');

        await page.fill('#routine-name-input', 'Studio Session');
        await page.fill('#routine-description-input', 'Warm up then record');
        await page.fill('#routine-icon-input', '🎙️');
        await page.selectOption('#routine-category-input', 'sport');

        const firstStep = page.locator('.routine-step-card').first();
        await firstStep.locator('[data-step-field="name"]').fill('Warm Up');
        await firstStep.locator('[data-step-field="duration"]').fill('0.05');
        await firstStep.locator('[data-step-field="description"]').fill('Light movement');
        await firstStep.locator('.routine-step-more summary').click();
        await firstStep.locator('[data-step-field="preparationInstructions"]').fill('Stand up and breathe');
        await firstStep.locator('[data-step-field="skippable"]').uncheck();

        await page.click('#routine-add-step-btn');
        await expect(page.locator('.routine-step-card')).toHaveCount(2);
        const secondStep = page.locator('.routine-step-card').nth(1);
        await secondStep.locator('[data-step-field="name"]').fill('Record');
        await secondStep.locator('[data-step-field="type"]').selectOption('manual');
        await secondStep.locator('[data-step-field="description"]').fill('Record the take');
        await secondStep.locator('[data-step-field="transitionBehaviour"]').selectOption('confirm');
        await expect(secondStep.locator('[data-step-field="duration"]')).toBeDisabled();
        await expect(page.locator('#routine-editor-summary')).toContainText('1 open-ended');

        await page.click('#routine-save-btn');
        await expect(page.locator('#routines-library-panel')).toBeVisible();
        const savedCard = cardByName(page, 'Studio Session');
        await expect(savedCard).toBeVisible();
        await expect(savedCard).toContainText('2 steps');
        await expect(savedCard).toContainText('Sport');

        await savedCard.locator('.routine-card-edit').click();
        await page.fill('#routine-name-input', 'Studio Session v2');
        await page.click('#routine-save-btn');
        await expect(cardByName(page, 'Studio Session v2')).toBeVisible();

        const card = cardByName(page, 'Studio Session v2');
        await card.locator('.routine-card-duplicate').click();
        await expect(cardByName(page, 'Studio Session v2 (Copy)')).toBeVisible();

        page.once('dialog', dialog => dialog.accept());
        await cardByName(page, 'Studio Session v2 (Copy)').locator('.routine-card-delete').click();
        await expect(cardByName(page, 'Studio Session v2 (Copy)')).toHaveCount(0);

        await page.reload();
        await openRoutines(page);
        await expect(cardByName(page, 'Studio Session v2')).toBeVisible();
        await cardByName(page, 'Studio Session v2').locator('.routine-card-edit').click();
        await expect(page.locator('[data-step-field="name"]').first()).toHaveValue('Warm Up');
        await page.click('#routine-cancel-btn');
        await expect(page.locator('#routines-library-panel')).toBeVisible();
    });

    test('launches a routine and supports pause, resume, skip, previous, restart and confirmed stop', async ({ page }) => {
        await createRoutine(page, {
            name: 'Control Flow',
            steps: [
                { name: 'Step One', type: 'countdown', durationSeconds: 30, transitionBehaviour: 'auto' },
                { name: 'Step Two', type: 'manual', transitionBehaviour: 'confirm' }
            ]
        });
        await openRoutines(page);
        await startRoutineCard(page, 'Control Flow');

        await expect(page.locator('#exec-routine-name')).toHaveText('Control Flow');
        await expect(page.locator('#exec-step-number')).toHaveText('1 / 2');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Step One');
        await expect(page.locator('#exec-status-badge')).toHaveText('Running');
        await expect(page.locator('#exec-next-step-name')).toHaveText('Step Two');
        await expect(page.locator('#exec-estimated-remaining')).toContainText('Estimated remaining');
        await expect(page.locator('#exec-estimated-remaining')).toContainText('open-ended');

        await page.click('#exec-toggle-btn');
        await expect(page.locator('#exec-status-badge')).toHaveText('Paused');
        await expect(page.locator('#exec-toggle-btn')).toHaveText('Resume');
        await page.click('#exec-toggle-btn');
        await expect(page.locator('#exec-status-badge')).toHaveText('Running');

        await page.click('#exec-skip-btn');
        await expect(page.locator('#exec-step-number')).toHaveText('2 / 2');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Step Two');
        await expect(page.locator('#exec-prev-btn')).toBeEnabled();
        await expect(page.locator('#exec-complete-btn')).toHaveText('Complete Step');
        await expect(page.locator('#exec-next-step')).toBeHidden();

        await page.click('#exec-prev-btn');
        await expect(page.locator('#exec-step-number')).toHaveText('1 / 2');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Step One');

        await page.click('#exec-restart-btn');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Step One');
        await expect(page.locator('#exec-step-timer-display')).toHaveText(/^00:(29|30)$/);

        page.once('dialog', dialog => dialog.dismiss());
        await page.click('#exec-stop-btn');
        await expect(page.locator('#routines-execution-panel')).toBeVisible();

        page.once('dialog', dialog => dialog.accept());
        await page.click('#exec-stop-btn');
        await expect(page.locator('#routines-library-panel')).toBeVisible();
        await expect(page.locator('#routines-nav-dot')).toHaveClass(/hidden/);

        const history = await page.evaluate(() => JSON.parse(localStorage.getItem('pomodoroHistory') || '[]'));
        expect(history.filter(entry => entry.type === 'routine')).toHaveLength(1);
        expect(history[0].status).toBe('interrupted');
        expect(history[0].steps.some(step => step.status === 'interrupted')).toBe(true);
    });

    test('waits for confirmation, completes manual steps and records one history entry with step details', async ({ page }) => {
        await createRoutine(page, {
            name: 'Confirm Flow',
            steps: [
                { name: 'Prepare', type: 'manual', transitionBehaviour: 'confirm' },
                { name: 'Finish', type: 'manual', transitionBehaviour: 'auto' }
            ]
        });
        await openRoutines(page);
        await startRoutineCard(page, 'Confirm Flow');

        await page.click('#exec-complete-btn');
        await expect(page.locator('#exec-status-badge')).toHaveText('Step complete');
        await expect(page.locator('#exec-transition-notice')).toBeVisible();
        await expect(page.locator('#exec-transition-notice')).toContainText('Finish');
        await expect(page.locator('#exec-complete-btn')).toHaveText('Continue');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Prepare');

        await page.click('#exec-complete-btn');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Finish');
        await expect(page.locator('#exec-step-number')).toHaveText('2 / 2');

        await page.click('#exec-complete-btn');
        await expect(page.locator('#exec-complete-message')).toBeVisible();
        await expect(page.locator('#exec-complete-stats')).toContainText('2');
        await expect(page.locator('#exec-status-badge')).toHaveText('Completed');

        const stored = await page.evaluate(() => ({
            active: localStorage.getItem('pomodoroActiveRoutine'),
            history: JSON.parse(localStorage.getItem('pomodoroHistory') || '[]'),
            recent: JSON.parse(localStorage.getItem('pomodoroRecentCompletions') || '[]')
        }));
        expect(stored.active).toBeNull();
        expect(stored.history.filter(entry => entry.type === 'routine')).toHaveLength(1);
        expect(stored.history[0].steps.map(step => step.name)).toEqual(['Prepare', 'Finish']);
        expect(stored.history[0].steps.every(step => step.status === 'completed')).toBe(true);
        expect(stored.recent.filter(entry => entry.source === 'routine')).toHaveLength(1);

        await page.click('#close-routines-btn');
        await page.click('#history-btn');
        const historyItem = page.locator('.history-item.routine-history-item');
        await expect(historyItem).toHaveCount(1);
        await expect(historyItem.locator('.history-task')).toHaveText('Routine: Confirm Flow');
        await historyItem.locator('.history-routine-steps summary').click();
        await expect(historyItem.locator('.history-routine-step')).toHaveCount(2);
        await expect(historyItem).toContainText('Prepare');
        await expect(historyItem).toContainText('Finish');

        // Deleting the library routine must not remove its historical execution details.
        await page.click('#close-history-btn');
        await openRoutines(page);
        page.once('dialog', dialog => dialog.accept());
        await cardByName(page, 'Confirm Flow').locator('.routine-card-delete').click();
        await expect(cardByName(page, 'Confirm Flow')).toHaveCount(0);
        await page.click('#close-routines-btn');

        await page.reload();
        await page.click('#history-btn');
        await expect(page.locator('.history-item.routine-history-item')).toHaveCount(1);
        await page.locator('.history-item.routine-history-item .history-routine-steps summary').click();
        await expect(page.locator('.history-item.routine-history-item')).toContainText('Prepare');
        await expect(page.locator('.history-item.routine-history-item')).toContainText('Finish');
    });

    test('keeps a running routine isolated from independent timers and surfaces it in Active Timers', async ({ page }) => {
        await createRoutine(page, {
            name: 'Parallel Routine',
            steps: [
                { name: 'Routine Manual Step', type: 'manual', category: 'utility' }
            ]
        });

        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        await page.waitForTimeout(1100);

        await openRoutines(page);
        await startRoutineCard(page, 'Parallel Routine');
        await page.click('#close-routines-btn');
        await page.click('#active-timers-btn');

        const routineCard = page.locator('.active-timer-card[data-source="routine"]');
        const mainCard = page.locator('.active-timer-card[data-source="main"]');
        await expect(routineCard).toHaveCount(1);
        await expect(mainCard).toHaveCount(1);
        await expect(routineCard.locator('.active-timer-name')).toHaveText('Routine Manual Step');
        await expect(routineCard.locator('.active-timer-routine-name')).toHaveText('Parallel Routine');
        await expect(routineCard.locator('.active-timer-routine-step')).toContainText('Step 1 of 1');
        await expect(mainCard).toContainText('Running');

        const isolation = await page.evaluate(() => ({
            categoryTimers: Object.values(categoryTimers).flat().length,
            hasRoutineInCategoryTimers: Object.values(categoryTimers).flat().some(timer => timer.isRoutineTimer),
            focusRunning: Boolean(categoryTimers.focus[0].run),
            activeRoutineTimer: Boolean(routineStepTimer && routineStepTimer.isRoutineTimer),
            activeRoutineId: activeRoutine?.executionId,
            routineStoredSeparately: Boolean(localStorage.getItem('pomodoroActiveRoutine'))
        }));
        expect(isolation.categoryTimers).toBeGreaterThanOrEqual(6);
        expect(isolation.hasRoutineInCategoryTimers).toBe(false);
        expect(isolation.focusRunning).toBe(true);
        expect(isolation.activeRoutineTimer).toBe(true);
        expect(isolation.routineStoredSeparately).toBe(true);

        await routineCard.locator('.timer-toggle-btn').click();
        await expect(page.locator('.active-timer-card[data-source="routine"] .active-timer-status')).toContainText('Paused');
        await expect(page.locator('.active-timer-card[data-source="main"] .active-timer-status')).toContainText('Running');

        await page.locator('.active-timer-card[data-source="routine"] .timer-toggle-btn').click();
        await expect(page.locator('.active-timer-card[data-source="routine"] .active-timer-status')).toContainText('Running');

        await page.locator('.active-timer-card[data-source="routine"] .timer-open-btn').click();
        await expect(page.locator('#routines-modal')).toHaveClass(/open/);
        await expect(page.locator('#routines-execution-panel')).toBeVisible();
        await expect(page.locator('#exec-current-step-name')).toHaveText('Routine Manual Step');

        await page.click('#exec-complete-btn');
        await expect(page.locator('#exec-complete-message')).toBeVisible();
        await page.click('#close-routines-btn');

        await expect(page.locator('.active-timer-card[data-source="routine"]')).toHaveCount(0);
        await expect(page.locator('.active-timer-card[data-source="main"]')).toHaveCount(1);
        await expect(page.locator('.active-timer-card[data-source="main"] .active-timer-status')).toContainText('Running');
        await expect(page.locator('.category-timer-tab')).toHaveCount(1);
        await expect(page.locator('.category-timer-tab.running')).toHaveCount(1);

        const after = await page.evaluate(() => ({
            focusRunning: Boolean(categoryTimers.focus[0].run),
            routineHistory: JSON.parse(localStorage.getItem('pomodoroHistory') || '[]').filter(entry => entry.type === 'routine').length,
            routineTitle: JSON.parse(localStorage.getItem('pomodoroHistory') || '[]')[0].task
        }));
        expect(after.focusRunning).toBe(true);
        expect(after.routineHistory).toBe(1);
        expect(after.routineTitle).toBe('Routine: Parallel Routine');
    });

    test('uses the snapshot after library deletion and persists an active paused routine across reload', async ({ page }) => {
        await createRoutine(page, {
            name: 'Snapshot Routine',
            description: 'Original description',
            steps: [
                { name: 'Snapshot Step', type: 'manual', description: 'Original step' }
            ]
        });
        await openRoutines(page);
        await startRoutineCard(page, 'Snapshot Routine');

        await page.click('#routines-exec-back');
        await expect(page.locator('#routines-active-banner')).toBeVisible();
        await expect(page.locator('#routines-active-banner')).toContainText('Snapshot Routine');
        page.once('dialog', dialog => dialog.accept());
        await cardByName(page, 'Snapshot Routine').locator('.routine-card-delete').click();
        await expect(cardByName(page, 'Snapshot Routine')).toHaveCount(0);
        await expect(page.locator('#routines-nav-dot')).not.toHaveClass(/hidden/);

        await page.click('#routines-open-active-btn');
        await expect(page.locator('#exec-routine-name')).toHaveText('Snapshot Routine');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Snapshot Step');
        await expect(page.locator('#exec-current-step-description')).toHaveText('Original step');

        await page.reload();
        await expect(page.locator('#routines-nav-dot')).not.toHaveClass(/hidden/);
        await openRoutines(page);
        await expect(page.locator('#routines-list .routine-card')).toHaveCount(5);
        await expect(page.locator('#routines-list')).not.toContainText('Snapshot Routine');
        await expect(page.locator('#routines-active-banner')).toContainText('Snapshot Routine');
        await page.click('#routines-open-active-btn');
        await expect(page.locator('#exec-routine-name')).toHaveText('Snapshot Routine');
        await page.click('#exec-complete-btn');
        await expect(page.locator('#exec-complete-message')).toBeVisible();

        const history = await page.evaluate(() => JSON.parse(localStorage.getItem('pomodoroHistory') || '[]'));
        expect(history).toHaveLength(1);
        expect(history[0].task).toBe('Routine: Snapshot Routine');
        expect(history[0].steps[0].name).toBe('Snapshot Step');
    });

    test('restores a paused countdown exactly and recovers an expired step on reload', async ({ page }) => {
        await createRoutine(page, {
            name: 'Paused Countdown',
            steps: [
                { name: 'Ten Seconds', type: 'countdown', durationSeconds: 10 }
            ]
        });
        await openRoutines(page);
        await startRoutineCard(page, 'Paused Countdown');
        await page.click('#exec-toggle-btn');
        await expect(page.locator('#exec-status-badge')).toHaveText('Paused');
        const pausedTime = await page.locator('#exec-step-timer-display').innerText();

        await page.reload();
        await openRoutines(page);
        await page.click('#routines-open-active-btn');
        await expect(page.locator('#exec-status-badge')).toHaveText('Paused');
        await expect(page.locator('#exec-step-timer-display')).toHaveText(pausedTime);
        await page.click('#exec-toggle-btn');
        await expect(page.locator('#exec-status-badge')).toHaveText('Running');

        page.once('dialog', dialog => dialog.accept());
        await page.click('#exec-stop-btn');
        await expect(page.locator('#routines-library-panel')).toBeVisible();

        await createRoutine(page, {
            name: 'Expired Recovery',
            steps: [
                { name: 'Short Step', type: 'countdown', durationSeconds: 1, transitionBehaviour: 'auto' },
                { name: 'Follow Up', type: 'manual', transitionBehaviour: 'auto' }
            ]
        });
        await openRoutines(page);
        await startRoutineCard(page, 'Expired Recovery');
        await page.evaluate(() => {
            activeRoutine.stepStartTime = Date.now() - 5000;
            saveRoutineExecutionState();
        });
        await page.reload();
        await openRoutines(page);
        await expect(page.locator('#routines-active-banner')).toContainText('Expired Recovery');
        await page.click('#routines-open-active-btn');
        await expect(page.locator('#exec-step-number')).toHaveText('2 / 2');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Follow Up');
        await expect(page.locator('#exec-status-badge')).toHaveText('Running');

        const stepResultsBefore = await page.evaluate(() => activeRoutine.stepResults.map(step => step.name));
        expect(stepResultsBefore).toEqual(['Short Step']);

        await page.click('#exec-complete-btn');
        await expect(page.locator('#exec-complete-message')).toBeVisible();
        const finalHistory = await page.evaluate(() => JSON.parse(localStorage.getItem('pomodoroHistory') || '[]'));
        expect(finalHistory.filter(entry => entry.type === 'routine' && entry.status === 'completed')).toHaveLength(1);
        expect(finalHistory[0].executionId).toBeTruthy();
        expect(finalHistory[0].steps.map(step => step.name)).toEqual(['Short Step', 'Follow Up']);
    });

    test('runs specialised timer step types through the shared engine without independent timer side effects', async ({ page }) => {
        await createRoutine(page, {
            name: 'Specialised Flow',
            steps: [
                { name: 'Calm Breath', type: 'breath', category: 'health', durationSeconds: 1 },
                { name: 'Sprint Interval', type: 'interval', category: 'sport', durationSeconds: 1 },
                { name: 'Focus Block', type: 'focus', category: 'focus', durationSeconds: 1 },
                { name: 'Open Stretch', type: 'stopwatch', category: 'sport' }
            ]
        });
        await openRoutines(page);
        await startRoutineCard(page, 'Specialised Flow');
        await expect(page.locator('#exec-current-step-name')).toHaveText('Calm Breath');
        await expect(page.locator('#exec-current-step-category')).toHaveText('Health · Breathing');

        await expect(page.locator('#exec-current-step-name')).toHaveText('Sprint Interval', { timeout: 6000 });
        await expect(page.locator('#exec-current-step-name')).toHaveText('Focus Block', { timeout: 6000 });
        await expect(page.locator('#exec-current-step-name')).toHaveText('Open Stretch', { timeout: 6000 });
        await expect(page.locator('#exec-current-step-category')).toHaveText('Sport · Stopwatch');

        await expect(page.locator('#exec-complete-btn')).toHaveText('Finish Step');
        await page.click('#exec-complete-btn');
        await expect(page.locator('#exec-complete-message')).toBeVisible();

        const stored = await page.evaluate(() => ({
            history: JSON.parse(localStorage.getItem('pomodoroHistory') || '[]'),
            focusRunning: Boolean(categoryTimers.focus[0].run)
        }));
        expect(stored.focusRunning).toBe(false);
        expect(stored.history.filter(entry => entry.type === 'routine')).toHaveLength(1);
        expect(stored.history[0].steps.map(step => step.name)).toEqual([
            'Calm Breath', 'Sprint Interval', 'Focus Block', 'Open Stretch'
        ]);
        expect(stored.history[0].steps.map(step => step.type)).toEqual([
            'breath', 'interval', 'focus', 'stopwatch'
        ]);
    });

    test('mobile layout keeps the library, editor and execution controls usable without overflow', async ({ page }) => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.reload();
        await freezeAnimations(page);

        await expect(page.locator('#mobile-routines-btn')).toBeVisible();
        await page.click('#mobile-routines-btn');
        await expect(page.locator('#routines-modal')).toHaveClass(/open/);
        await expect(page.locator('.routine-card').first()).toBeVisible();

        const noOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
        expect(noOverflow).toBe(true);

        await page.click('#routines-new-btn');
        await page.fill('#routine-name-input', 'Mobile Routine');
        const card = page.locator('.routine-step-card').first();
        await card.locator('[data-step-field="name"]').fill('Mobile Step');
        await card.locator('[data-step-field="duration"]').fill('1');
        await expect(page.locator('.routine-step-card')).toBeVisible();

        const modalBox = await page.locator('.routines-modal-wide').boundingBox();
        expect(modalBox.width).toBeLessThanOrEqual(390);
        expect(modalBox.height).toBeLessThanOrEqual(844);
        const editorOverflow = await page.evaluate(() => {
            const modal = document.querySelector('.routines-modal-wide');
            return modal.scrollWidth <= modal.clientWidth + 1;
        });
        expect(editorOverflow).toBe(true);

        await page.click('#routine-save-btn');
        await expect(page.locator('#routines-library-panel')).toBeVisible();
        const cardActions = cardByName(page, 'Mobile Routine').locator('.routine-card-actions');
        await expect(cardActions).toBeVisible();
        await expect(cardByName(page, 'Mobile Routine').locator('.routine-card-play')).toBeVisible();
        await cardByName(page, 'Mobile Routine').locator('.routine-card-play').click();

        await expect(page.locator('#routines-execution-panel')).toBeVisible();
        await expect(page.locator('#exec-current-step-name')).toHaveText('Mobile Step');
        await expect(page.locator('#exec-skip-btn')).toBeVisible();
        await expect(page.locator('#exec-stop-btn')).toBeVisible();
        const execOverflow = await page.evaluate(() => {
            const modal = document.querySelector('.routines-modal-wide');
            return modal.scrollWidth <= modal.clientWidth + 1;
        });
        expect(execOverflow).toBe(true);
    });
});

function cardByName(page, name) {
    return page.locator('#routines-list .routine-card', { hasText: name });
}
