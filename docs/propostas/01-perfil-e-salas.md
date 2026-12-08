# Proposta 01 — Perfil, biblioteca de curtidas e gestão de salas

## Problema

Hoje cada voto vive só dentro da sala (`rooms/{roomId}/swipes`). Consequências:

- O usuário não tem um lugar para ver **tudo o que já curtiu**; se a sala expira, o histórico fica espalhado ou some da vista.
- O app não aprende nada sobre o gosto da pessoa: toda sala nova começa do zero, com o mesmo deck de populares.
- "Minhas salas" é uma lista de códigos (`users/{uid}/rooms` + `localStorage`) sem status, sem nome, sem indicação de novos matches e sem ações (sair, arquivar, encerrar).

## Proposta

### 1. Perfil do usuário

Uma página **Perfil** (`/me` para o próprio, `/u/[handle]` para outros) com:

- Foto e nome (vindos do Google, editáveis), **@handle** único escolhido no primeiro acesso com conta.
- **Traço de gosto** (ver seção 3) — cartão visual com gêneros favoritos, décadas, idioma e um "rótulo" de perfil. **Visível para outras pessoas** no perfil público (`/u/[handle]`), não só para o dono.
- Contadores: curtidas, super-likes, matches, assistidos, salas ativas.
- Abas: **Curtidos**, **Assistidos** (proposta 03), **Conexões** (proposta 02).

Usuários anônimos têm um perfil local reduzido (biblioteca e traço funcionam, mas não há handle nem página pública), com CTA "Entrar com Google para não perder seu perfil".

### 2. Biblioteca de curtidas

Todo like (`right`) ou super-like (`up`) em qualquer sala é **espelhado** na biblioteca pessoal do usuário. A biblioteca é a fonte única de "o que essa pessoa quer assistir".

Regras sugeridas:

- **Chave por título**, não por sala: curtir o mesmo filme em três salas gera uma entrada só, com `likeCount: 3` e a lista de salas de origem.
- **Super-like prevalece**: se o título já recebeu `up` alguma vez, a entrada fica marcada como favorita.
- **Dislikes não entram na biblioteca** — só alimentam o traço de gosto de forma agregada (sem lista consultável de rejeitados).
- **Curtir fora de sala**: botão "♥ Quero ver" no detalhe do título (modal existente) e numa busca TMDB, para alimentar a biblioteca sem precisar de uma sala.
- **Remover da biblioteca** é permitido (ex.: "já vi" ou "perdi o interesse") e **não desfaz** likes nas salas — mantém a regra de que likes de sala são irreversíveis.
- **Privacidade**: biblioteca privada por padrão. Configuração `libraryVisibility`: `private` | `mutuals` (só conexões mútuas veem) | `public`. Mesmo em `private`, a interseção com uma conexão pode ser usada para semear a sala da dupla, se o usuário aceitar (proposta 02).

Visualização: grade de pôsteres com filtros (filmes/séries, gênero, streaming disponível, "favoritos ★") e ordenação (recentes, mais curtidos, nota TMDB).

### 3. Traço de preferência ("taste profile")

Um resumo numérico do gosto, um por tipo de mídia (`movie` e `tv` têm perfis separados — gostar de séries de comédia não implica filmes de comédia).

**Sinais e pesos (sugestão inicial):**

| Sinal                     | Peso por gênero do título |
| ------------------------- | ------------------------- |
| Super-like (`up`)         | +2,0                      |
| Like (`right`)            | +1,0                      |
| Dislike (`left`)          | −0,5                      |
| Review 5★ / 4★ (prop. 03) | +2,0 / +1,0               |
| Review 2★ / 1★ (prop. 03) | −1,0 / −2,0               |

Os mesmos pesos também acumulam em: década de lançamento, idioma original e provedores de streaming disponíveis. Também guardamos médias simples (nota TMDB média dos curtidos, duração média) e a **taxa de like** (likes / swipes — distingue o "exigente" do "topa tudo").

**Cálculo:** incremental, no mesmo momento do swipe — não há recomputação em lote. Para refletir mudança de gosto ao longo do tempo, aplicar **decaimento** opcional (ex.: multiplicar os scores por 0,98 a cada 30 dias, aplicado preguiçosamente na próxima escrita com base em `updatedAt`).

**Exibição — perfil combinado:**

O cartão do perfil mostra um **traço combinado** (filmes + séries), calculado na hora da exibição a partir dos dois perfis armazenados. O armazenamento e os usos de cálculo (deck, compatibilidade, sugestões) continuam **separados por tipo de mídia**.

