# Produto — Movie Match

## Conceito

App para grupos (casais, amigos, família) escolherem um filme juntos sem a interminável rolagem de catálogo. Cada participante avalia filmes individualmente com gestos de swipe; filmes com interesse mútuo viram "matches".

## Dinâmica principal

1. Um usuário **cria uma sala** e compartilha o código/link de convite.
2. Outros usuários **entram na sala** (mínimo 2, sem máximo definido inicialmente).
3. O app exibe uma **pilha de filmes** (capa, título, ano, sinopse, nota).
4. Cada participante faz swipe:
   - **Direita** → quero assistir (like)
   - **Esquerda** → não tenho interesse (dislike)
   - _(opcional)_ **Cima** → super interesse / favorito
5. Quando um título recebe like de **2 ou mais participantes**, ele entra na **lista de matches** da sala, visível a todos em tempo real.
6. O grupo escolhe o vencedor entre os matches e marca como "assistido".

## Regras de negócio (decididas)

- **Critério de match:** **2+ likes** — um filme/série entra na lista de matches quando pelo menos 2 participantes distintos derem like (swipe direita). Válido tanto para casais quanto para grupos.
- **Visibilidade dos votos:** **ocultos até dar match** — ninguém vê o que os outros curtiram antes do match, para evitar influência na decisão. **Exceção:** super-likes (swipe pra cima) são visíveis a todos os membros da sala imediatamente — é o único voto público, usado como sinal forte de preferência.
- **Super-like:** conta como like para o match (2+ votos), mas é o único voto revelado ao grupo em tempo real ("★ Fulano amou X").
- **Tipos de sala:** duas opções na criação:
  - **Sessão única** — sala descartável para decidir "o que assistir hoje".
  - **Modo contínuo** — sala persistente para grupos recorrentes, com matches acumulados ao longo do tempo.
- **Tipo de conteúdo:** uma sala é **ou de filmes ou de séries** — escolhido na criação; não mistura.
- **Escopo dos swipes:** por sala. O mesmo usuário pode participar de várias salas com avaliações independentes.
- **Catálogo exibido:** títulos populares/em alta por padrão; filtros por gênero, ano, streaming e nota mínima.
- **Onde assistir:** cada card/match exibe os **provedores de streaming** disponíveis no Brasil (via TMDB `/watch/providers`).
- **Fim da pilha:** quando os títulos acabam, mostrar tela de "fim da sessão" com os matches até o momento e opção de carregar mais.
- **Expiração de sala "sessão única":** o que vier primeiro — **7 dias de inatividade** ou **todos os participantes saírem**.
- **Reentrada de títulos (salas contínuas):** lançamentos novos entram no deck ao longo do tempo, e títulos rejeitados voltam à pilha após **1 mês** do descarte — período configurável pelo usuário (por sala).
- **Desfazer voto:** permitido apenas para o **último swipe** e somente se foi **para a esquerda (dislike)** — likes não podem ser desfeitos (evita matches órfãos).
- **Sessão anônima vs. conta:** permitir entrar na sala só com apelido (Firebase Anonymous Auth) para reduzir fricção. Login com **Google** é opcional — se o usuário já está anônimo, a conta Google é vinculada ao mesmo uid (preserva salas e histórico); se a conta já existe em outro uid, faz login nela.

## Fluxos

### Fluxo do criador da sala

`Home → Criar sala → Escolher tipo (filmes/séries) e modo (sessão única/contínuo) → Configurar filtros (opcional) → Compartilhar código → Swipe → Matches`

### Fluxo do convidado

`Abrir link / digitar código → Informar apelido → Swipe → Matches`

## Próximas evoluções (propostas)

Em discussão — ver [propostas/](./propostas/README.md):

- **Perfil, biblioteca e gestão de salas** — curtidas guardadas entre salas, traço de preferência de filmes/séries e painel de salas.
- **Conexões e duplas** — follow entre usuários; follow mútuo cria a sala da dupla já com os títulos que ambos curtiram, lista de matches e sugestões para assistir juntos.
- **Assistidos e reviews** — diário de assistidos, nota em estrelas e comentários, inclusive avaliação conjunta na sala.

## Perguntas abertas

Nenhuma pendente para o escopo atual. As perguntas das propostas estão em cada documento de [propostas/](./propostas/README.md).
