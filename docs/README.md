# Movie Match — Documentação

Catálogo colaborativo de filmes para grupos de duas ou mais pessoas decidirem o que assistir, com dinâmica estilo "Tinder": arraste para a direita (interesse) ou esquerda (sem interesse). Quando todos (ou dois, conforme regra da sala) curtem o mesmo filme, ele entra na lista de matches do grupo.

## Stack (decisões iniciais)

- **Frontend:** Svelte (SvelteKit) como PWA
- **Backend:** Firebase (Auth, Firestore, Cloud Functions quando necessário)
- **Catálogo de filmes:** API pública — [TMDB](https://www.themoviedb.org/documentation/api) (gratuita, requer chave de API)

## Índice

| Documento                                                                | Conteúdo                                                                       |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| [produto.md](./produto.md)                                               | Visão do produto, personas, fluxos e regras de negócio                         |
| [tecnico/arquitetura.md](./tecnico/arquitetura.md)                       | Arquitetura geral, decisões técnicas e estrutura do projeto                    |
| [tecnico/modelo-de-dados.md](./tecnico/modelo-de-dados.md)               | Modelo de dados no Firestore e regras de segurança                             |
| [tecnico/api-filmes.md](./tecnico/api-filmes.md)                         | Integração com a API de filmes (TMDB)                                          |
| [tecnico/pwa.md](./tecnico/pwa.md)                                       | Requisitos de PWA: manifest, service worker, offline                           |
| [tecnico/modelo-de-dados-social.md](./tecnico/modelo-de-dados-social.md) | Proposta de dados/regras para perfil, conexões e reviews                       |
| [roadmap.md](./roadmap.md)                                               | Fases de desenvolvimento e backlog                                             |
| [propostas/](./propostas/README.md)                                      | Propostas de evolução: perfil e salas, conexões e duplas, assistidos e reviews |
