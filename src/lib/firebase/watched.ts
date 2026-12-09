import {
	arrayUnion,
	collection,
	deleteDoc,
	doc,
	getDoc,
	increment,
	onSnapshot,
	orderBy,
	query,
	serverTimestamp,
	setDoc,
	updateDoc,
	where,
	writeBatch,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { getProfile } from './profile';
import { invalidateLibraryCache, libraryKey } from './library';
import { decadeKey, ratingWeight } from '#lib/taste';
import type { MatchComment, MediaType, RoomMatch, Visibility, WatchedEntry } from '#lib/types';

export function watchedKey(mediaType: MediaType, tmdbId: number): string {
	return `${mediaType}_${tmdbId}`;
}

// Cache em memória de getWatched — reabrir o modal não repaga o round-trip.
// Invalidado por toda escrita local (markWatchedTitle/review/removeWatched/
// updateWatched); processos externos não invalidam (afordância de UI).
const watchedCache = new Map<string, Promise<WatchedEntry | null>>();

function invalidateWatched(mediaType: MediaType, tmdbId: number) {
	watchedCache.delete(watchedKey(mediaType, tmdbId));
}

function watchedRef(uid: string, mediaType: MediaType, tmdbId: number) {
	return doc(db, 'users', uid, 'watched', watchedKey(mediaType, tmdbId));
}

async function myVisibility(): Promise<Visibility> {
	const { uid } = await ensureSignedIn();
	const profile = await getProfile(uid);
	return profile?.settings.reviewVisibility ?? 'mutuals';
}

export interface WatchedInput {
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	posterPath: string;
	genreIds?: number[];
	year?: number;
	originalLanguage?: string;
	roomId?: string; // sala de origem (match) — entra em roomIds
	withUids?: string[]; // com quem assistiu
	providerId?: number;
	watchedAt?: Date;
}

/**
 * "Já vi" / confirmação de assistido: cria (ou atualiza) a entrada no
 * diário sem apagar nota/comentário existentes. Remove o título da
 * biblioteca ("Quero ver" → "Assistidos").
 */
export async function markWatchedTitle(input: WatchedInput): Promise<void> {
	const { uid } = await ensureSignedIn();
	const ref = watchedRef(uid, input.mediaType, input.tmdbId);
	const existing = await getDoc(ref);
	const creating = !existing.exists();

	const batch = writeBatch(db);
	const entry: Record<string, unknown> = {
		tmdbId: input.tmdbId,
		mediaType: input.mediaType,
		title: input.title,
		posterPath: input.posterPath,
		visibility: existing.data()?.visibility ?? (await myVisibility()),
		source: existing.data()?.source ?? 'app',
		updatedAt: serverTimestamp()
	};
	if (creating) {
		entry.watchedAt = input.watchedAt ?? serverTimestamp();
		entry.rewatchCount = 0;
	} else if (input.watchedAt) {
		entry.watchedAt = input.watchedAt;
		entry.rewatchCount = increment(1);
	}
	if (input.withUids?.length) entry.withUids = arrayUnion(...input.withUids);
	if (input.providerId !== undefined) entry.providerId = input.providerId;
	if (input.roomId) entry.roomIds = arrayUnion(input.roomId);
	batch.set(ref, entry, { merge: true });

	if (creating) {
		batch.set(doc(db, 'users', uid), { 'stats.watched': increment(1) }, { merge: true });
	}
	// Título sai de "Quero ver" — a entrada da biblioteca some.
	batch.delete(doc(db, 'users', uid, 'library', libraryKey(input.mediaType, input.tmdbId)));
	await batch.commit();
	invalidateWatched(input.mediaType, input.tmdbId);
	invalidateLibraryCache(input.mediaType, input.tmdbId);

	// Assistido sem nota conta como sinal positivo fraco (peso de um like)
	// — só na criação, igual à regra da importação (proposta 03 §7).
	if (creating) await applyTasteWeight(input, 1);
}

/**
 * Confirmação por membro num match: entra em `watchedBy`, o match fica
 * `watched` derivado (watchedBy.length > 0) e o diário do membro ganha a
 * entrada com "com quem" pré-preenchido pelos votantes do match.
 */
export async function confirmWatched(roomId: string, movieId: number): Promise<void> {
	const { uid } = await ensureSignedIn();
	const matchRef = doc(db, 'rooms', roomId, 'matches', String(movieId));
	const matchSnap = await getDoc(matchRef);
	if (!matchSnap.exists()) throw new Error('Match não encontrado');
	const match = matchSnap.data() as RoomMatch;
	if ((match.watchedBy ?? []).includes(uid)) return; // já confirmei

	const batch = writeBatch(db);
	batch.update(matchRef, {
		watchedBy: arrayUnion(uid),
		watched: true,
		watchedAt: match.watchedAt ?? serverTimestamp()
	});
	await batch.commit();

	const room = await getDoc(doc(db, 'rooms', roomId));
	await markWatchedTitle({
		tmdbId: movieId,
		mediaType: (room.data()?.mediaType as MediaType | undefined) ?? 'movie',
		title: match.title,
		posterPath: match.posterPath,
		roomId,
		withUids: match.voterIds.filter((v) => v !== uid),
		providerId: match.providers[0]?.providerId
	});
}

export interface RatingInput extends WatchedInput {
	rating: number; // 0,5–5
	comment?: string;
	spoiler?: boolean;
}

/** Nota/comentário do usuário no diário (+ nota no match, se veio de sala). */
export async function review(input: RatingInput): Promise<void> {
	const { uid } = await ensureSignedIn();
	const ref = watchedRef(uid, input.mediaType, input.tmdbId);
	const existing = await getDoc(ref);
	if (!existing.exists()) {
		// Avaliar implica ter assistido — cria a entrada primeiro.
		await markWatchedTitle(input);
	}
	const previousRating = existing.data()?.rating as number | undefined;

	const patch: Record<string, unknown> = {
		rating: input.rating,
		updatedAt: serverTimestamp()
	};
	if (input.comment !== undefined) patch.comment = input.comment;
	if (input.spoiler !== undefined) patch.spoiler = input.spoiler;
	await setDoc(ref, patch, { merge: true });
	invalidateWatched(input.mediaType, input.tmdbId);

	// Nota no match da sala (visível aos membros só após ratingsRevealed).
	// ratedBy registra quem avaliou — a subcoleção ratings não pode ser
	// listada antes do reveal, então a contagem vai pelo match.
	if (input.roomId) {
		const matchRef = doc(db, 'rooms', input.roomId, 'matches', String(input.tmdbId));
		const batch = writeBatch(db);
		batch.set(doc(matchRef, 'ratings', uid), {
			rating: input.rating,
			ratedAt: serverTimestamp()
		});
		batch.set(matchRef, { ratedBy: arrayUnion(uid) }, { merge: true });
		await batch.commit();
		await maybeRevealRatings(input.roomId, input.tmdbId);
	}

	// Notas pesam como sinal forte no traço; trocar a nota aplica o delta.
	const delta =
		ratingWeight(input.rating) - (previousRating !== undefined ? ratingWeight(previousRating) : 1);
	if (delta) await applyTasteWeight(input, delta);
}

/** Revela as notas quando todos que confirmaram assistido já avaliaram. */
async function maybeRevealRatings(roomId: string, movieId: number): Promise<void> {
	const matchRef = doc(db, 'rooms', roomId, 'matches', String(movieId));
	const matchSnap = await getDoc(matchRef);
	const match = matchSnap.data() as RoomMatch | undefined;
	if (!match || match.ratingsRevealed) return;
	const watchedBy = match.watchedBy ?? [];
	const ratedBy = match.ratedBy ?? [];
	if (!watchedBy.length) return;
	if (watchedBy.every((w) => ratedBy.includes(w))) {
		await updateDoc(matchRef, { ratingsRevealed: true });
	}
}

/** Aplica peso de nota/like no traço (gênero + década + idioma). */
async function applyTasteWeight(input: WatchedInput, weight: number): Promise<void> {
	const { uid } = await ensureSignedIn();
	const data: Record<string, unknown> = { updatedAt: serverTimestamp() };
	const field = (key: string) => Object.fromEntries([[key, increment(weight)]]);
	if (input.genreIds?.length) {
		data.genreScores = Object.fromEntries(
			input.genreIds.map((g) => [String(g), increment(weight)])
		);
	}
	if (input.year !== undefined) data.decadeScores = field(decadeKey(input.year));
	if (input.originalLanguage) data.languageScores = field(input.originalLanguage);
	await setDoc(doc(db, 'users', uid, 'taste', input.mediaType), data, { merge: true });
}

/** Edita visibilidade/comentário/nota de uma entrada do diário. */
export async function updateWatched(
	mediaType: MediaType,
	tmdbId: number,
	patch: Partial<Pick<WatchedEntry, 'visibility' | 'comment' | 'spoiler' | 'watchedAt'>>
): Promise<void> {
	const { uid } = await ensureSignedIn();
	await updateDoc(watchedRef(uid, mediaType, tmdbId), {
		...patch,
		updatedAt: serverTimestamp()
	});
	invalidateWatched(mediaType, tmdbId);
}

/** Remove o assistido do diário (não desfaz confirmação em salas). */
export async function removeWatched(mediaType: MediaType, tmdbId: number): Promise<void> {
	const { uid } = await ensureSignedIn();
	const batch = writeBatch(db);
	batch.delete(watchedRef(uid, mediaType, tmdbId));
	batch.set(doc(db, 'users', uid), { 'stats.watched': increment(-1) }, { merge: true });
	await batch.commit();
	invalidateWatched(mediaType, tmdbId);
}

export function subscribeWatched(
	uid: string,
	callback: (entries: WatchedEntry[]) => void,
	mediaType?: MediaType
): Unsubscribe {
	const ref = collection(db, 'users', uid, 'watched');
	const q = mediaType
		? query(ref, where('mediaType', '==', mediaType), orderBy('watchedAt', 'desc'))
		: query(ref, orderBy('watchedAt', 'desc'));
	return onSnapshot(q, (snap) => callback(snap.docs.map((d) => d.data() as WatchedEntry)));
}

export function getWatched(mediaType: MediaType, tmdbId: number): Promise<WatchedEntry | null> {
	const key = watchedKey(mediaType, tmdbId);
	let cachedPromise = watchedCache.get(key);
	if (!cachedPromise) {
		cachedPromise = (async () => {
			const { uid } = await ensureSignedIn();
			const snap = await getDoc(watchedRef(uid, mediaType, tmdbId));
			return snap.exists() ? (snap.data() as WatchedEntry) : null;
		})();
		watchedCache.set(key, cachedPromise);
		cachedPromise.catch(() => watchedCache.delete(key));
	}
	return cachedPromise;
}

// ---- Comentários no match (thread aberta, só quem confirmou assistido) ----

export async function addMatchComment(
	roomId: string,
	movieId: number,
	text: string,
	spoiler = false,
	replyToId?: string,
	nickname?: string
): Promise<void> {
	const { uid } = await ensureSignedIn();
	const trimmed = text.trim();
	if (!trimmed || trimmed.length > 500) throw new Error('Comentário deve ter 1–500 caracteres');
	await setDoc(doc(collection(db, 'rooms', roomId, 'matches', String(movieId), 'comments')), {
		uid,
		text: trimmed,
		spoiler,
		...(replyToId ? { replyToId } : {}),
		...(nickname ? { nickname } : {}),
		createdAt: serverTimestamp()
	} satisfies Omit<MatchComment, 'createdAt'> & { createdAt: unknown });
}

export function subscribeMatchComments(
	roomId: string,
	movieId: number,
	callback: (comments: (MatchComment & { id: string })[]) => void
): Unsubscribe {
	const q = query(
		collection(db, 'rooms', roomId, 'matches', String(movieId), 'comments'),
		orderBy('createdAt', 'asc')
	);
	return onSnapshot(q, (snap) =>
		callback(snap.docs.map((d) => ({ id: d.id, ...(d.data() as MatchComment) })))
	);
}

export async function editMatchComment(
	roomId: string,
	movieId: number,
	commentId: string,
	text: string
): Promise<void> {
	await updateDoc(doc(db, 'rooms', roomId, 'matches', String(movieId), 'comments', commentId), {
		text,
		editedAt: serverTimestamp()
	});
}

export async function deleteMatchComment(
	roomId: string,
	movieId: number,
	commentId: string
): Promise<void> {
	await deleteDoc(doc(db, 'rooms', roomId, 'matches', String(movieId), 'comments', commentId));
}

/** Notas do match — a lista só é legível após ratingsRevealed; antes disso
 *  a rules só deixa ler a própria nota (erros viram lista vazia). */
export function subscribeMatchRatings(
	roomId: string,
	movieId: number,
	callback: (ratings: Map<string, number>) => void
): Unsubscribe {
	return onSnapshot(
		collection(db, 'rooms', roomId, 'matches', String(movieId), 'ratings'),
		(snap) => {
			callback(new Map(snap.docs.map((d) => [d.id, (d.data().rating as number) ?? 0])));
		},
		() => callback(new Map())
	);
}

/** Minha nota no match — sempre legível pelo próprio autor. */
export async function getMyMatchRating(roomId: string, movieId: number): Promise<number | null> {
	const { uid } = await ensureSignedIn();
	const snap = await getDoc(doc(db, 'rooms', roomId, 'matches', String(movieId), 'ratings', uid));
	return snap.exists() ? ((snap.data().rating as number) ?? null) : null;
}

/** Reviews de conexões para um título ("o que suas conexões acharam"). */
export async function connectionsReviews(
	uids: string[],
	mediaType: MediaType,
	tmdbId: number
): Promise<{ uid: string; entry: WatchedEntry }[]> {
	const key = watchedKey(mediaType, tmdbId);
	const results = await Promise.all(
		uids.map(async (uid) => {
			try {
				const snap = await getDoc(doc(db, 'users', uid, 'watched', key));
				return snap.exists() ? { uid, entry: snap.data() as WatchedEntry } : null;
			} catch {
				return null;
			}
		})
	);
	return results.filter((r): r is { uid: string; entry: WatchedEntry } => r !== null);
}
