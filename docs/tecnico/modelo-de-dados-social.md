# Modelo de Dados — Perfil, Conexões e Reviews (proposta)

> Status: **parcialmente implementado**. `users/{uid}` (perfil), `library`, `taste`, `handles`, os campos novos de `rooms` (`kind`, `name`, `participants`, `deckOrder`, `includeWatched`) e de `matches` (`origin`, `watchedBy`, `ratingsRevealed`, `queuedAt`, `dismissedBy`) já existem no código e nas rules. Ainda proposta: `following`/`followers`/`blocked`, `watched`, `imports`, `matches/{id}/ratings|comments` (regras já escritas) e `titles` (requer Function). Complementa [modelo-de-dados.md](./modelo-de-dados.md). Produto em [../propostas/](../propostas/README.md).

## Visão geral das coleções novas

```
users/{uid}                                  # perfil (novo doc raiz; hoje só existe a subcoleção rooms)
users/{uid}/rooms/{roomId}                   # existente — ganha campos de gestão
users/{uid}/library/{mediaType}_{tmdbId}     # biblioteca de curtidas (prop. 01)
users/{uid}/taste/{mediaType}                # traço de preferência: "movie" | "tv" (prop. 01)
users/{uid}/following/{targetUid}            # quem eu sigo (prop. 02)
users/{uid}/followers/{followerUid}          # quem me segue (espelho, prop. 02)
users/{uid}/blocked/{targetUid}              # bloqueios (prop. 02/03)
users/{uid}/watched/{mediaType}_{tmdbId}     # assistidos + review (prop. 03)
handles/{handle}                             # unicidade do @handle → { uid }
rooms/{roomId}                               # existente — ganha kind, name, participants
rooms/{roomId}/matches/{movieId}             # existente — ganha origin, watchedBy, ratingsRevealed
rooms/{roomId}/matches/{movieId}/ratings/{uid}
rooms/{roomId}/matches/{movieId}/comments/{commentId}
titles/{mediaType}_{tmdbId}                  # agregado público de reviews (somente via Function)
```

Chave composta `{mediaType}_{tmdbId}` (ex.: `movie_603`, `tv_1399`) porque ids TMDB de filmes e séries se sobrepõem. Nas salas a chave continua só `movieId`, já que cada sala tem um único `mediaType`.

## Documentos

### Perfil — `users/{uid}`

```ts
interface UserProfile {
	displayName: string;
	photoURL?: string;
	handle?: string; // só contas Google; reservado em handles/{handle}
	isAnonymous: boolean;
	createdAt: Timestamp;
	settings: {
		libraryVisibility: 'private' | 'mutuals' | 'public'; // padrão 'private'
		shareLikesWithDuos: boolean; // padrão true — habilita interseção na sala da dupla
		reviewVisibility: 'private' | 'mutuals' | 'public'; // padrão 'mutuals'
	};
	stats: { likes: number; superLikes: number; matches: number; watched: number };
	backfilledAt?: Timestamp; // migração dos swipes antigos concluída
}
```

### Histórico de salas — `users/{uid}/rooms/{roomId}` (campos novos)

```ts
interface UserRoom {
	code: string; // existente
	mediaType: MediaType; // existente
	joinedAt: Timestamp; // existente
	kind?: 'group' | 'duo' | 'crew';
	pinned?: boolean;
	archived?: boolean;
	lastSeenMatchesAt?: Timestamp; // badge "matches novos" = matches com matchedAt > este valor
}
```

Status, nome e contagem de membros **não** são denormalizados aqui (ficariam desatualizados): o painel lê os docs `rooms/{roomId}` em paralelo (`getDoc` por sala; limite de ~30 salas não arquivadas) e usa `getCountFromServer` para matches novos.

### Sala — `rooms/{roomId}` (campos novos)

```ts
interface Room {
	// ...campos existentes
	kind: 'group' | 'duo' | 'crew'; // ausente = 'group' (compatível com salas antigas); 'crew' = grupo fixo
	name?: string; // editável só pelo criador
	participants?: string[]; // duo: [uidMenor, uidMaior]; crew: 3–8 uids. Usado pelas rules
	invited?: string[]; // só em crew — convites pendentes (conexões mútuas de quem convidou)
	deckOrder?: 'personalized' | 'discovery'; // ausente = 'personalized'; só o criador altera
}
```

