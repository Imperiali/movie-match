# Arquitetura Técnica

## Visão geral

```
┌─────────────────────────────┐
│  Svelte PWA (SvelteKit)     │
│  - UI / swipe gestures      │
│  - Service Worker / offline │
└──────┬──────────────┬───────┘
       │              │
       ▼              ▼
┌────────────┐  ┌─────────────┐
│  Firebase  │  │  TMDB API   │
│  Auth      │  │  (catálogo  │
│  Firestore │  │   de filmes)│
│  Functions │  └─────────────┘
└────────────┘
```

- O catálogo de filmes é consumido **direto da TMDB** pelo cliente (ou via Cloud Function proxy se precisarmos esconder a chave / cachear).
- Estado das salas, votos e matches vive no **Firestore** com listeners em tempo real — o match aparece para todos sem polling.
- Autenticação via **Firebase Auth** (anônima no MVP; Google/Apple depois).

## Estrutura de pastas proposta (SvelteKit)

```
src/
  lib/
    components/      # Card, SwipeDeck, MatchList, RoomLobby...
    stores/          # svelte stores (sessão, sala, deck)
    firebase/        # init, auth, firestore helpers
    tmdb/            # cliente da API de filmes
    gestures/        # lógica de swipe (pointer events)
  routes/
    +page.svelte             # home (criar/entrar em sala)
    room/[code]/             # lobby + deck + matches
    api/                     # endpoints server-side se necessário
docs/
static/
  manifest.webmanifest
  icons/
```

## Decisões técnicas

| Tema          | Decisão                                  | Motivo                                                              |
| ------------- | ---------------------------------------- | ------------------------------------------------------------------- |
| Framework     | SvelteKit + adapter-static               | PWA leve, SPA-like; hosting no Firebase Hosting                     |
| Swipe         | Implementação própria com Pointer Events | Sem dependência pesada; física simples com `svelte/motion` (spring) |
| Tempo real    | `onSnapshot` do Firestore                | Matches e presença atualizam ao vivo                                |
| Auth          | Firebase Anonymous Auth (MVP)            | Convidado entra só com apelido                                      |
| API de filmes | TMDB                                     | Gratuita, catálogo amplo, imagens e providers de streaming          |
| Deploy        | Firebase Hosting                         | Integra com o resto do backend                                      |

## Alternativas consideradas

- **Supabase** no lugar do Firebase: boa opção (Postgres + realtime), mas Firebase tem anonymous auth + hosting + Firestore offline cache prontos. Mantido Firebase; reavaliar se custos escalar.
- **OMDb** no lugar do TMDB: mais simples, porém catálogo e imagens mais limitados. TMDB vence.
