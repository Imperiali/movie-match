import type { MediaType } from '#lib/types';

export interface TmdbTitle {
	id: number;
	title?: string; // movie
	name?: string; // tv
	overview: string;
	poster_path: string | null;
	backdrop_path: string | null;
	release_date?: string; // movie
	first_air_date?: string; // tv
	vote_average: number;
	vote_count: number;
	genre_ids: number[];
	popularity: number;
	original_language?: string;
}

export interface TmdbPage<T> {
	page: number;
	results: T[];
	total_pages: number;
	total_results: number;
}

export interface TmdbGenre {
	id: number;
	name: string;
}

export interface TmdbWatchProvider {
	provider_id: number;
	provider_name: string;
	logo_path: string;
	display_priority: number;
}

export interface TmdbDetails extends Omit<TmdbTitle, 'genre_ids'> {
	genres: TmdbGenre[];
	tagline?: string;
	runtime?: number;
	number_of_seasons?: number;
}

export interface TmdbWatchProvidersResult {
	results: Record<
		string,
		{
			link: string;
			flatrate?: TmdbWatchProvider[];
			rent?: TmdbWatchProvider[];
			buy?: TmdbWatchProvider[];
		}
	>;
}

export interface DiscoverFilters {
	genres?: number[];
	minYear?: number;
	minRating?: number;
	providers?: number[];
	language?: string;
	page?: number;
	sortBy?: string;
}

export type { MediaType };
