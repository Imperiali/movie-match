# Proposta 02 — Conexões (follow), salas em dupla e grupos fixos

## Problema

O principal uso do app é recorrente entre as mesmas pessoas (casal, melhor amigo). Hoje, toda vez é preciso criar sala, compartilhar código e votar de novo títulos que os dois já curtiram em outras salas. Não existe relação persistente entre usuários.

## Proposta

### 1. Conexões

- Um usuário com conta pode **seguir** outro. Quando **ambos se seguem**, eles formam uma **conexão mútua** (chamada de "dupla" na interface).
- **Formas de encontrar alguém:**
  - Link/QR de perfil: `/u/[handle]` com botão "Seguir".
  - Busca por @handle exato (sem busca aberta por nome, para evitar descoberta indesejada).
  - **"Pessoas das suas salas"**: sugestão de quem já dividiu sala com você — é a fonte mais natural de conexões.
- **Seguir é unilateral (modelo Instagram), mas sem efeito até ser mútuo.** Seguir alguém não dá acesso a nada além do perfil público; a sala da dupla e a interseção de curtidas só existem com follow mútuo. Isso evita a necessidade de um fluxo de "pedido de amizade" separado: seguir de volta é o aceite.
- **Bloquear** remove o follow nos dois sentidos e impede novos follows e convites.
- **Deixar de seguir** desfaz a dupla: a sala da dupla é **arquivada** (não apagada); se voltarem a se seguir, ela é reativada com o histórico.
- Requer conta Google nos dois lados. Anônimos veem o CTA "Entre com Google para seguir".

### 2. Sala da dupla (criada automaticamente)

Ao se formar uma conexão mútua, o app cria a **sala da dupla**:

- `kind: 'duo'`, `mode: 'continuous'`, exatamente 2 membros, sem código de convite (não se entra por link).
- **Uma sala por tipo de mídia** (respeitando a regra "sala é só filmes ou só séries"): a de filmes é criada junto com a conexão; a de séries é criada preguiçosamente na primeira vez em que um dos dois abrir a aba "Séries" da dupla. Na interface, as duas aparecem como uma só tela com abas.
- **ID determinístico** (`duo_{uidMenor}_{uidMaior}_{mediaType}`): impede salas duplicadas mesmo que os dois se sigam ao mesmo tempo.
- **Semeada com matches**: no momento da criação, todos os títulos que **ambos já têm na biblioteca** (proposta 01) viram matches com `origin: 'library'`. A dupla abre a sala e já encontra uma lista pronta.
- Daí em diante funciona como uma sala contínua normal: deck, swipes ocultos, match com 2 likes, reciclagem de rejeitados.
- **Sincronização contínua**: quando um dos dois curte algo **em qualquer outra sala** ou via "♥ Quero ver", e o outro já tem aquele título na biblioteca, o match aparece na sala da dupla (`origin: 'library'`). Assim a lista da dupla cresce sozinha.
- **Deck da dupla prioriza** títulos que um dos dois já curtiu em outro lugar (sem revelar quem) — encurta o caminho até o match.

### 3. Privacidade da interseção

Revelar "o que ambos curtiram" vaza informação dos votos, que hoje são ocultos. Regras propostas:

- Só a **interseção** é revelada, nunca a biblioteca completa do outro (a menos que ele tenha `libraryVisibility` ≥ `mutuals`).
- Cada usuário tem a opção **"Usar minhas curtidas para encontrar matches com minhas duplas"** (padrão: ligado, com explicação no momento de seguir de volta). Se um dos dois desligar, a sala da dupla começa vazia e só gera matches por swipes feitos nela.
- Super-likes continuam sendo o único sinal individual exibido ("★ Fulano amou X"), como já acontece nas salas.

