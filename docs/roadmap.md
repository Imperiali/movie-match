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

## Decisões tomadas (ver produto.md)

- Match = **2+ likes** de participantes distintos
- Votos **ocultos** até o match
- Salas de **sessão única** ou **contínuas**; cada sala é **só filmes ou só séries**
- **Onde assistir** (streaming) incluso via TMDB watch providers
