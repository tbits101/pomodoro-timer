const CACHE_NAME = 'pomodoro-v1.23.0';
const CORE_ASSETS = [
    './',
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
];

// External assets are cached best-effort so a flaky CDN or offline install
// never blocks the service worker from installing core offline assets.
const OPTIONAL_REMOTE_ASSETS = [
    'https://assets.mixkit.co/active_storage/sfx/2869/2869-preview.mp3',
    'https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&display=swap'
];

// Install Service Worker
self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE_NAME);
        await cache.addAll(CORE_ASSETS);
        await Promise.allSettled(
            OPTIONAL_REMOTE_ASSETS.map(async (url) => {
                try {
                    const response = await fetch(url, { mode: 'cors' });
                    if (response.ok) {
                        await cache.put(url, response);
                    }
                } catch (err) {
                    // Best-effort optional remote asset caching
                }
            })
        );
    })());
});

// Activate Service Worker
self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(
            keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
        );
        await self.clients.claim();
    })());
});

// Fetch Strategy: Cache First for static assets, Network fallback, offline index.html for navigations
self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET') return;

    const url = new URL(request.url);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

    // Navigation requests: serve cached app shell immediately when offline
    if (request.mode === 'navigate') {
        event.respondWith((async () => {
            const cached = await caches.match('./index.html') || await caches.match('./');
            try {
                const networkResponse = await fetch(request);
                if (networkResponse && networkResponse.ok && url.origin === self.location.origin) {
                    const cache = await caches.open(CACHE_NAME);
                    cache.put('./index.html', networkResponse.clone()).catch(() => {});
                }
                return networkResponse;
            } catch (err) {
                if (cached) return cached;
                return new Response('Offline', { status: 503, statusText: 'Offline' });
            }
        })());
        return;
    }

    event.respondWith((async () => {
        const cachedResponse = await caches.match(request);
        if (cachedResponse) {
            return cachedResponse;
        }
        try {
            const networkResponse = await fetch(request);
            if (networkResponse && (networkResponse.ok || networkResponse.type === 'opaque')) {
                const cache = await caches.open(CACHE_NAME);
                cache.put(request, networkResponse.clone()).catch(() => {});
            }
            return networkResponse;
        } catch (err) {
            // Avoid unhandled rejection when offline for non-cached optional assets
            return new Response('', { status: 503, statusText: 'Offline' });
        }
    })());
});

// Focus or open the app when a timer notification is clicked
self.addEventListener('notificationclick', (event) => {
    event.notification.close();
    event.waitUntil((async () => {
        const allClients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        for (const client of allClients) {
            if ('focus' in client) {
                await client.focus();
                return;
            }
        }
        if (self.clients.openWindow) {
            await self.clients.openWindow('./');
        }
    })());
});

// Communication with frontend
self.addEventListener('message', (event) => {
    if (event.data === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});