> **Restrição técnica:** a interseção totalmente privada (nenhum cliente consulta a biblioteca do outro) exige Cloud Function — plano Blaze, que está **em standby** (ver Decisões). Enquanto isso, a interseção usa a **opção B**: `get` pontual (sem `list`) na biblioteca da conexão mútua que optou por compartilhar. O cliente percorre a própria biblioteca e pergunta "o outro também curtiu este título?", sem conseguir listar a biblioteca do outro. Limitação aceita: quem é conexão mútua pode "sondar" títulos específicos. Isso é explicado na tela de consentimento e deixa de existir quando a lógica for para a Function. Ver [../tecnico/modelo-de-dados-social.md](../tecnico/modelo-de-dados-social.md#interseção-de-bibliotecas).

### 4. Grupos fixos (3+ pessoas)

Mesma ideia da dupla para grupos recorrentes (família, turma de amigos), com algumas diferenças:

- **Criação explícita, não automática**: qualquer usuário com conta cria um grupo fixo e convida **conexões mútuas suas**. O convidado precisa aceitar (entrar num grupo não é efeito colateral de seguir). Tamanho: 3 a 8 membros.
- `kind: 'crew'` (`'group'` já é o nome das salas comuns no modelo de dados), `mode: 'continuous'`, sem código de convite, ID gerado (não determinístico). Assim como na dupla, uma sala por tipo de mídia (filmes criada junto, séries criada na primeira abertura da aba), exibidas como uma tela com abas.
- **Critério de match da semeadura**: o mesmo das salas, **2+ curtidas de membros distintos**. Um título que dois membros já têm na biblioteca vira match `origin: 'library'`; os `voterIds` acumulam conforme outros membros também tenham curtido.
- **Semeadura por pares mútuos**: com a opção B, cada cliente só consegue checar a biblioteca de quem é conexão mútua sua. Por isso a semeadura é **incremental**: quando um membro abre o grupo pela primeira vez (ou entra nele), o cliente dele cruza a própria biblioteca com a de cada membro que é conexão mútua dele e tem `shareLikesWithDuos` ligado. Pares que não se seguem mutuamente não geram matches de biblioteca entre si, só pelos swipes feitos no grupo.
- **Sincronização contínua** igual à da dupla: um like em qualquer lugar é checado contra os membros mútuos de cada grupo do usuário (1 `get` por membro elegível; teto de grupos sincronizados por usuário para limitar o custo).
- **Privacidade**: mesmas regras da dupla. Como o match exige só 2 dos N membros, a lista não mostra **quem** curtiu (só "da biblioteca"), a não ser o super-like, que continua público.
- **Saída**: sair do grupo remove a pessoa de `participants`; matches já formados continuam. Deixar de seguir outro membro não tira ninguém do grupo, apenas interrompe a semeadura daquele par. Bloquear um membro faz sair do grupo (o grupo não pode juntar duas pessoas que se bloquearam).
- **Sugestões e compatibilidade** (seções 6 e 7) valem também para grupos: a pontuação usa a média das afinidades de todos os membros, com penalidade se algum deles tiver afinidade negativa. A compatibilidade continua sendo exibida por par.

### 5. Lista de matches

- **Na sala da dupla**: a lista de matches atual (`MatchList`), com selo de origem ("da biblioteca" vs. "votado aqui"), filtros por gênero/streaming e ordenação por **compatibilidade** (abaixo).
- **Tela global "Matches"** (nova aba na navegação): todos os matches não assistidos de todas as salas, duplas e grupos fixos, agrupados por pessoa/sala. Responde à pergunta "o que eu tenho pendente para ver com alguém?".
- Ações em cada match: ver detalhe, **"Vamos ver esse"** (marca como próximo da fila), **marcar assistido** (abre o fluxo de review — proposta 03), **dispensar** (sai da lista sem marcar assistido).

### 6. Sugestões "Para assistir juntos"

Além dos matches (garantidos: os dois curtiram), a dupla ganha uma lista de **sugestões** de títulos que nenhum dos dois votou mas que provavelmente agradam aos dois.

**Geração de candidatos:**

1. `GET /{mediaType}/{id}/recommendations` do TMDB para os matches da dupla (até 10 matches mais recentes/melhor avaliados).
2. `discover` com os **gêneros em comum** do traço dos dois e `with_watch_providers` = provedores que ambos usam (inferidos do traço ou configurados no perfil).
3. Excluir: títulos já votados por qualquer um dos dois na sala da dupla, assistidos por qualquer um (proposta 03) e já presentes nos matches.

**Pontuação (sugestão):**

```
score = 0,45 · afinidade(traçoA, título)
      + 0,45 · afinidade(traçoB, título)
      + 0,10 · nota_TMDB_normalizada
      − penalidade se a afinidade de um dos dois for negativa
```

Usar a **média com penalidade** (e não só a soma) evita sugerir algo que um adora e o outro detesta. `afinidade` é o produto escalar normalizado entre os gêneros/década/idioma do título e o traço do usuário.

**Exibição:** carrossel "Para assistir juntos" no topo da sala da dupla, com explicação curta ("porque vocês curtiram _Duna_" / "suspense é o gênero favorito dos dois"). Um toque em "♥" conta como like dentro da sala da dupla; quando o outro também der like, vira match.

### 7. Compatibilidade

- **Score de compatibilidade** (0–100%) exibido no perfil de uma conexão: similaridade de cosseno entre os vetores de gênero dos traços, combinada com a taxa de interseção (`|curtidas em comum| / |menor biblioteca|`).
- Mostrar também "gêneros em comum" e "onde vocês divergem".
- Mínimo de 20 swipes de cada lado para exibir.

## Fluxos

```
Perfil de B (link ou "pessoas das suas salas") → Seguir
  → B recebe aviso "A começou a seguir você" → Seguir de volta
  → Conexão mútua → Sala da dupla (filmes) criada e semeada
  → Ambos abrem: "Vocês já têm 12 matches!" → lista + sugestões + deck
```

## Notificações

- Novo seguidor, conexão formada, convite para grupo fixo, novo match na dupla ou no grupo: **só dentro do app (badge)**. Push depende de FCM + Function (plano Blaze), que está em standby.

## Métricas de sucesso

- % de usuários com conta que formam ao menos uma dupla.
- Matches por dupla nas primeiras 24h (semeados vs. votados).
- % de sugestões que viram match.
- Retenção semanal de duplas vs. usuários sem dupla.

## Decisões

1. **Seguir é unilateral (modelo Instagram).** Não há fluxo de pedido/aceite: seguir de volta é o aceite, e efeitos (sala da dupla, interseção) só existem no follow mútuo.
2. **Grupos fixos (3+ pessoas) entram na proposta** com a mesma lógica de semeadura da dupla e critério de 2+ curtidas da biblioteca (seção 4).
3. **Plano Blaze em standby.** Por enquanto não migramos, e tudo o que depende de Cloud Functions fica para depois: interseção totalmente privada (opção A), notificações push e match via Function (antirruído). A interseção roda no cliente com a opção B; a lógica fica isolada em `src/lib/firebase/duos.ts` para ser movida para a Function sem mudar o modelo de dados quando o Blaze for aprovado.
