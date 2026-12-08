import type { SwipeDirection, TasteProfile } from '#lib/types';
import { canonicalGenreId, genreName } from '#lib/tmdb/genres';

// Pesos por sinal (ver docs/propostas/01-perfil-e-salas.md §3).
export const SWIPE_WEIGHTS: Record<SwipeDirection, number> = {
	up: 2,
	right: 1,
	left: -0.5
};

/** Peso de uma nota de review (0,5–5). 3★ é neutro; meias estrelas interpolam. */
export function ratingWeight(rating: number): number {
	if (rating >= 4.5) return 2;
	if (rating >= 3.5) return 1;
	if (rating >= 2.5) return 0;
	if (rating >= 1.5) return -1;
	return -2;
}

export function decadeKey(year: number): string {
	return String(Math.floor(year / 10) * 10);
}

export const MIN_SWIPES_FOR_TASTE = 20;
export const DECAY_PERIOD_MS = 30 * 24 * 60 * 60 * 1000; // 30 dias
export const DECAY_FACTOR = 0.98;

/**
 * Fator de decaimento preguiçoso com base em `updatedAt`.
 * Aplicado na próxima escrita para refletir mudança de gosto ao longo do tempo.
 */
export function decayFactor(taste: TasteProfile, now = Date.now()): number {
	const updated = taste.updatedAt?.toMillis?.() ?? now;
	const periods = Math.floor((now - updated) / DECAY_PERIOD_MS);
	return periods > 0 ? Math.pow(DECAY_FACTOR, periods) : 1;
}

/** Scores normalizados em [-1, 1] dividindo pelo maior |score|. */
export function normalizedScores(scores: Record<string, number>): Record<string, number> {
	const max = Math.max(0, ...Object.values(scores).map(Math.abs));
	if (!max) return {};
	return Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, v / max]));
}

export interface AffinityTitle {
	genreIds: number[];
	year?: number;
	originalLanguage?: string;
}

/**
 * Afinidade de um título com um traço (0,7 gênero + 0,2 década + 0,1 idioma).
 * Retorna valor em ~[-1, 1]; traço vazio retorna 0.
 */
export function affinity(taste: TasteProfile | null, title: AffinityTitle): number {
	if (!taste || !taste.swipes) return 0;
	const genres = normalizedScores(taste.genreScores);
	const decades = normalizedScores(taste.decadeScores);
	const languages = normalizedScores(taste.languageScores);
	const genreMean = title.genreIds.length
		? title.genreIds.reduce((sum, g) => sum + (genres[String(g)] ?? 0), 0) / title.genreIds.length
		: 0;
	const decade = title.year ? (decades[decadeKey(title.year)] ?? 0) : 0;
	const language = title.originalLanguage ? (languages[title.originalLanguage] ?? 0) : 0;
	return 0.7 * genreMean + 0.2 * decade + 0.1 * language;
}

/** Média de afinidades (sala com várias pessoas ignora quem ainda não tem traço). */
export function meanAffinity(tastes: (TasteProfile | null)[], title: AffinityTitle): number {
	const valid = tastes.filter((t): t is TasteProfile => !!t && t.swipes > 0);
	if (!valid.length) return 0;
	return valid.reduce((sum, t) => sum + affinity(t, title), 0) / valid.length;
}

export interface CombinedTaste {
	swipes: number;
	likes: number;
	superLikes: number;
	dislikes: number;
	likeRate: number; // likes / swipes
	genreScores: Record<string, number>; // ids canônicos
	decadeScores: Record<string, number>;
	languageScores: Record<string, number>;
}

function addScaled(
	target: Record<string, number>,
	source: Record<string, number>,
	scale: number
): void {
	for (const [key, value] of Object.entries(source)) {
		target[key] = (target[key] ?? 0) + value * scale;
	}
}

/**
 * Combina os traços de filmes e séries para exibição, ponderando pelo volume
 * de swipes de cada um. Gêneros passam pelo id canônico; décadas e idiomas
 * somam direto (mesma chave nos dois tipos).
 */
export function combineTastes(movie: TasteProfile | null, tv: TasteProfile | null): CombinedTaste {
	const movieSwipes = movie?.swipes ?? 0;
	const tvSwipes = tv?.swipes ?? 0;
	const total = movieSwipes + tvSwipes;
	const genreScores: Record<string, number> = {};
	const decadeScores: Record<string, number> = {};
	const languageScores: Record<string, number> = {};

	for (const [taste, mediaType, weight] of [
		[movie, 'movie', total ? movieSwipes / total : 0],
		[tv, 'tv', total ? tvSwipes / total : 0]
	] as const) {
		if (!taste || !weight) continue;
		const canonical: Record<string, number> = {};
		for (const [id, score] of Object.entries(taste.genreScores)) {
			const key = String(canonicalGenreId(mediaType, Number(id)));
			canonical[key] = (canonical[key] ?? 0) + score;
		}
		addScaled(genreScores, normalizedScores(canonical), weight);
		addScaled(decadeScores, normalizedScores(taste.decadeScores), weight);
		addScaled(languageScores, normalizedScores(taste.languageScores), weight);
	}

	const likes = (movie?.likes ?? 0) + (tv?.likes ?? 0);
	return {
		swipes: total,
		likes,
		superLikes: (movie?.superLikes ?? 0) + (tv?.superLikes ?? 0),
		dislikes: (movie?.dislikes ?? 0) + (tv?.dislikes ?? 0),
		likeRate: total ? likes / total : 0,
		genreScores,
		decadeScores,
		languageScores
	};
}

export interface TasteGenre {
	id: number;
	name: string;
	percent: number; // score normalizado 0–100%
}

export function topGenres(combined: CombinedTaste, limit = 3): TasteGenre[] {
	return Object.entries(combined.genreScores)
		.map(([id, score]) => ({ id: Number(id), name: genreName(Number(id)), percent: score * 100 }))
		.filter((g) => g.percent > 0)
		.sort((a, b) => b.percent - a.percent)
		.slice(0, limit);
}

export function topDecades(combined: CombinedTaste, limit = 2): string[] {
	return Object.entries(combined.decadeScores)
		.filter(([, score]) => score > 0)
		.sort((a, b) => b[1] - a[1])
		.slice(0, limit)
		.map(([decade]) => `anos ${decade.slice(2)}`);
}

/** Rótulo do perfil: maior gênero + taxa de like (lista fechada, sem IA). */
export function tasteLabel(combined: CombinedTaste): string {
	const top = topGenres(combined, 1)[0];
	if (!top) return '';
	const picky = combined.likeRate < 0.3;
	const easygoing = combined.likeRate > 0.7;
	const suffix = picky ? ' exigente' : easygoing ? ' eclético' : '';
	return `Fã de ${top.name.toLowerCase()}${suffix}`;
}
