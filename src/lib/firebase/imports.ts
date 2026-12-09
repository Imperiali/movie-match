import {
	collection,
	doc,
	getDoc,
	increment,
	serverTimestamp,
	setDoc,
	updateDoc,
	writeBatch
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { libraryKey } from './library';
import { watchedKey } from './watched';
import { details, findByImdbId, searchTitle, titleYear } from '#lib/tmdb/client';
import { decadeKey, ratingWeight } from '#lib/taste';
import type { TmdbTitle } from '#lib/tmdb/types';
import type { MediaType } from '#lib/types';
import type { ImportedItem } from '#lib/import/parse';

export const IMPORT_CAP = 3000; // teto diário do plano Spark (1 escrita por título)
const MATCH_BATCH = 8; // requisições TMDB em paralelo
const WRITE_BATCH = 400; // limite de operações por commit do Firestore
const CACHE_KEY = 'mm-import-match-cache';

export interface MatchedItem {
	item: ImportedItem;
	tmdb?: TmdbTitle;
	mediaType: MediaType;
	candidates?: TmdbTitle[]; // precisa de revisão manual
	status: 'auto' | 'review' | 'unmatched';
}

const matchCache: Map<string, { id: number; mediaType: MediaType } | null> = new Map(
	JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]') as [
		string,
		{ id: number; mediaType: MediaType } | null
	][]
);

function saveCache(): void {
	localStorage.setItem(CACHE_KEY, JSON.stringify([...matchCache.entries()].slice(-3000)));
}

async function matchOne(item: ImportedItem): Promise<MatchedItem> {
	const cached = matchCache.get(item.key);
	if (cached !== undefined) {
		if (!cached) return { item, mediaType: item.mediaType ?? 'movie', status: 'unmatched' };
		const d = await details(cached.mediaType, cached.id).catch(() => undefined);
		if (d) {
			const tmdb = { ...d, genre_ids: d.genres.map((g) => g.id) } as TmdbTitle;
			return { item, tmdb, mediaType: cached.mediaType, status: 'auto' };
		}
	}

	// ID exato (IMDb): casamento direto.
	if (item.imdbId) {
		const found = await findByImdbId(item.imdbId).catch(() => null);
		if (found) {
			const mediaType = item.mediaType ?? (found.title ? 'movie' : 'tv');
			matchCache.set(item.key, { id: found.id, mediaType });
			return { item, tmdb: found, mediaType, status: 'auto' };
		}
		matchCache.set(item.key, null);
		return { item, mediaType: item.mediaType ?? 'movie', status: 'unmatched' };
	}

	// Nome+ano (Letterboxd): aceita automaticamente quando um único resultado
	// tem o mesmo ano (±1); o resto vai para revisão.
	const mediaType = item.mediaType ?? 'movie';
	const page = await searchTitle(mediaType, item.title, item.year).catch(() => null);
	const results = page?.results.slice(0, 6) ?? [];
	const sameYear = results.filter((t) => {
		const y = titleYear(t);
		return item.year !== undefined && y !== undefined && Math.abs(y - item.year) <= 1;
	});
	if (results.length === 1 || sameYear.length === 1) {
		const tmdb = sameYear.length === 1 ? sameYear[0] : results[0];
		matchCache.set(item.key, { id: tmdb.id, mediaType });
		return { item, tmdb, mediaType, status: 'auto' };
	}
	if (!results.length) {
		matchCache.set(item.key, null);
		return { item, mediaType, status: 'unmatched' };
	}
	return { item, mediaType, candidates: results, status: 'review' };
}

/**
 * Casa todos os itens com o TMDB, chamando `onProgress(done, total)`.
 * Retorna os três grupos: auto-aceitos, para revisão e não encontrados.
 */
export async function matchItems(
	items: ImportedItem[],
	onProgress?: (done: number, total: number) => void
): Promise<MatchedItem[]> {
	const capped = items.slice(0, IMPORT_CAP);
	const results: MatchedItem[] = [];
	for (let i = 0; i < capped.length; i += MATCH_BATCH) {
		const batch = await Promise.all(capped.slice(i, i + MATCH_BATCH).map(matchOne));
		results.push(...batch);
		saveCache();
		onProgress?.(Math.min(i + MATCH_BATCH, capped.length), capped.length);
	}
	return results;
}

