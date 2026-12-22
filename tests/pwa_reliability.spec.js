const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

async function openAudioTab(page) {
    await page.click('#settings-btn');
    await expect(page.locator('#settings-modal')).toHaveClass(/open/);
    await page.click('.settings-tab-btn[data-tab="audio-goals"]');
    await expect(page.locator('[data-tab-panel="audio-goals"]')).toBeVisible();
}

test.describe('PWA Installability & Offline Assets', () => {
    test('has valid manifest and genuine exact-size PNG icons', async () => {
        const root = path.resolve(__dirname, '..');
        const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

        expect(manifest.name).toBeTruthy();
        expect(manifest.start_url).toBe('./');
        expect(manifest.display).toBe('standalone');
        expect(manifest.icons.length).toBeGreaterThanOrEqual(2);

        const pngDims = (buf) => {
            // PNG signature: 89 50 4E 47 0D 0A 1A 0A
            const sig = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
            for (let i = 0; i < sig.length; i++) {
                expect(buf[i]).toBe(sig[i]);
            }
            return {
                width: buf.readUInt32BE(16),
                height: buf.readUInt32BE(20)
            };
        };

        const icon192 = fs.readFileSync(path.join(root, 'icon-192.png'));
        const icon512 = fs.readFileSync(path.join(root, 'icon-512.png'));
        const favicon = fs.readFileSync(path.join(root, 'favicon.png'));

        expect(pngDims(icon192)).toEqual({ width: 192, height: 192 });
        expect(pngDims(icon512)).toEqual({ width: 512, height: 512 });
        expect(pngDims(favicon)).toEqual({ width: 64, height: 64 });
    });

    test('service worker precaches all core local assets and handles notificationclick', async () => {
        const root = path.resolve(__dirname, '..');
        const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');

        for (const asset of [
            './index.html',
            './style.css',
            './script.js',
            './timer-engine.js',
            './timer-presentations.js',
            './version.js',
            './manifest.json',
            './favicon.png',
            './icon-192.png',
            './icon-512.png'
        ]) {
            expect(sw).toContain(asset);
        }
        expect(sw).toContain('notificationclick');
        expect(sw).toContain('clients.claim');
        // Core precache must not fail on external CDN urls
        expect(sw).toContain('OPTIONAL_REMOTE_ASSETS');
    });

    test('shows Install App button on beforeinstallprompt and updates offline pill', async ({ page }) => {
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => window.__mockOnline !== false });
            window.__mockOnline = true;
        });

        await page.goto('/');
        await openAudioTab(page);

        await expect(page.locator('#install-app-btn')).toBeHidden();

        await page.evaluate(() => {
            window.__installPrompted = false;
            const evt = new Event('beforeinstallprompt');
            evt.preventDefault = () => {};
            evt.prompt = () => { window.__installPrompted = true; };
            evt.userChoice = Promise.resolve({ outcome: 'accepted' });
            window.dispatchEvent(evt);
        });

        await expect(page.locator('#pwa-status-badge')).toHaveText('Install ready');
        await expect(page.locator('#install-app-btn')).toBeVisible();

        await page.click('#install-app-btn');
        const prompted = await page.evaluate(() => window.__installPrompted);
        expect(prompted).toBe(true);
        await expect(page.locator('#install-app-btn')).toBeHidden();

        // Offline indicator reacts to offline/online events
        await page.evaluate(() => {
            window.__mockOnline = false;
            window.dispatchEvent(new Event('offline'));
        });
        await expect(page.locator('#offline-indicator')).toBeVisible();
        await page.evaluate(() => {
            window.__mockOnline = true;
            window.dispatchEvent(new Event('online'));
        });
        await expect(page.locator('#offline-indicator')).toBeHidden();
    });

    test('reloads and runs offline once service worker precaches core assets', async ({ page, context }) => {
        await page.goto('/');
        await page.waitForFunction(async () => {
            if (!('serviceWorker' in navigator)) return false;
            await navigator.serviceWorker.ready;
            return Boolean(navigator.serviceWorker.controller);
        }, { timeout: 10000 });

        await context.setOffline(true);
        await page.reload();
        await expect(page.locator('#time-display')).toHaveText('25:00');
        await page.click('#start-btn');
        await expect(page.locator('#start-btn')).toHaveText('Pause');
        await context.setOffline(false);
    });
});

