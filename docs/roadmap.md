# Roadmap

## Fase 0 — Fundação

- [ ] Scaffold SvelteKit + Firebase project
- [ ] Configuração PWA (manifest + service worker)
- [ ] Cliente TMDB + tipos
- [ ] Firebase Auth anônima

## Fase 1 — MVP da dinâmica

- [x] Criar/entrar em sala por código
  - Escolha na criação: filmes ou séries (`mediaType`), sessão única ou contínua (`mode`)
- [x] Deck de swipe (pointer events + animação)
- [x] Registro de votos no Firestore (ocultos entre participantes)
- [x] Detecção de match (2+ likes) + lista de matches em tempo real
- [x] "Onde assistir" nos cards/matches via watch providers
- [x] Tela de fim de pilha

## Fase 2 — Qualidade de vida

- [x] Filtros da sala (gênero, ano, nota, streaming)
- [ ] Match via Cloud Function (antirruído/concorrência)
- [x] Undo do último swipe (apenas dislikes)
- [x] Marcar título como assistido
- [x] Expiração de salas de sessão única (7d inatividade ou sala vazia — client-side)
- [x] Reciclagem de títulos rejeitados em salas contínuas (padrão 30 dias)
- [ ] `recycleAfterDays` configurável pela UI da sala

## Fase 3 — Social

- [x] Login Google (com account linking do anônimo)
- [ ] Conta Apple
- [x] Histórico de salas do usuário ("Minhas salas" na home, `users/{uid}/rooms`)
- [x] Novos lançamentos entrando no deck de salas contínuas (feed de releases intercalado)
- [ ] Notificações push de novo match (requer FCM + Cloud Function — plano Blaze)

## Fase 4 — UX & produto

- [x] Link de convite (`/join/[code]` + copiar link na sala)
- [x] Super-like (swipe pra cima / botão ★)
- [x] Presença no lobby (heartbeat `lastSeenAt`, indicador online)
- [x] Detalhe do título ao clicar no match (modal com sinopse, gêneros, providers)
- [x] Filtros editáveis após a criação da sala (só o criador — travado nas rules)
- [x] Detalhe do título no deck antes de votar (botão ⓘ)
- [x] Preview OG do link de convite (meta tags no app.html)
- [x] Skeleton de loading do deck

## Fase 5 — Robustez

- [x] CI no GitHub Actions (check + lint + build; deploy de rules via secret)
- [x] Ícones reais do app (`scripts/gen-icons.mjs` — reproduzível)
- [ ] Ampliar testes de rules no emulador
- [ ] Code-splitting do Firebase (chunk ~640kB)
- [ ] App Check

## Fase 6 — Perfil e gestão de salas ([proposta 01](./propostas/01-perfil-e-salas.md))

- [x] Doc de perfil `users/{uid}` + @handle (`handles/{handle}`) para contas Google
- [x] Biblioteca de curtidas espelhada no `recordSwipe` (`users/{uid}/library`)
- [x] "♥ Quero ver" fora de sala (detalhe do título / busca)
- [x] Traço de preferência incremental (`users/{uid}/taste/{mediaType}`) + cartão combinado (filmes + séries) no perfil público
- [x] Backfill dos swipes antigos para biblioteca e traço
- [x] Ordenação do deck por afinidade, opcional por sala (`deckOrder`: personalizado / modo descoberta) + filtros sugeridos na criação
- [x] Painel de salas: nome, status, badge de matches novos, fixar/arquivar/sair, renomear/encerrar/remover membro

## Fase 7 — Conexões e duplas ([proposta 02](./propostas/02-conexoes-e-duplas.md))

- [x] Follow unilateral (modelo Instagram)/unfollow/bloqueio (`following`/`followers`/`blocked`) + perfil público `/u/[handle]`
- [x] "Pessoas das suas salas" como sugestão de conexão
- [x] Sala da dupla automática no follow mútuo (`kind: 'duo'`, id determinístico; filmes na hora, séries ao abrir a aba)
- [x] Semeadura de matches pela interseção das bibliotecas (opção B: `get` pontual, teto 500, lotes de 20)
- [x] Sincronização contínua de likes de outras salas para a dupla + deck priorizando curtidas da dupla
- [x] Grupos fixos (`kind: 'crew'`, 3–8 membros): convite entre conexões mútuas, semeadura por pares mútuos com critério 2+ curtidas, sincronização contínua — **fase 10**
- [x] Tela global de matches pendentes (`/matches`, agrupada por sala/pessoa, com "Vamos ver esse" e dispensar)
- [x] Sugestões "Para assistir juntos" (duplas; recomendações dos matches + gêneros em comum) + score de compatibilidade (cosseno de gêneros + interseção, mín. 20 swipes)
- [ ] _Standby (plano Blaze)_: interseção privada via Function (opção A), push de novo match/seguidor

## Fase 8 — Assistidos e reviews ([proposta 03](./propostas/03-assistidos-e-reviews.md))