export interface ImportOptions {
	importRatings: boolean;
	importReviews: boolean; // sempre como 'private'
	importWatchlist: boolean;
	source: 'letterboxd' | 'imdb';
	importId: string;
}

/**
 * Grava os itens casados: assistidos em `users/{uid}/watched`, watchlist em
 * `library`. Idempotente pela chave; **não sobrescreve** nota/comentário já
 * registrados no app (regra de negócio). Retorna contagens.
 */
export async function applyImport(
	matched: MatchedItem[],
	options: ImportOptions,
	onProgress?: (done: number, total: number) => void
): Promise<{ watched: number; watchlist: number }> {
	const { uid } = await ensureSignedIn();

	const pending: { ref: ReturnType<typeof doc>; data: Record<string, unknown> }[] = [];
	let watchedCount = 0;
	let watchlistCount = 0;

	for (const m of matched) {
		const title = m.tmdb;
		if (!title || m.status === 'unmatched') continue;
		const tmdbId = title.id;
		const name = title.title ?? title.name ?? m.item.title;

		if (m.item.isWatchlist) {
			if (!options.importWatchlist) continue;
			pending.push({
				ref: doc(db, 'users', uid, 'library', libraryKey(m.mediaType, tmdbId)),
				data: {
					tmdbId,
					mediaType: m.mediaType,
					title: name,
					posterPath: title.poster_path ?? '',
					genreIds: title.genre_ids ?? [],
					sourceRoomIds: [],
					importId: options.importId,
					lastLikedAt: serverTimestamp()
				}
			});
			watchlistCount++;
			continue;
		}

		const entry: Record<string, unknown> = {
			tmdbId,
			mediaType: m.mediaType,
			title: name,
			posterPath: title.poster_path ?? '',
			watchedAt: m.item.watchedAt ?? serverTimestamp(),
			// Reviews importadas sempre entram como private (proposta 03 §7).
			visibility: 'private',
			source: options.source,
			importId: options.importId,
			updatedAt: serverTimestamp()
		};
		if (m.item.dateUnknown) entry.dateUnknown = true;
		if (m.item.rewatchCount) entry.rewatchCount = m.item.rewatchCount;
		if (options.importRatings && m.item.rating) entry.rating = m.item.rating;
		if (options.importReviews && m.item.review) entry.comment = m.item.review.slice(0, 1000);
		pending.push({
			ref: doc(db, 'users', uid, 'watched', watchedKey(m.mediaType, tmdbId)),
			data: entry
		});
		watchedCount++;
	}

	// Aplica em lotes; "o registro feito no app vence" — preserva nota e
	// comentário de entradas com source 'app'.
	const CHUNK = 50;
	let done = 0;
	for (let i = 0; i < pending.length; i += CHUNK) {
		const slice = pending.slice(i, i + CHUNK);
		const wb = writeBatch(db);
		for (const p of slice) {
			const existing = await getDoc(p.ref);
			const data = { ...p.data };
			if (existing.exists() && existing.data().source === 'app') {
				delete data.rating;
				delete data.comment;
			}
			wb.set(p.ref, data, { merge: true });
		}
		await wb.commit();
		done += slice.length;
		onProgress?.(done, pending.length);
	}

	if (watchedCount) {
		await setDoc(
			doc(db, 'users', uid),
			{ 'stats.watched': increment(watchedCount) },
			{ merge: true }
		);
		await applyImportToTaste(uid, matched, options.importRatings, 1);
	}
	return { watched: watchedCount, watchlist: watchlistCount };
}

/**
 * Soma os pesos dos itens importados no traço — um set mergeado por
 * mediaType. `sign` -1 reverte (desfazer importação).
 */
