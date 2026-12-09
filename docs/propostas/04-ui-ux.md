# Proposta 04 — Revamp de UI/UX (mobile first)

## Contexto

O app funciona bem, mas a interface é simples e "sem vida":

- `app.css` tem quase nada — só `background: #0f0f0f` e `color-scheme: dark`. Não existe design system, tokens, tipografia definida nem componentes de base.
- Login é um botão no meio da home (`+page.svelte`), misturado com entrada por código e criação de sala. Só existe Google; contas anônimas e Google convivem sem explicação visual.
- Perfil (`/me`) virou uma página longa e densa (700+ linhas) sem hierarquia visual.
- Deck de swipe tem **6 botões** de ação (✕ ↩ ⓘ ✓ ★ ♥) amontoados numa linha só — tamanhos inconsistentes e ordem confusa.
- A nav é um row de texto simples no topo; em mobile não há bottom nav, gestos de voltar, nem safe-area.

## Direção de design

**Conceito:** "cinema na palma da mão" — dark mode cinematográfico, pôster como protagonista, vermelho `#e50914` como acento (já é a cor da marca), micro-interações que dão feedback físico ao swipe.

**Princípios:**

1. **Mobile first de verdade** — projetar para 360px, escalar para tablet/desktop com `max-width` e grid adaptativo. Alvos de toque ≥ 44px, respeitar `env(safe-area-inset-*)`.
2. **Uma ação primária por tela** — reduzir carga cognitiva; secundárias viram ícone discreto ou gesto.
3. **Movimento com propósito** — transições de 150–300ms, spring no deck, haptics (`navigator.vibrate`) em match.
4. **Componentes de base antes de telas** — Button, Input, Card, Sheet/Modal, Avatar, Badge, EmptyState, Skeleton. Hoje cada página reinventa botão e input.

## Roadmap por fases

### Fase A — Design system e fundação visual

Base para todas as outras fases. Sem ela, cada tela nova sai com estilo diferente.

- [x] Tokens em `app.css`: cores (bg, surface, border, text, accent, success/danger), escala tipográfica, spacing, radius, shadows, z-index
- [ ] Tipografia: fonte display para títulos (ex.: sistema ou uma Google Font), escala `clamp()` fluida
- [x] Componentes base em `src/lib/components/ui/`: `Button` (primary/ghost/danger/icon), `Input`, `Sheet` (bottom sheet), `Avatar`, `Badge`, `Skeleton`
- [x] Bottom navigation em mobile (Início / Matches / Perfil), top nav só em desktop ≥768px
- [x] Safe-area insets (`env(safe-area-inset-*)`) no layout, bottom nav e ações do deck
- [x] Estados de foco visíveis (`:focus-visible`) — acessibilidade

### Fase B — Tela de login dedicada (`/login`)

Hoje o login mora na home junto com nickname/código de sala. Separar clareia os dois fluxos: **entrar numa sala** (anônimo, rápido) vs **entrar na conta** (perfil, histórico, social).

- [x] Rota `/login` com hero (logo + tagline) e card de auth
- [x] Email + senha (`signInWithEmail` / `signUpWithEmail`) com toggle entrar/criar conta
- [x] Account linking igual ao Google: se usuário anônimo, `linkWithCredential` para preservar uid e salas
- [x] Botão "Continuar com Google" (secundário, com logo oficial)
- [x] "Continuar sem conta" → volta à home (fluxo anônimo atual)
- [x] Tratamento de erros amigável (`auth/wrong-password`, `auth/email-already-in-use`, etc.)
- [x] Redirect inteligente: `?next=` para voltar ao destino original (usado por `/me`, `/u/[handle]`, `/import`)
- [x] Recuperação de senha (`sendPasswordResetEmail` via `resetPassword`)
- [x] Home simplificada: botão Google removido, sobra "Entrar na sua conta" → `/login`
- [ ] Link de convite `/join/[code]` direciona anônimos para `/login?next=...` (opcional — avaliar atrito)

