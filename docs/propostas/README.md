# Propostas de evolução

Propostas de produto ainda **não implementadas**. Cada documento descreve problema, proposta, regras de negócio sugeridas, impacto técnico e perguntas em aberto. O detalhamento de dados e regras de segurança está consolidado em [../tecnico/modelo-de-dados-social.md](../tecnico/modelo-de-dados-social.md).

| #   | Proposta                                                       | Resumo                                                                                            |
| --- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 01  | [Perfil, biblioteca e gestão de salas](./01-perfil-e-salas.md) | Perfil de usuário, biblioteca de curtidas entre salas, "traço" de preferência e painel de salas   |
| 02  | [Conexões, duplas e grupos fixos](./02-conexoes-e-duplas.md)   | Follow entre usuários, sala automática da dupla já com matches, grupos fixos, matches e sugestões |
| 03  | [Assistidos e reviews](./03-assistidos-e-reviews.md)           | Diário de assistidos, estrelas, comentários, importação de histórico e retroalimentação do gosto  |

## Ordem sugerida

```
01 Perfil + biblioteca ──► 02 Conexões e duplas ──► 03 Assistidos e reviews
        │                          ▲                         │
        └──── traço de gosto ──────┘◄──── notas refinam ─────┘
```

A proposta 01 é pré-requisito das demais: sem a biblioteca de curtidas por usuário não há como semear a sala da dupla nem calcular compatibilidade. A 03 pode começar em paralelo à 02 (o "marcar assistido" já existe nos matches), mas só atinge todo o potencial quando as notas alimentam o traço de gosto.

## Princípios que as propostas preservam

- **Votos ocultos nas salas continuam ocultos.** A biblioteca é privada por padrão; o que é compartilhado com conexões é opt-in e, sempre que possível, só a **interseção** (o que ambos curtiram), nunca a lista completa do outro.
- **Baixa fricção continua.** Entrar numa sala com apelido (anônimo) segue funcionando. Recursos sociais (perfil público, follow, reviews públicas) exigem conta Google.
- **Nada se perde ao criar conta.** Como hoje, o anônimo é vinculado ao Google mantendo o `uid` — biblioteca, traço e assistidos acompanham.