async function applyImportToTaste(
	uid: string,
	matched: MatchedItem[],
	importRatings: boolean,
	sign: 1 | -1
): Promise<void> {
	const perType = new Map<MediaType, Record<string, Record<string, number>>>();
	for (const m of matched) {
		if (!m.tmdb || m.item.isWatchlist) continue;
		const weight = (importRatings && m.item.rating ? ratingWeight(m.item.rating) : 1) * sign;
		if (!weight) continue;
		const bucket = perType.get(m.mediaType) ?? {
			genreScores: {},
			decadeScores: {},
			languageScores: {}
		};
		const add = (field: 'genreScores' | 'decadeScores' | 'languageScores', key: string) => {
			bucket[field][key] = (bucket[field][key] ?? 0) + weight;
		};
		for (const g of m.tmdb.genre_ids ?? []) add('genreScores', String(g));
		const year = titleYear(m.tmdb);
		if (year) add('decadeScores', decadeKey(year));
		if (m.tmdb.original_language) add('languageScores', m.tmdb.original_language);
		perType.set(m.mediaType, bucket);
	}
	for (const [mediaType, fields] of perType) {
		const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
		for (const [field, scores] of Object.entries(fields)) {
			data[field] = Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, increment(v)]));
		}
		await setDoc(doc(db, 'users', uid, 'taste', mediaType), data, { merge: true });
	}
}

/** Cria o doc da importação (status/contagens) para "Desfazer". */
export async function startImportRecord(
	source: 'letterboxd' | 'imdb',
	total: number
): Promise<string> {
	const { uid } = await ensureSignedIn();
	const ref = doc(collection(db, 'users', uid, 'imports'));
	await setDoc(ref, { source, status: 'running', total, createdAt: serverTimestamp() });
	return ref.id;
}

export async function finishImportRecord(
	importId: string,
	counts: { watched: number; watchlist: number }
): Promise<void> {
	const { uid } = await ensureSignedIn();
	await updateDoc(doc(db, 'users', uid, 'imports', importId), {
		status: 'done',
		...counts,
		finishedAt: serverTimestamp()
	});
}

/**
 * Desfazer importação: remove assistidos e watchlist com o importId e
 * reverte o peso no traço (mesmo cálculo com sinal trocado).
 */
export async function undoImport(
	importId: string,
	matched: MatchedItem[],
	importRatings: boolean
): Promise<void> {
	const { uid } = await ensureSignedIn();
	const refs: ReturnType<typeof doc>[] = [];
	let undone = 0;
	for (const m of matched) {
		if (!m.tmdb) continue;
		if (m.item.isWatchlist) {
			refs.push(doc(db, 'users', uid, 'library', libraryKey(m.mediaType, m.tmdb.id)));
		} else {
			refs.push(doc(db, 'users', uid, 'watched', watchedKey(m.mediaType, m.tmdb.id)));
			undone++;
		}
	}
	for (let i = 0; i < refs.length; i += WRITE_BATCH) {
		const wb = writeBatch(db);
		for (const ref of refs.slice(i, i + WRITE_BATCH)) wb.delete(ref);
		await wb.commit();
	}
	if (undone) {
		await setDoc(doc(db, 'users', uid), { 'stats.watched': increment(-undone) }, { merge: true });
		await applyImportToTaste(uid, matched, importRatings, -1);
	}
	await updateDoc(doc(db, 'users', uid, 'imports', importId), { status: 'undone' });
}

// ---- Checkpoint retomável (proposta 03 §7 passo 6) ----

const checkpointKey = (uid: string) => `mm-import-checkpoint-${uid}`;

export interface ImportCheckpoint {
	importId: string;
	source: 'letterboxd' | 'imdb';
	pendingKeys: string[];
}

export function saveCheckpoint(cp: ImportCheckpoint): void {
	void ensureSignedIn().then(({ uid }) =>
		localStorage.setItem(checkpointKey(uid), JSON.stringify(cp))
	);
}

export async function loadCheckpoint(): Promise<ImportCheckpoint | null> {
	const { uid } = await ensureSignedIn();
	const raw = localStorage.getItem(checkpointKey(uid));
	return raw ? (JSON.parse(raw) as ImportCheckpoint) : null;
}

export async function clearCheckpoint(): Promise<void> {
	const { uid } = await ensureSignedIn();
	localStorage.removeItem(checkpointKey(uid));
}
