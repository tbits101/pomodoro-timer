const { test, expect } = require('@playwright/test');

test.describe('Central Timer Experience', () => {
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

    test('should use a distinct default visualisation per category', async ({ page }) => {
        const expected = {
            focus: 'circular',
            health: 'hourglass',
            sport: 'segments',
            kitchen: 'digital',
            utility: 'circular',
            family: 'horizontal'
        };

        for (const [category, visualisation] of Object.entries(expected)) {
            await page.click(`button[data-category="${category}"]`, { force: true });
            await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-visualisation', visualisation);
        }
    });

    test('should switch visualisation without altering timer state', async ({ page }) => {
        const before = await page.locator('#time-display').innerText();

        await page.click('#customize-timer-btn');
        await expect(page.locator('[data-tab-panel="appearance"]')).toBeVisible();
        await expect(page.locator('.viz-style-option')).toHaveCount(8);

        await page.click('.viz-style-option[data-viz-id="analog"]');
        await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-visualisation', 'analog');
        await expect(page.locator('#time-display')).toHaveText(before);

        await page.click('.viz-style-option[data-viz-id="segments"]');
        await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-visualisation', 'segments');
        await expect(page.locator('#viz-segments-svg path')).toHaveCount(12);
        await expect(page.locator('#time-display')).toHaveText(before);

        await page.click('#close-settings-x');
        await expect(page.locator('#time-display')).toHaveText(before);
    });

    test('should toggle independent time information chips', async ({ page }) => {
        const chips = page.locator('#time-info-bar .time-info-chip');
        const initial = await chips.count();
        expect(initial).toBeGreaterThan(0);
        await expect(page.locator('#time-info-bar [data-info-id="info-elapsed-time"]')).toHaveCount(0);

        await page.click('#customize-timer-btn');
        await page.click('.settings-tab-btn[data-tab="time-info"]');
        await page.click('#info-elapsed-toggle + .slider');

        await expect(page.locator('#time-info-bar [data-info-id="info-elapsed-time"]')).toHaveCount(1);

        await page.click('#info-remaining-toggle + .slider');
        await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-show-remaining', 'false');
    });

    test('should render a session timeline for focus routines', async ({ page }) => {
        await expect(page.locator('#session-timeline')).toBeVisible();
        const steps = page.locator('#session-timeline .timeline-step');
        expect(await steps.count()).toBeGreaterThan(2);
        await expect(page.locator('#session-timeline .timeline-step.current')).toHaveCount(1);
    });

    test('should enter and exit fullscreen focus mode', async ({ page }) => {
        await page.click('#fullscreen-btn');
        await expect(page.locator('body')).toHaveClass(/fullscreen-focus/);
        await expect(page.locator('#fullscreen-topbar')).toBeVisible();

        await page.click('#exit-fullscreen-btn');
        await expect(page.locator('body')).not.toHaveClass(/fullscreen-focus/);
        await expect(page.locator('#fullscreen-topbar')).toBeHidden();
    });

    test('should persist a category-specific visualisation across reloads', async ({ page }) => {
        await page.click('button[data-category="sport"]', { force: true });
        await page.click('#customize-timer-btn');
        await page.click('.viz-style-option[data-viz-id="pie"]');
        await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-visualisation', 'pie');

        await page.reload();
        await page.waitForLoadState('networkidle');
        await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-visualisation', 'pie');

        await page.click('button[data-category="focus"]', { force: true });
        await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-visualisation', 'circular');
    });

    test('should apply size, animation and surface display options', async ({ page }) => {
        const shell = page.locator('#timer-visual-shell');
        await page.click('#customize-timer-btn');

        await page.selectOption('#timer-size-select', 'large');
        await expect(shell).toHaveAttribute('data-size', 'large');

        await page.selectOption('#timer-animation-select', 'none');
        await expect(shell).toHaveAttribute('data-animation', 'none');

        await page.selectOption('#timer-appearance-select', 'solid');
        await expect(shell).toHaveAttribute('data-appearance', 'solid');

        await page.selectOption('#progress-direction-select', 'elapsed');
        expect(await page.evaluate(() => displayPrefs.progressDirection)).toBe('elapsed');

        await page.click('#close-settings-x');
        await page.reload();
        await page.waitForLoadState('networkidle');
        await expect(shell).toHaveAttribute('data-size', 'large');
        await expect(shell).toHaveAttribute('data-animation', 'none');
        await expect(shell).toHaveAttribute('data-appearance', 'solid');
    });

    test('should update the segmented visual when segment count changes', async ({ page }) => {
        await page.click('#customize-timer-btn');
        await page.click('.viz-style-option[data-viz-id="segments"]');
        await page.selectOption('#segment-count-select', '24');
        await expect(page.locator('#viz-segments-svg path')).toHaveCount(24);
    });

    test('should show the completion experience when auto-start is disabled', async ({ page }) => {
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

        await page.locator('#time-display').click();
        await page.locator('.timer-input').fill('0:02');
        await page.keyboard.press('Enter');
        await page.click('#start-btn', { force: true });

        await expect(page.locator('#completion-banner')).toBeVisible({ timeout: 8000 });
        await expect(page.locator('#completion-title')).toContainText(/complete/i);
        await expect(page.locator('#completion-actions button')).not.toHaveCount(0);
        await expect(page.locator('#timer-status-badge')).toHaveText('Completed');
    });

    test('should announce a long break at the routine boundary', async ({ page }) => {
        await page.evaluate(() => {
            localStorage.setItem('pomodoroSessionSettings', JSON.stringify({
                autoStartBreaks: false,
                autoStartWork: false,
                longBreakInterval: 4,
                focusCount: 3,
                flowtimeRatio: 5
            }));
        });
        await page.reload();
        await page.waitForLoadState('networkidle');

        await page.locator('#time-display').click();
        await page.locator('.timer-input').fill('0:02');
        await page.keyboard.press('Enter');
        await page.click('#start-btn', { force: true });

        await expect(page.locator('#completion-banner')).toBeVisible({ timeout: 8000 });
        await expect(page.locator('#completion-subtitle')).toContainText('Long Break');
        await expect(page.locator('#completion-actions button').first()).toContainText('Long Break');
    });

    test('should keep radial visualisations centered on mobile viewports', async ({ page }) => {
        await page.setViewportSize({ width: 375, height: 812 });

        // Sport defaults to radial segments
        await page.click('button[data-category="sport"]', { force: true });
        await expect(page.locator('#timer-visual-shell')).toHaveAttribute('data-visualisation', 'segments');

        const segMetrics = await page.evaluate(() => {
            const container = document.querySelector('.timer-container').getBoundingClientRect();
            const svg = document.querySelector('#viz-segments-svg').getBoundingClientRect();
            return {
                cw: container.width,
                ch: container.height,
                sw: svg.width,
                sh: svg.height,
                dx: Math.abs((svg.left + svg.width / 2) - (container.left + container.width / 2)),
                dy: Math.abs((svg.top + svg.height / 2) - (container.top + container.height / 2))
            };
        });

        expect(segMetrics.sw).toBeCloseTo(segMetrics.cw, 1);
        expect(segMetrics.sh).toBeCloseTo(segMetrics.ch, 1);
        expect(segMetrics.dx).toBeLessThan(1.5);
        expect(segMetrics.dy).toBeLessThan(1.5);
    });
});
