import {
	collection,
	deleteDoc,
	doc,
	getDoc,
	increment,
	onSnapshot,
	orderBy,
	query,
	serverTimestamp,
	writeBatch,
	where,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { watchProviders } from '#lib/tmdb/client';
import { decadeKey, SWIPE_WEIGHTS } from '#lib/taste';
import type { LibraryEntry, MediaType } from '#lib/types';

export function libraryKey(mediaType: MediaType, tmdbId: number): string {
	return `${mediaType}_${tmdbId}`;
}

// Cache em memória de isInLibrary — invalidado nas escritas locais e por
// markWatchedTitle (que apaga a entrada "Quero ver" de outro módulo).
const libraryCache = new Map<string, Promise<boolean>>();

export function invalidateLibraryCache(mediaType: MediaType, tmdbId: number) {
	libraryCache.delete(libraryKey(mediaType, tmdbId));
}

export interface LibraryTitleInput {
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	posterPath: string;
	genreIds: number[];
	year?: number;
	voteAverage?: number;
	originalLanguage?: string;
}

/**
 * "♥ Quero ver" fora de sala: espelha o like na biblioteca e aplica o
 * peso de um like comum no traço, igual a um swipe 'right'.
 */
export async function addToLibrary(input: LibraryTitleInput): Promise<void> {
	const { uid } = await ensureSignedIn();
	const key = libraryKey(input.mediaType, input.tmdbId);
	const existing = await getDoc(doc(db, 'users', uid, 'library', key));
	if (existing.exists()) return; // já curtido — nada muda

	const providers = await watchProviders(input.mediaType, input.tmdbId).catch(() => []);

	const batch = writeBatch(db);
	batch.set(
		doc(db, 'users', uid, 'library', key),
		{
			tmdbId: input.tmdbId,
			mediaType: input.mediaType,
			title: input.title,
			posterPath: input.posterPath,
			genreIds: input.genreIds,
			...(input.year !== undefined ? { year: input.year } : {}),
			...(input.voteAverage !== undefined ? { voteAverage: input.voteAverage } : {}),
			superLiked: false,
			likeCount: 1,
			sourceRoomIds: [],
			firstLikedAt: serverTimestamp(),
			lastLikedAt: serverTimestamp()
		},
		{ merge: true }
	);

	batch.set(doc(db, 'users', uid), { 'stats.likes': increment(1) }, { merge: true });

	const weight = SWIPE_WEIGHTS.right;
	batch.set(
		doc(db, 'users', uid, 'taste', input.mediaType),
		{
			likes: increment(1),
			ratingSum: input.voteAverage !== undefined ? increment(input.voteAverage) : increment(0),
			genreScores: Object.fromEntries(input.genreIds.map((g) => [String(g), increment(weight)])),
			decadeScores: input.year !== undefined ? { [decadeKey(input.year)]: increment(weight) } : {},
			languageScores: input.originalLanguage ? { [input.originalLanguage]: increment(weight) } : {},
			providerScores: Object.fromEntries(
				providers.map((p) => [String(p.provider_id), increment(weight)])
			),
			updatedAt: serverTimestamp()
		},
		{ merge: true }
	);

	await batch.commit();
	invalidateLibraryCache(input.mediaType, input.tmdbId);

	// Se a dupla/grupo do usuário já curtiu esse título, nasce um match lá (opção B).
	const entry = {
		tmdbId: input.tmdbId,
		title: input.title,
		posterPath: input.posterPath,
		mediaType: input.mediaType
	};
	const { syncDuoLike } = await import('./duos');
	const { syncCrewLike } = await import('./crews');
	void syncDuoLike(input.mediaType, entry).catch(() => {});
	void syncCrewLike(input.mediaType, entry).catch(() => {});
}

/** Remove da biblioteca sem desfazer likes de sala (regra de produto). */
export async function removeFromLibrary(mediaType: MediaType, tmdbId: number): Promise<void> {
	const { uid } = await ensureSignedIn();
	await deleteDoc(doc(db, 'users', uid, 'library', libraryKey(mediaType, tmdbId)));
	invalidateLibraryCache(mediaType, tmdbId);
}

export function isInLibrary(mediaType: MediaType, tmdbId: number): Promise<boolean> {
	const key = libraryKey(mediaType, tmdbId);
	let cachedPromise = libraryCache.get(key);
	if (!cachedPromise) {
		cachedPromise = (async () => {
			const { uid } = await ensureSignedIn();
			return (await getDoc(doc(db, 'users', uid, 'library', key))).exists();
		})();
		libraryCache.set(key, cachedPromise);
		cachedPromise.catch(() => libraryCache.delete(key));
	}
	return cachedPromise;
}

export function subscribeLibrary(
	uid: string,
	callback: (entries: LibraryEntry[]) => void,
	mediaType?: MediaType
): Unsubscribe {
	const ref = collection(db, 'users', uid, 'library');
	const q = mediaType
		? query(ref, where('mediaType', '==', mediaType), orderBy('lastLikedAt', 'desc'))
		: query(ref, orderBy('lastLikedAt', 'desc'));
	return onSnapshot(q, (snapshot) => {
		callback(snapshot.docs.map((d) => d.data() as LibraryEntry));
	});
}