`deckOrder` entra na lista de campos estruturais das rules (`filters`, `recycleAfterDays`, `mode`... — hoje em `firestore.rules`), editáveis só pelo criador. Em salas `duo`, qualquer um dos dois participantes pode alterar.

Sala de dupla: `roomId = duo_{uidMenor}_{uidMaior}_{mediaType}`, `mode: 'continuous'`, `code: ''` (não aparece na busca por código), `createdBy` = quem completou o follow mútuo.

### Biblioteca — `users/{uid}/library/{mediaType}_{tmdbId}`

```ts
interface LibraryEntry {
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	posterPath: string;
	genreIds: number[];
	year?: number;
	superLiked: boolean;
	likeCount: number; // nº de salas (ou ações "Quero ver") em que curtiu
	sourceRoomIds: string[]; // limitar a 20 ids
	firstLikedAt: Timestamp;
	lastLikedAt: Timestamp;
}
```

### Traço — `users/{uid}/taste/{mediaType}`

```ts
interface TasteProfile {
	swipes: number;
	likes: number;
	superLikes: number;
	dislikes: number;
	genreScores: Record<string, number>; // genreId → score acumulado
	decadeScores: Record<string, number>; // "1990" → score
	languageScores: Record<string, number>; // "en", "pt", "ko"...
	providerScores: Record<string, number>; // providerId → score (dos curtidos)
	ratingSum: number; // soma da nota TMDB dos curtidos (média = ratingSum / likes)
	updatedAt: Timestamp; // base do decaimento preguiçoso
}
```

