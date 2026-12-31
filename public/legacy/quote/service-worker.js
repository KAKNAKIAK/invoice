// service-worker.js ('Network First' 전략 적용)

// 캐시 이름은 그대로 유지하거나, 큰 구조 변경 시 버전을 올릴 수 있습니다.
const CACHE_NAME = 'quote-calculator-cache-v8';

// public/legacy/quote 기준 실제 존재하는 앱 쉘 파일만 캐시
const FILES_TO_CACHE = [
  './',
  './index.html',
  './style.css',
  './script.js',
  './vendor/Sortable.min.js',
  './icons/icon-192x192.png',
  './icons/icon-512x512.png'
];

// install 이벤트: 앱 설치 시 핵심 파일들을 캐시에 저장합니다. (변경 없음)
self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('Service Worker: Caching app shell');
        return cache.addAll(FILES_TO_CACHE);
      })
  );
});

// activate 이벤트: 이전 버전의 캐시를 정리합니다. (변경 없음)
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keyList) => {
      return Promise.all(keyList.map((key) => {
        if (key !== CACHE_NAME) {
          console.log('Service Worker: Removing old cache', key);
          return caches.delete(key);
        }
      }));
    })
  );
  return self.clients.claim();
});

// [수정] fetch 이벤트: 'Network First' 전략으로 변경
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/__local_')) return;

  event.respondWith(
    fetch(req)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return response;
      })
      .catch(() => caches.match(req))
  );
});
