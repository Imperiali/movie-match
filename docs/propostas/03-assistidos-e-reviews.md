# Proposta 03 — Assistidos e reviews

## Problema

Hoje "assistido" é só um booleano no match da sala (`watched`, `watchedAt` em `rooms/{roomId}/matches/{movieId}`). Não se sabe **quem** assistiu, **se gostou**, nem se o título deveria voltar a aparecer em outras salas. O pós-filme — a conversa "e aí, gostou?" — não existe no app.

## Proposta

### 1. Diário de assistidos (por usuário)

Cada usuário passa a ter seu próprio registro de assistidos, independente de sala:

- **Formas de marcar:**
  - A partir de um match ("Marcar assistido" já existente) → marca para **todos os membros que confirmarem** ("Você também assistiu?" para cada um, em vez de marcar para a sala inteira silenciosamente).
  - Do detalhe de qualquer título, da biblioteca ou da busca: "Já vi".
  - No deck: um terceiro gesto/botão **"Já vi"** — tira o título do deck sem contar como like ou dislike e abre a avaliação rápida.
- **Campos:** data em que assistiu (padrão: hoje, editável), com quem (pré-preenchido com os membros da sala de origem), onde (provedor), **rever** (contador de reassistidas).
- **Efeito no deck:** títulos assistidos **não aparecem mais** nos decks do usuário (opção por sala: "incluir já vistos", útil para reassistir com outra pessoa).
- **Efeito na biblioteca:** o título sai de "Quero ver" e vai para "Assistidos" (aba do perfil).
- **Séries:** v1 trata a série inteira. Evolução: progresso por temporada ("vi até a T2") e review por temporada.

### 2. Review com estrelas e comentário

- **Nota de 0,5 a 5 estrelas** (meia estrela), opcional — dá para marcar assistido sem avaliar.
- **Comentário** opcional, até 1.000 caracteres, com marcador **"contém spoiler"** (texto fica borrado até tocar).
- **Avaliação rápida** logo depois de marcar assistido: só as estrelas, em um toque; o comentário pode ser adicionado depois.
- **Editável** a qualquer momento (guarda `updatedAt`); excluir remove nota e comentário mas mantém o assistido.
- **Visibilidade** por review: `private` | `mutuals` | `public` (padrão herda da configuração do perfil; sugestão de padrão: `mutuals`).

### 3. Review em conjunto (sala/dupla)

Repete a lógica de "votos ocultos até o match":

- Quando um match é marcado assistido, cada membro que assistiu avalia **sem ver a nota dos outros**.
- Quando todos que confirmaram já avaliaram (ou após 48h), as notas são **reveladas juntas** no card do match: "Você ★★★★ · Ana ★★★★★".
- Destaques automáticos na sala: "Maior concordância", "Maior divergência" ("vocês discordaram em _Tenet_: 5★ vs 1★") — gatilho para conversa e diversão.
- **Comentários no match**: **thread aberta** por match assistido, visível apenas aos membros da sala.
  - Cada membro comenta quantas vezes quiser, em ordem cronológica, e pode **responder** a um comentário específico (citação do trecho, sem aninhamento).
  - Até 500 caracteres por comentário, com marcador "contém spoiler". O autor edita (mostra "editado") ou exclui o próprio comentário.
  - Só quem confirmou que assistiu comenta. Quem ainda não confirmou vê a thread borrada ("Marque como assistido para ver os comentários"), evitando spoiler.
  - Carregamento paginado (últimos 50, com "ver anteriores"). Badge de "comentários novos" no card do match.
  - Reações simples (👍 😂 😱) opcionais.

### 4. Página do título

No modal de detalhe (`TitleModal`) já existente, adicionar:

- Sua nota e comentário (se houver).
- **"O que suas conexões acharam"**: média e lista das reviews de conexões mútuas visíveis para você.
- **Nota da comunidade Movie Match** (média e histograma de reviews públicas) — fase posterior, depende de agregação no servidor (ver impacto técnico).

### 5. Retroalimentação do gosto

