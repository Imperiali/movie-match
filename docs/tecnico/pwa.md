# PWA — Requisitos

## Manifest (`static/manifest.webmanifest`)

```json
{
	"name": "Movie Match",
	"short_name": "MovieMatch",
	"start_url": "/",
	"display": "standalone",
	"background_color": "#0f0f0f",
	"theme_color": "#e50914",
	"icons": [
		{ "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
		{ "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
		{
			"src": "/icons/maskable-512.png",
			"sizes": "512x512",
			"type": "image/png",
			"purpose": "maskable"
		}
	]
}
```

## Service Worker

Estratégias:

| Recurso                        | Estratégia                                                            |
| ------------------------------ | --------------------------------------------------------------------- |
| App shell (HTML/JS/CSS)        | Precache (SvelteKit service-worker ou Workbox injectManifest)         |
| Imagens TMDB                   | Cache-first, expiração ~7 dias                                        |
| API TMDB (`discover`, `genre`) | Stale-while-revalidate                                                |
| Firestore                      | Gerenciado pelo SDK (cache offline nativo com `persistentLocalCache`) |

## Offline

- App shell + deck já carregado continuam navegáveis offline.
- Swipes feitos offline: Firestore persiste writes localmente e sincroniza ao reconectar (nativo do SDK).
- Exibir indicador de conectividade (`window.ononline`/`onoffline`).

## Gestos de swipe (implementação)

- Pointer Events + `svelte/motion` (Spring) para física do card.
- Threshold de decisão: deslocamento > ~35% da largura ou velocidade alta de release.
- Acessibilidade: botões equivalentes (✕ / ♥) além do gesto; `prefers-reduced-motion` reduz animações.

## Checklist PWA

- [ ] Manifest válido + ícones (192/512/maskable)
- [ ] Service worker registrado
- [ ] HTTPS (Firebase Hosting fornece)
- [ ] Splash screens iOS (`apple-touch-icon`, meta tags)
- [ ] `viewport-fit=cover`, `theme-color` meta
- [ ] Prompt de instalação customizado (opcional)
