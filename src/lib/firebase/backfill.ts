import {
	collection,
	doc,
	getDoc,
	getDocs,
	query,
	serverTimestamp,
	setDoc,
	where,
	writeBatch
} from 'firebase/firestore';
import { db } from './app';
import { getLocalRooms } from '#lib/localRooms';
import { decadeKey, SWIPE_WEIGHTS } from '#lib/taste';
import type { LibraryEntry, MediaType, Swipe } from '#lib/types';

const BATCH_LIMIT = 450; // margem sob o teto de 500 writes por batch

interface RawSwipe extends Swipe {
	mediaType?: MediaType;
	genreIds?: number[];
	year?: number;
	originalLanguage?: string;
	voteAverage?: number;
}

/**
 * Migração dos swipes antigos para biblioteca + traço (ver
 * docs/tecnico/modelo-de-dados-social.md §Migração). Roda uma vez por
 * usuário, marcada por `users/{uid}.backfilledAt`. Idempotente: o traço
 * é recomputado do zero em vez de incrementado.
 */
export async function backfillIfNeeded(uid: string): Promise<boolean> {
	const profileRef = doc(db, 'users', uid);
	const profile = await getDoc(profileRef);
	if (profile.data()?.backfilledAt) return false;

	// Reconcilia o histórico local (cache) para users/{uid}/rooms.
	const remoteRooms = await getDocs(collection(db, 'users', uid, 'rooms'));
	const known = new Set(remoteRooms.docs.map((d) => d.id));
	for (const local of getLocalRooms()) {
		if (known.has(local.roomId)) continue;
		await setDoc(
			doc(db, 'users', uid, 'rooms', local.roomId),
			{ code: local.code, mediaType: local.mediaType, joinedAt: serverTimestamp() },
			{ merge: true }
		).catch(() => {}); // sala pode ter sido apagada — ignora
		known.add(local.roomId);
	}

	const library = new Map<string, LibraryEntry>();
	const taste = new Map<MediaType, MutableTaste>();

	for (const roomDoc of remoteRooms.docs) {
		const roomId = roomDoc.id;
		const roomMediaType = (roomDoc.data().mediaType as MediaType | undefined) ?? 'movie';
		const swipes = await getDocs(
			query(collection(db, 'rooms', roomId, 'swipes'), where('uid', '==', uid))
		);
		for (const swipeDoc of swipes.docs) {
			const swipe = swipeDoc.data() as RawSwipe;
			const mediaType = swipe.mediaType ?? roomMediaType;
			accumulateTaste(taste, mediaType, swipe);
			if (swipe.direction === 'right' || swipe.direction === 'up') {
				accumulateLibrary(library, mediaType, roomId, swipe);
			}
		}
	}

	// Matches em que o usuário votou contam para stats; os assistidos viram
	// entradas do diário.
	let matchCount = 0;
	const watched: { key: string; data: Record<string, unknown> }[] = [];
	for (const roomDoc of remoteRooms.docs) {
		const matches = await getDocs(
			query(
				collection(db, 'rooms', roomDoc.id, 'matches'),
				where('voterIds', 'array-contains', uid)
			)
		);
		const roomMediaType = (roomDoc.data().mediaType as MediaType | undefined) ?? 'movie';
		for (const matchDoc of matches.docs) {
			const match = matchDoc.data();
			matchCount++;
			if (!match.watched) continue;
			watched.push({
				key: `${roomMediaType}_${match.movieId}`,
				data: {
					tmdbId: match.movieId,
					mediaType: roomMediaType,
					title: match.title ?? '',
					posterPath: match.posterPath ?? '',
					genreIds: [],
					watchedAt: match.watchedAt ?? serverTimestamp(),
					rewatchCount: 0,
					withUids: [],
					sourceRoomId: roomDoc.id,
					hasSpoiler: false,
					visibility: 'mutuals',
					source: 'app',
					createdAt: serverTimestamp(),
					updatedAt: serverTimestamp()
				}
			});
		}
	}

	let batch = writeBatch(db);
	let ops = 0;
	const flush = async () => {
		if (ops) await batch.commit();
		batch = writeBatch(db);
		ops = 0;
	};

	for (const [key, entry] of library) {
		batch.set(doc(db, 'users', uid, 'library', key), entry, { merge: true });
		if (++ops >= BATCH_LIMIT) await flush();
	}
	for (const [mediaType, t] of taste) {
		batch.set(
			doc(db, 'users', uid, 'taste', mediaType),
			{ ...t, updatedAt: serverTimestamp() },
			{ merge: true }
		);
		if (++ops >= BATCH_LIMIT) await flush();
	}
	for (const item of watched) {
		batch.set(doc(db, 'users', uid, 'watched', item.key), item.data, { merge: true });
		if (++ops >= BATCH_LIMIT) await flush();
	}
	const likes = [...taste.values()].reduce((s, t) => s + t.likes, 0);
	const superLikes = [...taste.values()].reduce((s, t) => s + t.superLikes, 0);
	batch.set(
		profileRef,
		{
			backfilledAt: serverTimestamp(),
			stats: {
				likes,
				superLikes,
				matches: matchCount,
				watched: watched.length
			}
		},
		{ merge: true }
	);
	await flush();
	return true;
}

