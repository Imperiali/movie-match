import { collection, doc, getDoc, getDocs, orderBy, query, where } from 'firebase/firestore';
import { db } from '#lib/firebase/app';
import { affinity, normalizedScores } from '#lib/taste';
import { discover, recommendations } from '#lib/tmdb/client';
import { genreName } from '#lib/tmdb/genres';
import type { TmdbTitle } from '#lib/tmdb/types';
import type { MediaType, RoomMatch, TasteProfile } from '#lib/types';

export interface DuoSuggestion {
	title: TmdbTitle;
	score: number;
	reason: string;
}

/**
 * Similaridade de cosseno entre os vetores de gênero normalizados dos dois
 * traços (0–1). Sem gêneros em algum lado, retorna 0.
 */
export function genreCosine(a: TasteProfile | null, b: TasteProfile | null): number {
	if (!a || !b) return 0;
	const va = normalizedScores(a.genreScores);
	const vb = normalizedScores(b.genreScores);
	let dot = 0;
	let na = 0;
	let nb = 0;
	for (const [k, v] of Object.entries(va)) {
		dot += v * (vb[k] ?? 0);
		na += v * v;
	}
	for (const v of Object.values(vb)) nb += v * v;
	return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

export interface Compatibility {
	score: number; // 0–100
	commonGenres: string[];
	divergentGenres: string[];
	intersectionRate: number; // 0–1
}

/**
 * Compatibilidade da dupla: 70% cosseno de gêneros + 30% taxa de interseção
 * das bibliotecas. Só faz sentido com >= 20 swipes de cada lado.
 */
export function compatibility(
	tasteA: TasteProfile | null,
	tasteB: TasteProfile | null,
	intersectionRate: number
): Compatibility {
	const cosine = genreCosine(tasteA, tasteB);
	const score = Math.round(100 * (0.7 * Math.max(0, cosine) + 0.3 * intersectionRate));

	const ga = normalizedScores(tasteA?.genreScores ?? {});
	const gb = normalizedScores(tasteB?.genreScores ?? {});
	const ids = new Set([...Object.keys(ga), ...Object.keys(gb)]);
	const common: [number, number][] = [];
	const divergent: [number, number][] = [];
	for (const id of ids) {
		const diff = (ga[id] ?? 0) - (gb[id] ?? 0);
		if ((ga[id] ?? 0) > 0.3 && (gb[id] ?? 0) > 0.3)
			common.push([Math.min(ga[id], gb[id]), Number(id)]);
		else if (Math.abs(diff) > 0.5) divergent.push([Math.abs(diff), Number(id)]);
	}
	common.sort((x, y) => y[0] - x[0]);
	divergent.sort((x, y) => y[0] - x[0]);
	return {
		score,
		commonGenres: common.slice(0, 3).map(([, id]) => genreName(id)),
		divergentGenres: divergent.slice(0, 2).map(([, id]) => genreName(id)),
		intersectionRate
	};
}

/**
 * Sugestões "Para assistir juntos": recomendações dos matches recentes bem
 * avaliados + discover com gêneros/providers comuns. Exclui votados por
 * qualquer um na sala, assistidos e matches já existentes.
 */
export async function duoSuggestions(
	roomId: string,
	mediaType: MediaType,
	tastes: (TasteProfile | null)[],
	excludeIds: Set<number>,
	limit = 12
): Promise<DuoSuggestion[]> {
	const matchesSnap = await getDocs(
		query(
			collection(db, 'rooms', roomId, 'matches'),
			where('watched', '==', false),
			orderBy('matchedAt', 'desc')
		)
	);
	const matches = matchesSnap.docs.map((d) => d.data() as RoomMatch);
	for (const m of matches) excludeIds.add(m.movieId);

	const candidates = new Map<number, { title: TmdbTitle; reason: string }>();

	// Recomendações dos 3 matches mais recentes
	for (const match of matches.slice(0, 3)) {
		const recs = await recommendations(mediaType, match.movieId).catch(() => null);
		for (const t of recs?.results.slice(0, 10) ?? []) {
			if (excludeIds.has(t.id)) continue;
			if (!candidates.has(t.id)) {
				candidates.set(t.id, { title: t, reason: `porque vocês curtiram ${match.title}` });
			}
		}
	}

	// Discover com gêneros positivos comuns a todos os traços
	const vectors = tastes.map((t) => normalizedScores(t?.genreScores ?? {}));
	const commonGenres = Object.keys(vectors[0] ?? {})
		.filter((k) => vectors.every((v) => (v[k] ?? 0) > 0.3))
		.sort((x, y) => {
			const sumY = vectors.reduce((s, v) => s + (v[y] ?? 0), 0);
			const sumX = vectors.reduce((s, v) => s + (v[x] ?? 0), 0);
			return sumY - sumX;
		})
		.slice(0, 3)
		.map(Number);
	if (commonGenres.length) {
		const page = await discover(mediaType, { genres: commonGenres }).catch(() => null);
		const names = commonGenres.map(genreName).join(', ');
		for (const t of page?.results ?? []) {
			if (excludeIds.has(t.id) || candidates.has(t.id)) continue;
			candidates.set(t.id, { title: t, reason: `gêneros em comum: ${names}` });
		}
	}

	return [...candidates.values()]
		.map(({ title, reason }) => {
			// Média das afinidades com penalidade quando alguém diverge (§4/§6).
			const scores = tastes.map((t) =>
				affinity(t, {
					genreIds: title.genre_ids,
					originalLanguage: title.original_language
				})
			);
			const mean = scores.reduce((s, v) => s + v, 0) / (scores.length || 1);
			const tmdb = (title.vote_average ?? 0) / 10;
			const penalty = Math.min(...scores) < -0.3 ? 0.4 : 0;
			return { title, reason, score: 0.9 * mean + 0.1 * tmdb - penalty };
		})
		.sort((x, y) => y.score - x.score)
		.slice(0, limit);
}

/**
 * Ids a excluir das sugestões: meus swipes visíveis (próprios + super-likes
 * alheios) mais tudo que já tem like no tally da sala.
 */
export async function votedInRoom(roomId: string): Promise<Set<number>> {
	const ids = new Set<number>();
	const [swipes, tally] = await Promise.all([
		getDocs(collection(db, 'rooms', roomId, 'swipes')),
		getDocs(collection(db, 'rooms', roomId, 'tally'))
	]);
	for (const d of swipes.docs) {
		const movieId = Number(d.id.split('_').pop());
		if (Number.isFinite(movieId)) ids.add(movieId);
	}
	for (const d of tally.docs) ids.add(Number(d.id));
	return ids;
}

/** Traço de um usuário para o tipo de mídia (null se ainda não existe). */
export async function getTaste(uid: string, mediaType: MediaType): Promise<TasteProfile | null> {
	const snap = await getDoc(doc(db, 'users', uid, 'taste', mediaType));
	return snap.exists() ? (snap.data() as TasteProfile) : null;
}
