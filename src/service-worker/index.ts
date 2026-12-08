/// <reference lib="webworker" />

import { self } from '$app/service-worker';
import { immutable, assets, prerendered } from '$app/manifest';
import { version } from '$app/env';
import { asset, resolve } from '$app/paths';

const APP_SHELL = `app-shell-${version}`;
const TMDB_IMAGES = 'tmdb-images';
const TMDB_API = 'tmdb-api';
const IMAGE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

const ASSETS = [
	...immutable.map((f) => resolve(f.path)),
	...assets.map((f) => asset(f.path)),
	...prerendered.map((f) => resolve(f.path))
];

self.addEventListener('install', (event) => {
	event.waitUntil(
		caches
			.open(APP_SHELL)
			.then((cache) => cache.addAll(ASSETS))
			.then(() => self.skipWaiting())
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => ![APP_SHELL, TMDB_IMAGES, TMDB_API].includes(key))
						.map((key) => caches.delete(key))
				)
			)
			.then(() => self.clients.claim())
	);
});

function isExpired(response: Response): boolean {
	const date = response.headers.get('date');
	return date ? Date.now() - new Date(date).getTime() > IMAGE_TTL_MS : false;
}

self.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	if (event.request.method !== 'GET') return;

	// Imagens TMDB: cache-first com expiração de 7 dias
	if (url.hostname === 'image.tmdb.org') {
		event.respondWith(
			caches.open(TMDB_IMAGES).then(async (cache) => {
				const cached = await cache.match(event.request);
				if (cached && !isExpired(cached)) return cached;
				const fresh = await fetch(event.request);
				if (fresh.ok) void cache.put(event.request, fresh.clone());
				return cached ?? fresh;
			})
		);
		return;
	}

	// API TMDB: stale-while-revalidate
	if (url.hostname === 'api.themoviedb.org') {
		event.respondWith(
			caches.open(TMDB_API).then(async (cache) => {
				const cached = await cache.match(event.request);
				const fresh = fetch(event.request)
					.then((response) => {
						if (response.ok) void cache.put(event.request, response.clone());
						return response;
					})
					.catch(() => {
						if (!cached) throw new Error('offline');
						return cached;
					});
				return cached ?? fresh;
			})
		);
		return;
	}

	// App shell: cache-first
	if (url.origin === self.location.origin) {
		event.respondWith(caches.match(event.request).then((cached) => cached ?? fetch(event.request)));
	}
});