interface MutableTaste {
	swipes: number;
	likes: number;
	superLikes: number;
	dislikes: number;
	genreScores: Record<string, number>;
	decadeScores: Record<string, number>;
	languageScores: Record<string, number>;
	providerScores: Record<string, number>;
	ratingSum: number;
}

function accumulateTaste(map: Map<MediaType, MutableTaste>, mediaType: MediaType, swipe: RawSwipe) {
	let t = map.get(mediaType);
	if (!t) {
		t = {
			swipes: 0,
			likes: 0,
			superLikes: 0,
			dislikes: 0,
			genreScores: {},
			decadeScores: {},
			languageScores: {},
			providerScores: {},
			ratingSum: 0
		};
		map.set(mediaType, t);
	}
	const weight = SWIPE_WEIGHTS[swipe.direction];
	t.swipes++;
	if (swipe.direction === 'left') t.dislikes++;
	else {
		t.likes++;
		if (swipe.direction === 'up') t.superLikes++;
		if (swipe.voteAverage !== undefined) t.ratingSum += swipe.voteAverage;
	}
	for (const genre of swipe.genreIds ?? []) {
		t.genreScores[String(genre)] = (t.genreScores[String(genre)] ?? 0) + weight;
	}
	if (swipe.year !== undefined) {
		const decade = decadeKey(swipe.year);
		t.decadeScores[decade] = (t.decadeScores[decade] ?? 0) + weight;
	}
	if (swipe.originalLanguage) {
		t.languageScores[swipe.originalLanguage] =
			(t.languageScores[swipe.originalLanguage] ?? 0) + weight;
	}
}

function accumulateLibrary(
	map: Map<string, LibraryEntry>,
	mediaType: MediaType,
	roomId: string,
	swipe: RawSwipe
) {
	const key = `${mediaType}_${swipe.movieId}`;
	const existing = map.get(key);
	if (existing) {
		existing.likeCount++;
		if (swipe.direction === 'up') existing.superLiked = true;
		if (!existing.sourceRoomIds.includes(roomId) && existing.sourceRoomIds.length < 20) {
			existing.sourceRoomIds.push(roomId);
		}
		return;
	}
	map.set(key, {
		tmdbId: swipe.movieId,
		mediaType,
		title: swipe.title ?? '',
		posterPath: swipe.posterPath ?? '',
		genreIds: swipe.genreIds ?? [],
		...(swipe.year !== undefined ? { year: swipe.year } : {}),
		...(swipe.voteAverage !== undefined ? { voteAverage: swipe.voteAverage } : {}),
		superLiked: swipe.direction === 'up',
		likeCount: 1,
		sourceRoomIds: [roomId],
		firstLikedAt: swipe.createdAt,
		lastLikedAt: swipe.createdAt
	});
}
