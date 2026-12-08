# API de Filmes — TMDB

## Por que TMDB

- Gratuita para uso não comercial (requer [chave de API](https://developer.themoviedb.org/docs/getting-started)).
- Catálogo completo: filmes, trending, gêneros, provedores de streaming, imagens em vários tamanhos.
- Rate limit generoso (~40 req/10s).

## Endpoints principais

| Uso                   | Endpoint                                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filmes em alta        | `GET /trending/movie/day` ou `/movie/popular`                                                                                                                          |
| Séries em alta        | `GET /trending/tv/day` ou `/tv/popular`                                                                                                                                |
| Descoberta c/ filtros | `GET /discover/movie` ou `/discover/tv` com `with_genres`, `primary_release_year`/`first_air_date_year`, `vote_average.gte`, `watch_region=BR`, `with_watch_providers` |
| Gêneros               | `GET /genre/movie/list` e `GET /genre/tv/list`                                                                                                                         |
| Detalhes              | `GET /movie/{id}` ou `GET /tv/{id}`                                                                                                                                    |
| Onde assistir         | `GET /movie/{id}/watch/providers` ou `GET /tv/{id}/watch/providers`                                                                                                    |
| Busca                 | `GET /search/movie` ou `GET /search/tv`                                                                                                                                |

> Cada sala é exclusivamente `movie` ou `tv` — o cliente usa o conjunto de endpoints correspondente ao `mediaType` da sala. Os resultados de `watch/providers` são denormalizados no doc do match para exibir "onde assistir" sem chamadas extras.

## Imagens

Base: `https://image.tmdb.org/t/p/{size}{poster_path}`

- Cards de swipe: `w500`
- Tela de match/detalhe: `w780`
- Backdrop (opcional): `w1280`

## Pontos de atenção

- **Chave da API:** exposta no cliente (read-only, ok para MVP). Para proteger, criar Cloud Function proxy `getDeck(roomId)` que monta a pilha server-side.
- **Paginação/feed:** a pilha do deck pode ser pré-carregada com `discover` paginado + filtros da sala; remover filmes já votados pelo usuário.
- **Localização:** `language=pt-BR` e `region=BR` nos requests.
- **Atribuição obrigatória:** exibir o logo TMDB no app (requisito dos termos).
- **Cache:** respostas de `discover`/`genre` podem ser cacheadas no service worker por algumas horas.

## Alternativas avaliadas

| API    | Prós             | Contras                            |
| ------ | ---------------- | ---------------------------------- |
| OMDb   | Muito simples    | Limite diário baixo, sem providers |
| TVmaze | Grátis sem chave | Só séries                          |
| Trakt  | Social           | Auth complexo, catálogo menor      |