- Combinação: soma dos scores dos dois perfis, ponderada pelo volume de swipes de cada um (quem quase só vê séries tem o cartão dominado por séries). Gêneros com ids diferentes no TMDB para filmes e séries são unificados por uma tabela de equivalência (ex.: filme _Ação_ `28` e _Aventura_ `12` ↔ série _Action & Adventure_ `10759`; _Ficção científica_ `878` e _Fantasia_ `14` ↔ _Sci-Fi & Fantasy_ `10765`).
- Abaixo do cartão combinado, um detalhe opcional "Filmes · Séries" com o perfil de cada tipo.
- Top 3 gêneros com barra de afinidade (score normalizado 0–100%).
- Décadas favoritas ("anos 90 e 2010").
- Rótulo gerado por regras simples, por exemplo: maior gênero + taxa de like → "Caçador de suspense exigente", "Maratonista de comédia". Lista fechada de rótulos, sem IA.
- Mínimo de **20 swipes** (somando filmes e séries) antes de mostrar o traço combinado; o detalhe por tipo exige 20 swipes naquele tipo ("Continue votando para descobrir seu perfil").

**Usos do traço:**

1. **Filtros sugeridos na criação da sala** — pré-selecionar os 2–3 gêneros favoritos (o usuário pode desmarcar).
2. **Ordenação do deck** — dentro da página TMDB carregada, reordenar títulos por afinidade com o traço do usuário (sem esconder nada; só prioriza). Em salas com várias pessoas, usar a média dos traços disponíveis dos membros. **Opcional por sala:** o criador escolhe na criação (e pode alterar nas configurações da sala) entre **Personalizado** (padrão) e **Modo descoberta** — ordem original do TMDB, sem afinidade, para fugir da bolha.
3. **Compatibilidade entre pessoas** e **sugestões para a dupla** (proposta 02).

### 4. Gestão de salas

Evoluir "Minhas salas" para um **painel de salas**:

- **Nome da sala** (opcional, definido pelo criador: "Cinema de sexta", "Família"). Fallback: código.
- **Status visível**: aberta, encerrada, expirada; salas de dupla (proposta 02) destacadas no topo.
- **Indicadores**: nº de membros (avatares), nº de matches, **badge de matches novos** desde a última visita, última atividade.
- **Filtros/abas**: Ativas · Duplas · Arquivadas; filmes/séries.
- **Ações**:
  - Qualquer membro: **fixar**, **arquivar** (some da lista principal só para ele), **sair** (marca `isActive: false` — já existe `leaveRoom`).
  - Criador: **renomear**, **encerrar** (já existe `finishRoom`), **transferir criação** para outro membro ao sair, **remover membro**.
- **Reabrir sessão única encerrada como contínua** ("gostamos, vamos manter") — copia matches para uma sala nova contínua.
- **Unificar o histórico**: hoje há duas fontes (`users/{uid}/rooms` e `localStorage`). O painel passa a usar só o Firestore; o `localStorage` vira cache de leitura offline.

## Impacto técnico (resumo)

- Novas coleções `users/{uid}` (perfil), `users/{uid}/library`, `users/{uid}/taste`, `handles/{handle}`; campos novos em `users/{uid}/rooms` (`pinned`, `archived`, `lastSeenMatchesAt`) e em `rooms` (`name`, `kind`, `deckOrder`).
- `recordSwipe` passa a gravar, na mesma transação, a entrada da biblioteca e o incremento do traço. Os gêneros do título precisam entrar em `SwipeTitleMeta` (hoje só `title`, `posterPath`, `mediaType`; o deck já tem `genre_ids` do TMDB).
- **Backfill** dos swipes existentes: no primeiro login após o deploy, o cliente percorre `users/{uid}/rooms` → `rooms/{roomId}/swipes where uid == me` (as rules já permitem ler os próprios votos) e popula biblioteca e traço; marca `users/{uid}.backfilledAt`.
- Detalhes em [../tecnico/modelo-de-dados-social.md](../tecnico/modelo-de-dados-social.md).

## Métricas de sucesso

- % de usuários com conta Google que abrem o perfil pelo menos uma vez por semana.
- Taxa de like no deck **antes vs. depois** da ordenação por afinidade (esperado: subir).
- Tempo até o primeiro match em salas novas (esperado: cair).

## Decisões

1. **Traço visível para outras pessoas** — aparece no perfil público, não só para o dono. A biblioteca (lista de títulos) segue com visibilidade própria (`libraryVisibility`, padrão privado): o traço é agregado e não revela títulos.
2. **Ordenação por afinidade é opcional por sala** — "Personalizado" (padrão) ou "Modo descoberta", escolhido pelo criador.
3. **Perfil combinado para exibição** — o cartão mostra filmes + séries juntos; o armazenamento e os cálculos seguem separados por tipo, com detalhe por tipo opcional no perfil.
