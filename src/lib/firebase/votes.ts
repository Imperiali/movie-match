import {
	collection,
	deleteDoc,
	doc,
	getDocs,
	onSnapshot,
	orderBy,
	query,
	runTransaction,
	serverTimestamp,
	setDoc,
	updateDoc,
	where,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { watchProviders } from '#lib/tmdb/client';
import type { Member, RoomMatch, Swipe, SwipeDirection } from '#lib/types';

const LIKE_DIRECTIONS: SwipeDirection[] = ['right', 'up'];

function swipeRef(roomId: string, uid: string, movieId: number) {
	return doc(db, 'rooms', roomId, 'swipes', `${uid}_${movieId}`);
}

export interface SwipeTitleMeta {
	title: string;
	posterPath: string;
	mediaType: 'movie' | 'tv';
}

/**
 * Registra um swipe. Dislikes apenas gravam o voto; likes/soberlikes
 * atualizam o tally e criam o match ao atingir 2+ likes distintos.
 * Retorna o match criado, se houver.
 */
export async function recordSwipe(
	roomId: string,
	movieId: number,
	direction: SwipeDirection,
	meta: SwipeTitleMeta
): Promise<RoomMatch | null> {
	const { uid } = await ensureSignedIn();
	const isLike = LIKE_DIRECTIONS.includes(direction);

	// Providers só são necessários se houver chance de match — busca
	// antes da transação (I/O externo não pode ocorrer dentro dela).
	const providers = isLike
		? (await watchProviders(meta.mediaType, movieId)).map((p) => ({
				providerId: p.provider_id,
				name: p.provider_name,
				logoPath: p.logo_path
			}))
		: [];

	const match = await runTransaction(db, async (tx) => {
		// Reads devem preceder todos os writes na transação.
		const tallyRef = doc(db, 'rooms', roomId, 'tally', String(movieId));
		const tally = isLike ? await tx.get(tallyRef) : null;

		const swipeDoc = swipeRef(roomId, uid, movieId);
		tx.set(swipeDoc, {
			uid,
			movieId,
			direction,
			title: meta.title,
			posterPath: meta.posterPath,
			createdAt: serverTimestamp()
		});

		tx.update(doc(db, 'rooms', roomId), { lastActivityAt: serverTimestamp() });

		if (!isLike || !tally) return null;

		const voterIds: string[] = tally.exists() ? ((tally.data().voterIds as string[]) ?? []) : [];

		if (voterIds.includes(uid)) return null; // já votou like nesse título

		voterIds.push(uid);
		tx.set(tallyRef, { likeCount: voterIds.length, voterIds }, { merge: true });

		if (voterIds.length >= 2) {
			const matchData: RoomMatch = {
				movieId,
				title: meta.title,
				posterPath: meta.posterPath,
				voterIds,
				providers,
				matchedAt: serverTimestamp() as RoomMatch['matchedAt'],
				watched: false
			};
			tx.set(doc(db, 'rooms', roomId, 'matches', String(movieId)), matchData);
			return matchData;
		}
		return null;
	});

	return match;
}

/** Desfaz o último swipe — apenas dislikes podem ser revertidos (regra de produto). */
export async function undoSwipe(
	roomId: string,
	movieId: number,
	direction: SwipeDirection
): Promise<void> {
	if (direction !== 'left') throw new Error('Só é possível desfazer swipes para a esquerda');
	const { uid } = await ensureSignedIn();
	await deleteDoc(swipeRef(roomId, uid, movieId));
}

export interface MySwipe {
	movieId: number;
	direction: SwipeDirection;
	createdAtMillis: number;
}

/** Votos do usuário atual na sala (para montar o deck e detectar reciclagem). */
export async function getMySwipes(roomId: string): Promise<MySwipe[]> {
	const { uid } = await ensureSignedIn();
	const snapshot = await getDocs(
		query(collection(db, 'rooms', roomId, 'swipes'), where('uid', '==', uid))
	);
	return snapshot.docs.map((d) => {
		const data = d.data() as Swipe;
		return {
			movieId: data.movieId,
			direction: data.direction,
			createdAtMillis: data.createdAt?.toMillis?.() ?? Date.now()
		};
	});
}

/** Super-likes de todos os membros (único voto público — ver produto.md). */
export function subscribeSuperLikes(
	roomId: string,
	callback: (likes: (Swipe & { swipeId: string })[]) => void
): Unsubscribe {
	const q = query(collection(db, 'rooms', roomId, 'swipes'), where('direction', '==', 'up'));
	return onSnapshot(q, (snapshot) => {
		callback(snapshot.docs.map((d) => ({ swipeId: d.id, ...(d.data() as Swipe) })));
	});
}

export function subscribeMatches(
	roomId: string,
	callback: (matches: RoomMatch[]) => void
): Unsubscribe {
	const q = query(collection(db, 'rooms', roomId, 'matches'), orderBy('matchedAt', 'desc'));
	return onSnapshot(q, (snapshot) => {
		callback(snapshot.docs.map((d) => d.data() as RoomMatch));
	});
}

export function subscribeMembers(
	roomId: string,
	callback: (members: (Member & { uid: string })[]) => void
): Unsubscribe {
	return onSnapshot(collection(db, 'rooms', roomId, 'members'), (snapshot) => {
		callback(snapshot.docs.map((d) => ({ uid: d.id, ...(d.data() as Member) })));
	});
}

export async function markWatched(roomId: string, movieId: number): Promise<void> {
	await updateDoc(doc(db, 'rooms', roomId, 'matches', String(movieId)), {
		watched: true,
		watchedAt: serverTimestamp()
	});
}

/** Atualiza a presença do usuário na sala (heartbeat + entrada). */
export async function touchMember(roomId: string, active = true): Promise<void> {
	const { uid } = await ensureSignedIn();
	await setDoc(
		doc(db, 'rooms', roomId, 'members', uid),
		{ isActive: active, lastSeenAt: serverTimestamp() },
		{ merge: true }
	);
}

export async function leaveRoom(roomId: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	await setDoc(doc(db, 'rooms', roomId, 'members', uid), { isActive: false }, { merge: true });
}
