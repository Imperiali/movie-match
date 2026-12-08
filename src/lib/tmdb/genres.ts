import type { MediaType } from '#lib/types';

// Equivalência movie ↔ tv do TMDB para o traço combinado (ver
// docs/tecnico/modelo-de-dados-social.md). O id canônico é o da série quando
// há equivalente; gêneros sem par passam com o próprio id.
const MOVIE_TO_TV: Record<number, number> = {
	28: 10759, // Ação → Action & Adventure (junto de 12)
	12: 10759, // Aventura → Action & Adventure
	878: 10765, // Ficção científica → Sci-Fi & Fantasy (junto de 14)
	14: 10765, // Fantasia → Sci-Fi & Fantasy
	10752: 10768 // Guerra → War & Politics
};

export function canonicalGenreId(mediaType: MediaType, genreId: number): number {
	return mediaType === 'movie' ? (MOVIE_TO_TV[genreId] ?? genreId) : genreId;
}

// Representante preferido de cada id unificado ao voltar para gêneros de filme
// (ex.: 10759 "Action & Adventure" vira 28 "Ação" numa sala de filmes).
const CANONICAL_TO_MOVIE: Record<number, number> = {
	10759: 28,
	10765: 878,
	10768: 10752
};

/** Converte um id canônico (do traço combinado) para o id válido daquele tipo. */
export function canonicalToGenreId(mediaType: MediaType, canonical: number): number {
	return mediaType === 'movie' ? (CANONICAL_TO_MOVIE[canonical] ?? canonical) : canonical;
}

// Nomes pt-BR dos ids canônicos (união dos gêneros de filme e série).
export const GENRE_NAMES: Record<number, string> = {
	10759: 'Ação e aventura',
	16: 'Animação',
	35: 'Comédia',
	80: 'Crime',
	99: 'Documentário',
	18: 'Drama',
	10751: 'Família',
	10762: 'Infantil',
	9648: 'Mistério',
	10763: 'Notícias',
	10764: 'Reality',
	10765: 'Sci-fi e fantasia',
	10766: 'Novela',
	10767: 'Talk show',
	10768: 'Guerra e política',
	37: 'Faroeste',
	// Exclusivos de filme
	10402: 'Música',
	10749: 'Romance',
	53: 'Suspense',
	27: 'Terror',
	36: 'História',
	10770: 'Filme de TV'
};

export function genreName(id: number): string {
	return GENRE_NAMES[id] ?? `Gênero ${id}`;
}
