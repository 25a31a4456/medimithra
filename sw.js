/*
 * sw.js — MediMithra Service Worker
 * ---------------------------------
 * 1. Caches all app pages, scripts, styles, icons, and ALL 6 locale JSON files
 *    so the app opens and works offline.
 * 2. Handles Web Push notifications and notification click events.
 *    When a user taps a reminder notification, the app opens schedule.html
 *    with ?speak=<scheduleId> so voice.js can speak the reminder in the user's language.
 */

const CACHE_NAME = 'medimithra-v2';

const APP_ASSETS = [
  './',
  './index.html',
  './schedule.html',
  './add-medicine.html',
  './history.html',
  './settings.html',
  './style.css',
  './app.js',
  './db.js',
  './i18n.js',
  './voice-languages.js',
  './voice.js',
  './manifest.json',
  './icons/icon-192.svg',
  './icons/icon-512.svg',
  './locales/en.json',
  './locales/te.json',
  './locales/hi.json',
  './locales/ta.json',
  './locales/kn.json',
  './locales/pa.json'
];

// Install event: pre-cache all static app files
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(APP_ASSETS);
    }).then(() => self.skipWaiting())
  );
});

// Activate event: remove old caches from previous versions
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// Fetch event:
// - Never cache external AI voice API calls (ElevenLabs / Google TTS) or Supabase API calls
// - For local app files and locale JSONs: try cache first, fall back to network and cache update
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Skip cross-origin API requests (keep Google Fonts network-first with cache fallback)
  if (url.origin !== self.location.origin) {
    if (url.hostname.includes('fonts.googleapis.com') || url.hostname.includes('fonts.gstatic.com')) {
      event.respondWith(
        fetch(req)
          .then((res) => {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
            return res;
          })
          .catch(() => caches.match(req))
      );
    }
    return;
  }

  // Same-origin files: cache-first, then network, fallback to index.html for navigation
  event.respondWith(
    caches.match(req, { ignoreSearch: req.mode === 'navigate' }).then((cached) => {
      if (cached) {
        // Refresh cache in background for quick updates while staying instant offline
        fetch(req)
          .then((res) => {
            if (res && res.status === 200) {
              caches.open(CACHE_NAME).then((cache) => cache.put(req, res.clone()));
            }
          })
          .catch(() => {});
        return cached;
      }

      return fetch(req)
        .then((res) => {
          if (res && res.status === 200) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => {
          if (req.mode === 'navigate') {
            return caches.match('./index.html');
          }
        });
    })
  );
});

// Web Push event: display incoming push notification (payload expected as JSON)
self.addEventListener('push', (event) => {
  let data = {
    title: 'MediMithra',
    body: 'Medicine reminder',
    scheduleId: '',
    time: '',
    speakText: ''
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      data = Object.assign(data, parsed);
    } catch (e) {
      data.body = event.data.text();
    }
  }

  const options = {
    body: data.body,
    icon: './icons/icon-192.svg',
    badge: './icons/icon-192.svg',
    tag: data.tag || ('medimithra-' + (data.scheduleId || Date.now())),
    requireInteraction: true,
    vibrate: [200, 100, 200],
    data: {
      url: data.url || './schedule.html',
      scheduleId: data.scheduleId || '',
      time: data.time || '',
      speakText: data.speakText || data.body
    }
  };

  event.waitUntil(self.registration.showNotification(data.title, options));
});

// Notification click event: focus existing tab or open schedule.html with speak trigger
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const params = new URLSearchParams();
  if (data.scheduleId) params.set('speak', data.scheduleId);
  if (data.time) params.set('time', data.time);
  const targetUrl = './schedule.html' + (params.toString() ? '?' + params.toString() : '');

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({
            type: 'SPEAK_REMINDER',
            scheduleId: data.scheduleId || '',
            time: data.time || '',
            speakText: data.speakText || ''
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