**Visível a qualquer usuário autenticado** (perfil público) — é agregado e não revela títulos. Escrito com `increment()` do Firestore, sem leitura prévia (exceto quando aplicar decaimento). Pesos em [01-perfil-e-salas.md](../propostas/01-perfil-e-salas.md#3-traço-de-preferência-taste-profile).

**Traço combinado (só exibição):** o cliente lê `taste/movie` e `taste/tv` e combina na hora, sem persistir:

```
peso_m = swipes_movie / (swipes_movie + swipes_tv)    # idem peso_t
combinado[g'] = Σ peso_m · norm(movie.genreScores)[g] + Σ peso_t · norm(tv.genreScores)[g]
                para todo g que mapeia para o gênero unificado g'
```

A tabela de equivalência de gêneros movie ↔ tv fica em `src/lib/tmdb/genres.ts` (constante estática; ex.: `28`/`12` → `10759`, `878`/`14` → `10765`, `10752` → `10768`; gêneros exclusivos de um tipo passam direto). Décadas e idiomas somam direto (mesma chave nos dois tipos).

**Afinidade** de um título `t` com um traço `p` (usada no deck e nas sugestões):

```
g(p)  = genreScores normalizado (divide pelo maior |score|) → valores em [-1, 1]
af(p, t) = 0,7 · média(g(p)[gênero] para gênero em t.genreIds)
         + 0,2 · décadaNormalizada(p, t.year)
         + 0,1 · idiomaNormalizado(p, t.original_language)
```

**Compatibilidade** entre A e B: `0,6 · cos(genreScores_A, genreScores_B) + 0,4 · |lib_A ∩ lib_B| / min(|lib_A|, |lib_B|)`, exibida em %.

### Conexões — `users/{uid}/following/{target}` e `users/{uid}/followers/{follower}`

```ts
interface FollowEdge {
	createdAt: Timestamp;
}
```

Seguir = batch com dois writes: `users/{me}/following/{target}` e `users/{target}/followers/{me}`. Mútuo = existem `users/A/following/B` **e** `users/B/following/A`.

### Assistidos — `users/{uid}/watched/{mediaType}_{tmdbId}`

```ts
interface WatchedEntry {
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	posterPath: string;
	genreIds: number[];
	watchedAt: Timestamp;
	rewatchCount: number;
	withUids: string[];
	sourceRoomId?: string;
	providerId?: number;
	rating?: number; // 0.5..5, passo 0.5
	comment?: string; // ≤ 1000 chars
	hasSpoiler: boolean;
	visibility: 'private' | 'mutuals' | 'public';
	source: 'app' | 'letterboxd' | 'imdb' | 'trakt';
	importId?: string; // importação que criou o registro ("Desfazer importação")
	dateUnknown?: boolean; // importado sem data (ex.: watched.csv do Letterboxd)
	createdAt: Timestamp;
	updatedAt: Timestamp;
}
```

### Importações — `users/{uid}/imports/{importId}`

```ts
interface ImportJob {
	source: 'letterboxd' | 'imdb' | 'trakt';
	status: 'matching' | 'review' | 'writing' | 'done' | 'undone';
	counts: { total: number; matched: number; review: number; notFound: number; written: number };
	options: { ratings: boolean; reviews: boolean; watchlist: boolean };
	startedAt: Timestamp;
	finishedAt?: Timestamp;
}
```

### Match — `rooms/{roomId}/matches/{movieId}` (campos novos)

```ts
interface RoomMatch {
	// ...campos existentes (watched/watchedAt mantidos por compatibilidade, derivados)
	origin: 'swipe' | 'library';
	watchedBy: string[];
	ratingsRevealed: boolean;
	queuedAt?: Timestamp; // "Vamos ver esse"
	dismissedBy?: string[];
}

// rooms/{roomId}/matches/{movieId}/ratings/{uid}
interface MatchRating {
	rating: number;
	createdAt: Timestamp;
}

// rooms/{roomId}/matches/{movieId}/comments/{commentId}
interface MatchComment {
	uid: string;
	text: string; // ≤ 500 chars
	hasSpoiler: boolean;
	replyToId?: string; // resposta por citação, sem aninhamento
	createdAt: Timestamp;
	editedAt?: Timestamp;
}
```

## Fluxos de escrita

### Swipe (evolução de `recordSwipe`)

`SwipeTitleMeta` passa a incluir `genreIds`, `year`, `originalLanguage` e `voteAverage` (já disponíveis no `TmdbTitle` do deck). A transação atual ganha:

1. **Like/super-like:** `set(library/{key}, {...}, { merge: true })` com `likeCount: increment(1)`, `superLiked` (só sobe para `true`), `sourceRoomIds: arrayUnion(roomId)`, `lastLikedAt`.
2. **Todos:** `set(taste/{mediaType}, { genreScores: { [g]: increment(peso) }, ... }, { merge: true })`.
3. **Re-swipe** em título já votado (reciclagem): não reaplicar o peso do traço se a direção não mudou.

Fora da transação (não bloqueia o swipe), para likes: **sincronização com duplas** — ver [interseção](#interseção-de-bibliotecas).

Custo extra por swipe: 1–2 writes (biblioteca só em likes). Aceitável no plano Spark para o volume atual.

### Formação de dupla

Ao seguir alguém, o cliente verifica `exists(users/{target}/following/{me})`. Se mútuo:

1. Cria `rooms/duo_{a}_{b}_movie` (se não existir) com `kind: 'duo'`, `participants`.
2. Cria `members/{a}` e `members/{b}` (rules permitem ao participante criar o membro do outro **apenas** em salas `duo` — ver rules).
3. Grava `users/{a}/rooms/{roomId}` e `users/{b}/rooms/{roomId}` com `kind: 'duo'`.
4. Semeia matches com a interseção (abaixo).

Unfollow: `status: 'finished'` na sala da dupla + `archived: true` no histórico dos dois. Refollow reativa (`status: 'open'`).

### Grupo fixo (`kind: 'crew'`)

1. O criador cria `rooms/{autoId}` com `kind: 'crew'`, `mode: 'continuous'`, `code: ''`, `participants: [criador]` e `invited` só com conexões mútuas dele (checado nas rules com `isMutual` por convidado; com o limite de `get/exists` das rules, convites vão em lotes de até 4 por escrita).
2. O convidado aceita: remove o próprio uid de `invited`, adiciona em `participants` (`arrayUnion`), cria `members/{uid}` e `users/{uid}/rooms/{roomId}` com `kind: 'crew'`. Recusar só remove de `invited`.
3. Ao entrar (e na primeira abertura de cada aba de mídia), o cliente semeia: para cada outro membro **mútuo** com `shareLikesWithDuos`, `get` pontual (opção B) das chaves da própria biblioteca. Cada título encontrado atualiza `tally/{movieId}` com `voterIds: arrayUnion(eu, outro)` e cria `matches/{movieId}` com `origin: 'library'` quando `voterIds.size() >= 2`, a mesma deduplicação das salas.
4. Sincronização em likes: igual à da dupla, mas com 1 `get` por membro mútuo elegível de cada grupo, com teto de 10 grupos sincronizados por usuário.

Sair: remove o uid de `participants`, apaga `members/{uid}` e arquiva o histórico. Bloqueio entre dois membros: quem bloqueia sai do grupo.

### Interseção de bibliotecas

Requisito: descobrir `lib_A ∩ lib_B` **sem** que A liste a biblioteca de B.

| Opção                                                      | Como                                                                                                                                                                                                                                                                       | Prós                                                                                     | Contras                                                                                                                                                                       |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. Cloud Function** (recomendado a médio prazo)          | Trigger `onCreate` em `following` detecta mútuo, cria a sala e calcula a interseção server-side. Trigger `onWrite` em `library` checa as duplas do usuário e cria matches `origin: 'library'`.                                                                             | Privacidade real; nenhum cliente lê a biblioteca do outro. Também destrava push e match. | Exige **plano Blaze**.                                                                                                                                                        |
| **B. `get` pontual sem `list`** (viável hoje, plano Spark) | Rules permitem `get` (não `list`) em `users/{B}/library/{key}` para conexão mútua com `shareLikesWithDuos`. A percorre a **própria** biblioteca e faz `get` da mesma chave em B (em lotes de ~20 em paralelo, teto de 500 entradas). Em cada like novo, 1 `get` por dupla. | Funciona sem Functions; custo de leitura previsível.                                     | A pode "sondar" se B curtiu um título específico (enumerando ids). Mitigação: só vale para conexões mútuas que optaram por compartilhar; documentar na tela de consentimento. |
| C. Biblioteca legível por conexões                         | `libraryVisibility: 'mutuals'` libera `list`.                                                                                                                                                                                                                              | Mais simples.                                                                            | Expõe tudo; contradiz votos ocultos. Só como escolha explícita do usuário, não como mecanismo da dupla.                                                                       |

**Recomendação:** começar com **B** (desbloqueia a funcionalidade no plano atual), com a lógica isolada em `src/lib/firebase/duos.ts` para ser movida para Function (**A**) sem mudar o modelo de dados.

Escrita do match semeado: o mesmo doc `tally/{movieId}` + `matches/{movieId}` usado hoje, com `voterIds: [a, b]` e `origin: 'library'` — reaproveita a deduplicação existente (se depois um deles der like no deck da dupla, `voterIds.includes(uid)` evita match duplicado).

### Sugestões "Para assistir juntos"

Computadas **no cliente** ao abrir a sala da dupla (sem persistir, cache em memória/sessionStorage por 6h):

1. Lê `taste/{mediaType}` dos dois (rules: legível por qualquer autenticado — o traço é público e agregado).
2. Candidatos: `/recommendations` dos até 10 matches mais recentes + `discover` com gêneros em comum.
3. Exclui títulos já votados pelo usuário atual na sala, já em `matches` e em `watched` do usuário atual (o `watched` do outro só via `get` pontual, mesma lógica da opção B, ou ignorado no MVP).
4. Ordena por `score` (fórmula em [02-conexoes-e-duplas.md](../propostas/02-conexoes-e-duplas.md#6-sugestões-para-assistir-juntos)), retorna top 20.

### Assistido + review

- `confirmWatched(roomId, movieId)`: `arrayUnion(uid)` em `matches/{movieId}.watchedBy` + `set` em `users/{uid}/watched/{key}`.
- `rateMatch(roomId, movieId, rating)`: grava `matches/{movieId}/ratings/{uid}` e atualiza `users/{uid}/watched/{key}.rating`. O último a avaliar (todos de `watchedBy` com rating) — ou qualquer membro após 48h — seta `ratingsRevealed: true`.
- A nota aplica o peso correspondente no `taste` (e reverte o peso anterior se a nota for editada: `increment(novoPeso − pesoAnterior)`).
- `titles/{key}` (média pública) só quando houver Function; o cliente nunca escreve nesse doc.
- `postComment(roomId, movieId, text, { hasSpoiler, replyToId })`: só para quem está em `watchedBy`. Lista paginada por `createdAt DESC` (50 por página).

### Importação de histórico

1. O cliente lê o ZIP/CSV localmente e cria `users/{uid}/imports/{importId}` com `status: 'matching'`.
2. Casa cada linha com o TMDB (`/find` por IMDb ID, `ids.tmdb` do Trakt ou `/search/movie` por nome + ano no Letterboxd). Casamentos resolvidos ficam em cache local; o checkpoint fica em `localStorage` para retomar.
3. Após a revisão, grava `users/{uid}/watched/{key}` em batches de 500 com `merge`, `source` e `importId`, **sem sobrescrever** `rating`/`comment` de registros com `source: 'app'`.
4. Recalcula `taste/{mediaType}` do zero uma vez no fim (como na migração), em vez de `increment` por título.
5. Desfazer: `watched where importId == X` → delete em batches (só os que ainda têm aquele `importId` e não foram editados no app) → recalcula o traço → `status: 'undone'`.

## Regras de segurança (rascunho)

```js
function signedIn() { return request.auth != null; }
function isGoogle() { return signedIn() && request.auth.token.firebase.sign_in_provider == 'google.com'; }
function follows(a, b) { return exists(/databases/$(database)/documents/users/$(a)/following/$(b)); }
function isMutual(a, b) { return follows(a, b) && follows(b, a); }
function profile(uid) { return get(/databases/$(database)/documents/users/$(uid)).data; }
function canSee(owner, visibility) {
  return request.auth.uid == owner
    || visibility == 'public'
    || (visibility == 'mutuals' && isMutual(request.auth.uid, owner));
}

match /users/{uid} {
  allow read: if signedIn();                      // perfil público básico
  allow write: if request.auth.uid == uid;

  match /library/{key} {
    allow list: if signedIn() && canSee(uid, profile(uid).settings.libraryVisibility);
    // get pontual para interseção da dupla (opção B)
    allow get: if signedIn() && (canSee(uid, profile(uid).settings.libraryVisibility)
      || (isMutual(request.auth.uid, uid) && profile(uid).settings.shareLikesWithDuos));
    allow write: if request.auth.uid == uid;
  }
  match /taste/{mediaType} {
    allow read: if signedIn();                    // traço público (decisão de produto)
    allow write: if request.auth.uid == uid;
  }
  match /following/{target} {
    allow read: if signedIn();
    allow create: if request.auth.uid == uid && isGoogle() && target != uid
      && !exists(/databases/$(database)/documents/users/$(target)/blocked/$(uid));
    allow delete: if request.auth.uid == uid;
  }
  match /followers/{follower} {
    allow read: if signedIn();
    allow create: if request.auth.uid == follower
      && exists(/databases/$(database)/documents/users/$(follower)/following/$(uid));
    allow delete: if request.auth.uid == follower || request.auth.uid == uid;
  }
  match /blocked/{target} {
    allow read, write: if request.auth.uid == uid;
  }
  match /imports/{importId} {
    allow read, write: if request.auth.uid == uid && isGoogle();
  }
  match /watched/{key} {
    allow read: if signedIn() && canSee(uid, resource.data.visibility);
    allow delete: if request.auth.uid == uid;
    allow create, update: if request.auth.uid == uid
      && request.resource.data.source in ['app', 'letterboxd', 'imdb', 'trakt']
      // importado nasce privado; publicar depois é um update
      && (resource != null || request.resource.data.source == 'app'
          || request.resource.data.visibility == 'private')
      && (!('comment' in request.resource.data) || request.resource.data.comment.size() <= 1000)
      && (!('rating' in request.resource.data)
          || (request.resource.data.rating >= 0.5 && request.resource.data.rating <= 5));
  }
}

match /handles/{handle} {
  allow read: if signedIn();
  allow create: if isGoogle() && request.resource.data.uid == request.auth.uid;
  allow delete: if signedIn() && resource.data.uid == request.auth.uid;
}

// Ajustes em rooms:
// - criação de sala duo: participants ordenado, contém o autor, e os dois são mútuos
//   allow create: if signedIn() && (request.resource.data.get('kind', 'group') == 'group'
//     || (request.auth.uid in request.resource.data.participants
//         && isMutual(request.resource.data.participants[0], request.resource.data.participants[1])
//         && roomId == 'duo_' + participants[0] + '_' + participants[1] + '_' + mediaType));
// - members/{uid}: além do próprio uid, um participante pode criar o membro do outro em salas duo
// - sala crew: create com participants == [autor]; cada uid em invited é mútuo do autor;
//   update de participants só pelo próprio uid saindo de invited (aceite) ou de participants (saída);
//   participants.size() <= 8
// - matches/{movieId}/ratings/{uid}: create/update só pelo próprio uid e membro;
//   read pelo próprio ou por membros quando get(match).data.ratingsRevealed == true
// - matches/{movieId}/comments: read por membros; create por membros em get(match).data.watchedBy
//   com uid == autor e text.size() <= 500; update (só text, hasSpoiler, editedAt) e delete pelo autor
// - titles/{key}: read se signedIn(); write: if false (somente Function)
```

Cada `isMutual` custa 2 leituras de documento na avaliação das rules (limite: 10 `get/exists` por request; 20 em batch) — cuidado ao combinar `canSee` + `profile()` na mesma regra.

## Índices

- `users/{uid}/library`: `mediaType ASC, lastLikedAt DESC` (aba Curtidos filtrada por tipo).
- `users/{uid}/watched`: `mediaType ASC, watchedAt DESC`.
- `rooms/{roomId}/matches/{movieId}/comments`: `createdAt DESC` (campo único, índice automático); `watched where importId ==` também usa índice automático.
- Collection group `followers`/`following` não é necessário (consultas sempre sob um `uid`).
- `rooms/{roomId}/matches`: `matchedAt DESC` (já usado); adicionar `watched ASC, matchedAt DESC` para a tela global de pendentes.

## Migração

1. Deploy das rules novas (mantendo compatibilidade com salas antigas: `kind` ausente = `group`).
2. No primeiro carregamento autenticado sem `backfilledAt`: para cada `users/{uid}/rooms/{roomId}`, ler `rooms/{roomId}/swipes where uid == me` e montar biblioteca + traço em batches de 500 writes; matches com `watched: true` em que o usuário está em `voterIds` viram `watched` (sem nota).
3. Gravar `backfilledAt`. Operação idempotente (merge + recomputação do traço a partir do zero na migração, em vez de `increment`).
4. `localStorage` (`movie-match:rooms`) passa a ser cache; salas só locais são reconciliadas para `users/{uid}/rooms` no mesmo passo.

## Riscos

- **Consistência traço × votos** sem Function: o cliente é a fonte; um cliente adulterado só corrompe o próprio traço (impacto baixo).
- **Sondagem na opção B**: documentada acima; resolvida migrando para Function (plano Blaze, em standby: ver decisões da proposta 02).
- **Custo da sincronização em grupos fixos**: cada like gera até 1 `get` por membro mútuo de cada grupo; limitado pelo teto de grupos sincronizados.
- **Cota de escrita na importação**: um histórico grande consome boa parte das 20 mil escritas/dia do plano Spark; teto por importação e continuação no dia seguinte.
- **Custo de leitura** do painel de salas e das sugestões: limitar salas carregadas e cachear sugestões.
- **Chunk do Firebase** (~640 kB, já no roadmap): as telas novas (perfil, dupla, reviews) devem ser rotas separadas com import dinâmico dos helpers.