- [x] Diário de assistidos por usuário (`users/{uid}/watched`) + "Já vi" no deck (botão ✓) e no detalhe
- [x] `confirmWatched` por membro (`watchedBy`); `watched` do match derivado; "Assistido" em `/matches` também confirma
- [x] Review com estrelas (0,5–5, `StarRating`) e comentário com spoiler no diário
- [x] Review em conjunto: notas em `matches/{id}/ratings/{uid}` ocultas até `ratedBy ⊇ watchedBy` → `ratingsRevealed`; thread de comentários só para quem confirmou
- [x] Notas alimentando o traço de preferência (`ratingWeight`, assistido sem nota = sinal fraco)
- [x] "O que suas conexões acharam" no detalhe do título (reviews de mútuos visíveis)
- [ ] Reações em comentários, paginação de comentários, badge de comentários novos — refinamentos
- [ ] Nota pública agregada (`titles/{key}`, requer Function) + denúncia de review — _standby (Blaze)_

## Fase 9 — Importação de histórico ([proposta 03](./propostas/03-assistidos-e-reviews.md), §7)

- [x] Wizard `/import` (exige Google): fonte → arquivo → casamento → revisão → opções → progresso → resumo
- [x] Parser Letterboxd (ZIP via fflate ou CSV soltos: watched, diary, ratings, reviews, watchlist) com merge por chave `nome|ano`
- [x] Parser IMDb (CSV de ratings e watchlist; `Const` = IMDb ID)
- [x] Casamento com TMDB: IMDb ID exato (`/find`), nome+ano aceita único candidato com ano ±1, resto vai para revisão manual (candidatos com poster); cache em localStorage
- [x] Gravação em `users/{uid}/watched` (`source`, `importId`, data, rewatch, nota, review sempre privada) e watchlist em `library`; em lotes, teto de 3.000 títulos/dia
- [x] "Registro do app vence": import não sobrescreve nota/comentário de entrada `source: 'app'`
- [x] Notas importadas alimentam o traço (sinal fraco sem nota); `stats.watched` incrementado
- [x] Doc de controle `users/{uid}/imports` (status/contagens, só Google) + checkpoint retomável em localStorage + "Desfazer importação"
- [ ] Séries do Letterboxd (export é só filmes), Trakt — fontes futuras

## Fase 10 — Grupos fixos (`crew`)

- [x] `kind: 'crew'`, 3–8 membros, convite apenas entre conexões mútuas (lotes de 4 nas rules), aceite obrigatório
- [x] Uma sala por tipo de mídia (`crew_{id}_{mediaType}`): filmes na criação, séries ao abrir a aba
- [x] Semeadura incremental por pares mútuos (opção B, `get` pontual) com critério 2+ curtidas e `voterIds` acumulando
- [x] Sincronização contínua de likes para grupos (teto de 10 grupos por usuário) + deck priorizado
- [x] Aceite/recusa de convite em `/me`, saída remove de `participants`, bloqueio tira quem bloqueia dos grupos em comum
- [x] UI: criação e convites na aba Conexões, card de grupo no painel (abas Filmes/Séries), convite a novas conexões pelo criador na sala, sugestões com média das afinidades + penalidade

## Fase 11 — Revamp de UI/UX ([proposta 04](./propostas/04-ui-ux.md))

Mobile first, design system próprio, tela de login dedicada (email+senha e Google), deck de swipe reorganizado, perfil elegante.

- [ ] **A — Fundação:** tokens, tipografia, componentes base (`ui/Button`, `Input`, `Sheet`, `Avatar`, `Badge`, `Skeleton`), bottom nav mobile, safe-area
- [ ] **B — Login `/login`:** email+senha (entrar/criar conta), Google, "continuar sem conta", account linking do anônimo, recuperação de senha, redirect `?next=`
- [ ] **C — Deck:** 2 ações primárias + ★ destaque, secundárias discretas, "já vi" vira gesto, overlay de direção no drag, haptics, zona do polegar
- [ ] **D — Perfil:** header hero (avatar/handle/stats), abas internas, edição via bottom sheet, share nativo, empty states
- [ ] **E — Home/matches/polish:** cards visuais de salas, pull-to-refresh, transições de rota (toasts/celebração/bottom-sheet/empty states feitos)
- [ ] **F — Performance:** contraste AA; code-splitting Firebase bloqueado (kit controla `output.codeSplitting` — precisa `import()` dinâmico); lazy-load e `prefers-reduced-motion` feitos

## Decisões tomadas (ver produto.md)

- Match = **2+ likes** de participantes distintos
- Votos **ocultos** até o match
- Salas de **sessão única** ou **contínuas**; cada sala é **só filmes ou só séries**
- **Onde assistir** (streaming) incluso via TMDB watch providers
- **Plano Blaze em standby**: o que depende de Cloud Functions (match antirruído, push, interseção privada, nota pública agregada) fica para depois