**Nota técnica:** habilitar provider Email/Password no console Firebase; atualizar `src/lib/firebase/auth.ts` com `signInWithEmail`, `signUpWithEmail` e linking de credencial email.

### Fase C — Deck de swipe repaginado

Problema: 6 botões competindo na mesma linha.

- [x] Hierarquia: **2 primários grandes** (✕ passa, ♥ quero) flanqueando **1 destaque** (★ amo), secundários (↩ desfazer, ⓘ detalhes) como chips pequenos acima da barra
- [x] "Já vi" (✓) saiu da barra de ações → chip na linha secundária (gesto swipe-down fica como melhoria futura)
- [x] Labels acessíveis: chips trazem texto ("Detalhes", "Já vi", "Desfazer")
- [x] Feedback visual de direção durante o drag (stamps "QUERO"/"PASSO"/"AMO" já existiam — mantidos)
- [x] Haptic: `navigator.vibrate` no swipe e padrão duplo em match novo (tempo real)
- [ ] Animação de celebração no match (confete/pulse) — Fase E
- [ ] Barra de progresso da pilha ("x de y" ou indicador sutil)
- [ ] Hints de gestos na primeira sessão (onboarding)
- [x] Posicionar ações na zona de polegar (bottom, `padding-bottom: env(safe-area-inset-bottom)`)

### Fase D — Perfil elegante (`/me` e `/u/[handle]`)

- [x] Header hero: avatar grande, nome, @handle, stats em grid (curtidas, super-likes, matches, assistidos)
- [x] Navegação interna por abas (segmented control): Curtidos / Assistidos / Conexões com badge de convites pendentes
- [x] Edição via `Sheet` (bottom sheet) — nome de exibição; configurações e privacidade também num Sheet com "Sair da conta" e link de importação
- [x] Handle com share nativo (`navigator.share`, fallback copia link com feedback "✓")
- [x] Estado vazio em Conexões (ícone + mensagem + hint)
- [x] Skeleton no hero durante carregamento
- [ ] Cards de seção com header + "ver tudo" (biblioteca/assistidos paginados)

### Fase E — Home, matches e polish geral

- [ ] Home: hero com últimas salas em cards visuais (pôsteres dos membros/matches como thumb)
- [x] MatchList: modal vira bottom sheet no mobile (desktop mantém centrado), empty state com ícone, tokens aplicados
- [x] Celebração no novo match: toast `🎉` + vibração dupla (swipe próprio e match remoto, sem duplicar)
- [x] Sistema de toasts (`src/lib/toast.ts` + `ui/Toast.svelte`) — substitui o toast caseiro da sala; usado em match, convite copiado, convites enviados, assistido, erros
- [x] `/matches`: skeleton de pôsteres no loading, scroll com snap, empty state com ícone
- [ ] Pull-to-refresh nas listas (mobile)
- [x] Empty states consistentes (Conexões, Matches, MatchList)
- [ ] Transições entre rotas (view transitions ou fade sutil)

### Fase F — Performance e detalhes finais

- [x] Lazy-load de pôsteres (`loading="lazy"` + `decoding="async"` em MatchList, TitleModal, WatchedGrid, `/matches`, `/import`; o deck fica eager de propósito)
- [x] `prefers-reduced-motion` respeitado (global em `app.css`)
- [ ] Auditar contraste (WCAG AA no dark theme)
- [ ] Code-splitting do Firebase — **bloqueado**: SvelteKit 2 / rolldown-vite controla `output.codeSplitting`; `manualChunks`/`advancedChunks` user-side são ignorados (service worker exige `codeSplitting: false`). Caminho real: `import()` dinâmico de `firebase/*` no código — fica como trabalho dedicado na Fase 5 do roadmap geral

## Fora de escopo (por ora)

- Tema claro (light mode)
- Rebranding/logo novo
- Internacionalização

## Ordem sugerida de execução

**A → B → C → D → E → F.** A Fase A desbloqueia tudo; B e C são os maiores ganhos de usabilidade; D e E são polish; F é contínuo.