test.describe('Browser Notifications & Background/Offline Audio', () => {
    test('sends notifications via ServiceWorkerRegistration and fires even when muted', async ({ page }) => {
        await page.addInitScript(() => {
            window.__swNotifications = [];
            window.__windowNotifications = [];

            const MockNotification = function (title, options) {
                window.__windowNotifications.push({ title, options });
            };
            MockNotification.permission = 'granted';
            MockNotification.requestPermission = async () => 'granted';
            window.Notification = MockNotification;

            if (navigator.serviceWorker) {
                const fakeReg = {
                    showNotification: async (title, options) => {
                        window.__swNotifications.push({ title, options });
                    },
                    addEventListener: () => {}
                };
                navigator.serviceWorker.getRegistration = async () => fakeReg;
            }
        });

        await page.goto('/');
        await openAudioTab(page);

        await expect(page.locator('#notification-status-badge')).toHaveText('Enabled');
        await page.click('#test-notification-btn');

        await expect.poll(async () => {
            return await page.evaluate(() => window.__swNotifications.length + window.__windowNotifications.length);
        }).toBeGreaterThan(0);

        const first = await page.evaluate(() => window.__swNotifications[0] || window.__windowNotifications[0]);
        expect(first.title).toBe('Focus Timer');
        expect(first.options.body).toContain('Notifications are working');

        // Mute master sound and verify Kitchen Multi-Timer completion still notifies
        const soundToggle = page.locator('#sound-toggle');
        if (await soundToggle.isChecked()) {
            await soundToggle.locator('xpath=..').click();
        }
        await page.click('#close-modal-btn');

        await page.evaluate(() => {
            window.__swNotifications = [];
            window.__windowNotifications = [];
            // Trigger playMultiTimerSound directly to verify muted notifications work
            if (typeof playMultiTimerSound === 'function') {
                playMultiTimerSound('Pasta');
            }
        });

        await expect.poll(async () => {
            return await page.evaluate(() => window.__swNotifications.length + window.__windowNotifications.length);
        }).toBe(1);

        const kitchenAlert = await page.evaluate(() => window.__swNotifications[0] || window.__windowNotifications[0]);
        expect(kitchenAlert.title).toBe('Kitchen Timer');
        expect(kitchenAlert.options.body).toContain('Pasta');
    });

    test('falls back to synthesized Web Audio alarm when external alarm MP3 fails', async ({ page }) => {
        await page.addInitScript(() => {
            window.__oscillatorCount = 0;
            const OrigAudioCtx = window.AudioContext || window.webkitAudioContext;
            if (OrigAudioCtx) {
                const origCreateOsc = OrigAudioCtx.prototype.createOscillator;
                OrigAudioCtx.prototype.createOscillator = function (...args) {
                    window.__oscillatorCount++;
                    return origCreateOsc.apply(this, args);
                };
            }
            HTMLMediaElement.prototype.play = () => Promise.reject(new Error('offline audio blocked'));
        });

        await page.goto('/');
        await openAudioTab(page);
        await page.click('#test-sound-btn');

        await expect.poll(async () => {
            return await page.evaluate(() => window.__oscillatorCount);
        }).toBeGreaterThanOrEqual(3); // 3-note chime fallback
    });
});

test.describe('Screen Wake Lock', () => {
    test('acquires wake lock while running, releases on pause, respects scope, and re-acquires on visible', async ({ page }) => {
        await page.addInitScript(() => {
            window.__wakeLock = { requests: 0, releases: 0, active: false, sentinel: null };
            Object.defineProperty(navigator, 'wakeLock', {
                configurable: true,
                value: {
                    request: async (type) => {
                        if (type !== 'screen') throw new Error('Unsupported type');
                        window.__wakeLock.requests++;
                        window.__wakeLock.active = true;
                        const listeners = [];
                        const sentinel = {
                            released: false,
                            type: 'screen',
                            addEventListener: (ev, cb) => {
                                if (ev === 'release') listeners.push(cb);
                            },
                            release: async () => {
                                if (sentinel.released) return;
                                sentinel.released = true;
                                window.__wakeLock.active = false;
                                window.__wakeLock.releases++;
                                listeners.forEach(cb => cb());
                            }
                        };
                        window.__wakeLock.sentinel = sentinel;
                        return sentinel;
                    }
                }
            });
        });

        await page.goto('/');

        // Starting Focus timer acquires wake lock (default scope: all)
        await page.click('#start-btn');
        await expect.poll(() => page.evaluate(() => window.__wakeLock.active)).toBe(true);
        await expect(page.locator('#wake-lock-indicator')).toBeVisible();

        // Simulate tab hidden -> OS releases wake lock; returning visible re-acquires it
        await page.evaluate(async () => {
            if (window.__wakeLock.sentinel) {
                await window.__wakeLock.sentinel.release();
            }
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
            document.dispatchEvent(new Event('visibilitychange'));
        });
        await expect.poll(() => page.evaluate(() => window.__wakeLock.active)).toBe(true);
        expect(await page.evaluate(() => window.__wakeLock.requests)).toBeGreaterThanOrEqual(2);

        // Switching scope to Sport & Kitchen only releases lock for Focus timer
        await openAudioTab(page);
        await page.selectOption('#wake-lock-scope-select', 'sport-kitchen');
        await expect.poll(() => page.evaluate(() => window.__wakeLock.active)).toBe(false);
        await expect(page.locator('#wake-lock-indicator')).toBeHidden();
        await page.click('#close-modal-btn');

        // Starting a Sport timer acquires the lock even under Sport & Kitchen scope
        await page.click('button[data-category="sport"]', { force: true });
        await page.click('#start-btn');
        await expect.poll(() => page.evaluate(() => window.__wakeLock.active)).toBe(true);
        await expect(page.locator('#wake-lock-indicator')).toBeVisible();

        // Pausing Sport timer releases the wake lock
        await page.click('#start-btn');
        await expect.poll(() => page.evaluate(() => window.__wakeLock.active)).toBe(false);
        await expect(page.locator('#wake-lock-indicator')).toBeHidden();
    });

    test('shows Unsupported status gracefully when Wake Lock API is missing', async ({ page }) => {
        await page.addInitScript(() => {
            Object.defineProperty(navigator, 'wakeLock', {
                configurable: true,
                value: undefined
            });
        });

        await page.goto('/');
        await openAudioTab(page);
        await expect(page.locator('#wake-lock-status-badge')).toHaveText('Unsupported');
        await expect(page.locator('#wake-lock-toggle')).toBeDisabled();
    });
});