- A nota ajusta o traço de preferência (pesos na [proposta 01](./01-perfil-e-salas.md#3-traço-de-preferência-taste-profile)): 4–5★ reforçam os gêneros do título, 1–2★ penalizam, 3★ é neutro.
- Notas pesam **mais** que swipes, porque refletem a experiência real e não só a sinopse/pôster.
- Na dupla, títulos que **ambos** avaliaram com 4★+ viram as principais sementes das sugestões "Para assistir juntos" (TMDB recommendations).

### 6. Moderação e segurança

- Limite de tamanho e de frequência (rules validam tamanho; frequência via Function/App Check quando houver).
- **Denunciar** review pública e **bloquear** usuário (bloqueio também oculta reviews dele para você).
- Reviews públicas só com conta Google (nunca de anônimos).

### 7. Importação de histórico (mapeamento)

Objetivo: quem chega com anos de histórico em outro serviço começa com o diário e o traço preenchidos. O deck já sai personalizado no primeiro dia e os títulos já vistos não aparecem.

**Fontes avaliadas:**

| Fonte      | Como o usuário obtém                                                      | O que traz                                                                                                                | Identificação do título                                                                       | Escala        | Esforço                                                                |
| ---------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------- | ---------------------------------------------------------------------- |
| Letterboxd | ZIP em Configurações → Import & Export → "Export your data" (só no site)  | `watched.csv` (tudo marcado), `diary.csv` (data e rewatch), `ratings.csv`, `reviews.csv`, `watchlist.csv`. **Só filmes.** | Nome + ano + link `boxd.it`, **sem ID do TMDB** → `GET /search/movie?query={nome}&year={ano}` | 0,5–5 (igual) | Médio (casamento por nome)                                             |
| IMDb       | CSV de "Your ratings" e da watchlist                                      | Nota, data da nota, tipo (filme/série)                                                                                    | ID `tt…` → `GET /find/{imdbId}?external_source=imdb_id` (exato)                               | 1–10 → ÷ 2    | Baixo                                                                  |
| Trakt      | OAuth (fluxo com PKCE, sem client secret) ou export JSON do próprio Trakt | Histórico com data de cada play (rewatch), notas, watchlist; filmes e séries (por episódio)                               | `ids.tmdb` na resposta (exato)                                                                | 1–10 → ÷ 2    | Médio–alto (cadastro do app no Trakt, OAuth, token de 24h com refresh) |
| Netflix    | CSV de "Atividade de visualização"                                        | Só título + data, sem nota; episódios como "Série: Temporada 1: Episódio"                                                 | Só texto, ambíguo                                                                             | —             | Alto e de baixa qualidade: **fora**                                    |

**Ordem sugerida:** (1) **Letterboxd**, público mais próximo do app, mesma escala de estrelas e traz reviews e watchlist; (2) **IMDb**, barato por ter ID exato e cobre séries; (3) **Trakt** depois, avaliando se vale como sincronização contínua e não só importação única. Netflix fica de fora.

**Fluxo:**

1. Perfil → "Importar histórico" → escolher a fonte, com instruções e imagem de onde exportar.
2. Enviar o ZIP/CSV. O arquivo é lido **no navegador** e nada sobe para servidor (compatível com o plano Spark).
3. Casamento com o TMDB em lotes, respeitando o rate limit. Com ID exato (IMDb, Trakt) o casamento é direto; no Letterboxd, aceita automaticamente quando há um único resultado com o mesmo ano (tolerância de ±1) e manda o resto para revisão.
4. **Tela de revisão**: "1.243 títulos encontrados · 18 precisam de confirmação · 6 não encontrados". O usuário escolhe entre os candidatos (pôster + ano) ou descarta.
5. Opções antes de gravar: importar notas (ligado), importar reviews (ligado, sempre como `private`), importar watchlist para "Quero ver" (**desligado** por padrão, porque entra na interseção das duplas da [proposta 02](./02-conexoes-e-duplas.md)).
6. Gravação em lotes com barra de progresso, **retomável** se a aba fechar (checkpoint local).
7. Resumo final com **"Desfazer importação"**: remove tudo o que veio daquela importação e recalcula o traço.

**Regras de negócio:**

- **Idempotente**: a chave é a mesma do diário (`{mediaType}_{tmdbId}`), então reimportar atualiza em vez de duplicar.
- **O registro feito no app vence**: nota ou comentário já registrado no Movie Match não é sobrescrito pela importação.
- **Rewatch**: `rewatchCount` = número de entradas do título no diário − 1. `watchedAt` = data mais recente do diário. Títulos só em `watched.csv` (marcados sem data) ficam com data desconhecida, exibida como "antes de {data da importação}".
- **Reviews importadas entram como `private`**: o texto foi escrito para outra plataforma e outro público. Dá para publicar depois, uma a uma ou em lote.
- **Traço**: notas importadas usam os mesmos pesos da seção 5. Assistidos sem nota contam como sinal positivo fraco (peso de um like), já que a pessoa escolheu ver.
- **Exige conta Google**: o volume de escrita é alto e uma conta anônima pode ser perdida ao limpar o navegador.
- **Não fazemos scraping** de páginas de outros serviços nem pedimos senha de terceiros: só arquivos exportados pelo próprio usuário ou OAuth oficial.

**Limites e custos:**

- Escritas no Firestore: 1 por título + 1 por traço (recalculado uma vez no fim, não por título). No plano Spark (20 mil escritas/dia no total do projeto), limitar cada importação a um teto (ex.: 3.000 títulos) e continuar no dia seguinte se passar.
- TMDB: 1 requisição por título sem ID exato; um histórico de 1.000 filmes leva alguns minutos. Mostrar progresso e guardar em cache os casamentos já resolvidos.
- Leitura do ZIP no navegador exige uma biblioteca de descompactação pequena, carregada com import dinâmico só na tela de importação (não entra no bundle principal).

## Impacto técnico (resumo)

- Nova coleção `users/{uid}/watched/{mediaType}_{tmdbId}` (assistido + review do usuário).
- `rooms/{roomId}/matches/{movieId}` ganha `watchedBy: string[]` e `ratingsRevealed: boolean`; subcoleção `rooms/{roomId}/matches/{movieId}/comments`.
- Notas por membro no match ficam em `rooms/{roomId}/matches/{movieId}/ratings/{uid}` — legíveis pelo próprio autor e, após `ratingsRevealed`, por todos os membros.
- Agregado público `titles/{mediaType}_{tmdbId}` (média, contagem, histograma): **exige Cloud Function** para não ser manipulável pelo cliente. Até lá, mostrar só notas de conexões.
- `markWatched` atual (marca a sala inteira) é substituído por `confirmWatched(roomId, movieId)` por membro; `watched` da sala vira derivado (`watchedBy.length > 0`).
- Comentários ganham `replyToId` e `editedAt`; criação só por quem está em `watchedBy` (validado nas rules).
- `users/{uid}/watched` ganha `source` (`app` | `letterboxd` | `imdb` | `trakt`), `importId` e `dateUnknown`; nova coleção `users/{uid}/imports/{importId}` com status e contagens (base do "Desfazer importação").
- Detalhes em [../tecnico/modelo-de-dados-social.md](../tecnico/modelo-de-dados-social.md).

## Métricas de sucesso

- % de matches marcados assistidos que recebem nota.
- % de reviews com comentário.
- Variação da taxa de like do deck após o uso das notas no traço.

## Decisões

1. **Escala de 0,5 a 5 estrelas, com meia estrela** (padrão Letterboxd). Notas importadas de fontes 1–10 (IMDb, Trakt) são divididas por 2, o que cai exatamente nos passos de meia estrela.
2. **Comentários em match são thread aberta**: vários comentários por pessoa, com resposta por citação, edição e exclusão pelo autor (seção 3).
3. **Importação de histórico entra na proposta como mapeamento** (seção 7): Letterboxd primeiro, depois IMDb; Trakt a avaliar; Netflix fora.

## Perguntas em aberto

1. Assistidos importados muito antigos (ex.: mais de 5 anos) devem pesar menos no traço? O gosto muda com o tempo.
2. Trakt como importação única ou sincronização contínua (exige guardar o refresh token, o que sem Function fica no cliente)?
3. Watchlist importada desligada por padrão é o suficiente, ou ela nem deveria alimentar a interseção das duplas?
