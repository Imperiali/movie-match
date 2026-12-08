# Modelo de Dados — Firestore

## Coleções

```
rooms/{roomId}
  code: string            # código curto de convite (ex.: "AB12CD")
  createdBy: uid
  createdAt: timestamp
  status: "open" | "finished"
  mode: "single_session" | "continuous"   # sessão única vs. grupo recorrente
  mediaType: "movie" | "tv"             # uma sala é só filmes ou só séries
  matchRule: "two"                      # match = 2+ likes distintos
  recycleAfterDays: number              # padrão 30: dias p/ título rejeitado voltar à pilha (salas contínuas)
  lastActivityAt: timestamp             # p/ expiração por inatividade (sessão única)
  filters: { genres: number[], minYear?: number, minRating?: number, providers?: number[], language?: string }

rooms/{roomId}/members/{uid}
  nickname: string
  joinedAt: timestamp
  isActive: boolean

rooms/{roomId}/swipes/{uid}_{movieId}
  uid: string
  movieId: number         # id TMDB
  direction: "right" | "left" | "up"
  createdAt: timestamp

rooms/{roomId}/matches/{movieId}
  movieId: number
  title: string           # denormalizado p/ listar sem chamar TMDB
  posterPath: string
  voterIds: string[]      # quem deu like (visível após o match)
  providers: { providerId: number, name: string, logoPath: string }[]  # onde assistir, denormalizado
  matchedAt: timestamp
  watched: boolean
  watchedAt?: timestamp
```

## Como o match é detectado

Regra: um `swipe` com `direction: "right"` (ou `"up"`) vira match quando o `movieId` acumula **2+ likes de uids distintos** na sala.

Duas opções:

1. **Client-side (MVP):** após cada swipe, `runTransaction` no doc agregado `rooms/{roomId}/tally/{movieId}` incrementa `likeCount`/`voterIds`; ao atingir 2, cria o doc em `matches`.
2. **Cloud Function:** trigger `onCreate` em `swipes` faz o tally e grava o match. Mais robusto contra corridas; recomendado assim que houver Functions no projeto.

Votos individuais em `swipes` **não são legíveis por outros membros** (regra abaixo) — só o agregado público via `matches` após match.

## Regras de segurança (rascunho)

```js
match /rooms/{roomId} {
  allow read: if isMember(roomId);
  allow create: if request.auth != null;

  match /members/{uid} {
    allow read: if isMember(roomId);
    allow write: if request.auth.uid == uid;
  }
  match /swipes/{swipeId} {
    // cada membro lê apenas os próprios votos — votos dos outros ficam ocultos até o match
    allow read: if request.auth.uid == swipeUid();
    allow create: if request.auth.uid == swipeUid() && isMember(roomId);
    allow update: if false;
    allow delete: if request.auth.uid == swipeUid()
                  && resource.data.direction == "left";  // undo só p/ dislike
  }
  match /matches/{movieId} {
    allow read: if isMember(roomId);
    allow write: if false;            // só via Function (ou transaction validada)
  }
}
```

## Reentrada e expiração

- **Undo de voto:** permitido apenas para o **último swipe do usuário** e somente se `direction == "left"` — likes (`right`/`up`) são irreversíveis, o que garante que um match nunca fica órfão. Implementação: `delete` no doc do swipe; o cliente guarda a referência ao último swipe localmente e o título volta ao topo do deck.
- **Reciclagem de rejeitados (salas `continuous`):** no swipe, guardar `createdAt`; o deck considera elegível de novo títulos com `direction == "left"` e `createdAt` anterior a `now - recycleAfterDays`. Ao reexibir, tratar como novo título (atualizar o swipe ao votar de novo).
- **Expiração de sala `single_session`:** fechar quando `lastActivityAt` for mais antigo que **7 dias** **ou** quando `members` ativos = 0 — o que ocorrer primeiro. Implementar via Function agendada (scheduler) ou TTL field do Firestore (`expireAt` = `lastActivityAt + 7d`).

## Histórico do usuário

```
users/{uid}/rooms/{roomId}
  code: string
  mediaType: "movie" | "tv"
  joinedAt: timestamp
```

Gravado no `joinRoom` (merge) para contas Google e anônimas — alimenta a seção "Minhas salas" da home. Histórico de matches por usuário fica implícito via `matches.voterIds`.

> Evolução proposta (perfil, biblioteca, traço de gosto, conexões, salas de dupla e reviews): ver [modelo-de-dados-social.md](./modelo-de-dados-social.md).
