import { PUBLIC_TMDB_API_KEY } from '$app/env/public';
import type { MediaType } from '#lib/types';
import type {
	DiscoverFilters,
	TmdbDetails,
	TmdbGenre,
	TmdbPage,
	TmdbTitle,
	TmdbWatchProvider,
	TmdbWatchProvidersResult
} from './types';

const BASE_URL = 'https://api.themoviedb.org/3';
export const IMAGE_BASE = 'https://image.tmdb.org/t/p';

const DEFAULT_LANGUAGE = 'pt-BR';
const DEFAULT_REGION = 'BR';

async function request<T>(path: string, params: Record<string, string | number> = {}): Promise<T> {
	const url = new URL(`${BASE_URL}${path}`);
	url.searchParams.set('api_key', PUBLIC_TMDB_API_KEY);
	for (const [key, value] of Object.entries(params)) {
		url.searchParams.set(key, String(value));
	}
	const response = await fetch(url);
	if (!response.ok) {
		throw new Error(`TMDB ${response.status}: ${path}`);
	}
	return response.json() as Promise<T>;
}

export function posterUrl(path: string | null, size: 'w185' | 'w500' | 'w780' = 'w500'): string {
	return path ? `${IMAGE_BASE}/${size}${path}` : '';
}

export function logoUrl(path: string): string {
	return `${IMAGE_BASE}/w92${path}`;
}

/** Ano de lançamento/estreia do título (filmes e séries usam campos diferentes). */
export function titleYear(
	title: Pick<TmdbTitle, 'release_date' | 'first_air_date'>
): number | undefined {
	const date = title.release_date ?? title.first_air_date;
	const year = date ? Number(date.slice(0, 4)) : NaN;
	return Number.isFinite(year) ? year : undefined;
}

export function discover(
	mediaType: MediaType,
	filters: DiscoverFilters = {}
): Promise<TmdbPage<TmdbTitle>> {
	const params: Record<string, string | number> = {
		language: filters.language ?? DEFAULT_LANGUAGE,
		watch_region: DEFAULT_REGION,
		sort_by: filters.sortBy ?? 'popularity.desc',
		page: filters.page ?? 1,
		'vote_count.gte': 50 // evita títulos obscuros sem pôster/sinopse
	};
	// "|" = OU na TMDB: basta o título ter um dos gêneros escolhidos ("," exigiria todos).
	if (filters.genres?.length) params.with_genres = filters.genres.join('|');
	if (filters.minRating) params['vote_average.gte'] = filters.minRating;
	if (filters.providers?.length) params.with_watch_providers = filters.providers.join('|');
	if (filters.minYear) {
		params[mediaType === 'movie' ? 'primary_release_date.gte' : 'first_air_date.gte'] =
			`${filters.minYear}-01-01`;
	}
	return request(`/discover/${mediaType}`, params);
}

export function trending(mediaType: MediaType, page = 1): Promise<TmdbPage<TmdbTitle>> {
	return request(`/trending/${mediaType}/day`, { language: DEFAULT_LANGUAGE, page });
}

// Cache em memória: abrir o modal de um título já buscado é instantâneo e
// permite pré-aquecer os detalhes do card no topo do deck.
const providersCache = new Map<string, Promise<TmdbWatchProvider[]>>();
const detailsCache = new Map<string, Promise<TmdbDetails>>();
const genresCache = new Map<string, Promise<{ genres: TmdbGenre[] }>>();

export function genres(mediaType: MediaType): Promise<{ genres: TmdbGenre[] }> {
	return cached(genresCache, mediaType, () =>
		request(`/genre/${mediaType}/list`, { language: DEFAULT_LANGUAGE })
	);
}

function cached<T>(cache: Map<string, Promise<T>>, key: string, fetcher: () => Promise<T>) {
	let cachedPromise = cache.get(key);
	if (!cachedPromise) {
		cachedPromise = fetcher();
		cache.set(key, cachedPromise);
		cachedPromise.catch(() => cache.delete(key));
	}
	return cachedPromise;
}

export function watchProviders(mediaType: MediaType, id: number): Promise<TmdbWatchProvider[]> {
	return cached(providersCache, `${mediaType}_${id}`, () =>
		request<TmdbWatchProvidersResult>(`/${mediaType}/${id}/watch/providers`).then(
			(data) => data.results?.[DEFAULT_REGION]?.flatrate ?? []
		)
	);
}

/** Recomendações do TMDB a partir de um título (sugestões da dupla). */
export function recommendations(
	mediaType: MediaType,
	id: number,
	page = 1
): Promise<TmdbPage<TmdbTitle>> {
	return request(`/${mediaType}/${id}/recommendations`, {
		language: DEFAULT_LANGUAGE,
		page
	});
}

/** Busca por nome (+ ano opcional) — casamento de títulos importados. */
export function searchTitle(
	mediaType: MediaType,
	query: string,
	year?: number
): Promise<TmdbPage<TmdbTitle>> {
	const params: Record<string, string | number> = {
		language: DEFAULT_LANGUAGE,
		query,
		include_adult: 'false'
	};
	if (year) params[mediaType === 'movie' ? 'year' : 'first_air_date_year'] = year;
	return request(`/search/${mediaType}`, params);
}

/** Resolve um IMDb id (tt123) para o título TMDB — casamento exato. */
export async function findByImdbId(imdbId: string): Promise<TmdbTitle | null> {
	const data = await request<{
		movie_results?: TmdbTitle[];
		tv_results?: TmdbTitle[];
	}>(`/find/${imdbId}`, { external_source: 'imdb_id' });
	return data.movie_results?.[0] ?? data.tv_results?.[0] ?? null;
}

export function details(mediaType: MediaType, id: number): Promise<TmdbDetails> {
	return cached(detailsCache, `${mediaType}_${id}`, () =>
		request(`/${mediaType}/${id}`, { language: DEFAULT_LANGUAGE })
	);
}

export function streamingProviders(
	mediaType: MediaType
): Promise<{ results: TmdbWatchProvider[] }> {
	return request(`/watch/providers/${mediaType}`, {
		language: DEFAULT_LANGUAGE,
		watch_region: DEFAULT_REGION
	});
}
