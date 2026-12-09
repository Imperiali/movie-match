import {
	collection,
	deleteDoc,
	doc,
	getDoc,
	getDocs,
	increment,
	onSnapshot,
	orderBy,
	query,
	runTransaction,
	serverTimestamp,
	setDoc,
	where,
	type DocumentReference,
	type Transaction,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { watchedKey } from './watched';
import { watchProviders } from '#lib/tmdb/client';
import { decadeKey, decayFactor, SWIPE_WEIGHTS } from '#lib/taste';
import type { MediaType, Member, RoomMatch, Swipe, SwipeDirection } from '#lib/types';

const LIKE_DIRECTIONS: SwipeDirection[] = ['right', 'up'];

function swipeRef(roomId: string, uid: string, movieId: number) {
	return doc(db, 'rooms', roomId, 'swipes', `${uid}_${movieId}`);
}

function libraryRef(uid: string, mediaType: MediaType, movieId: number) {
	return doc(db, 'users', uid, 'library', `${mediaType}_${movieId}`);
}

function tasteRef(uid: string, mediaType: MediaType) {
	return doc(db, 'users', uid, 'taste', mediaType);
}

export interface SwipeTitleMeta {
	title: string;
	posterPath: string;
	mediaType: MediaType;
	genreIds: number[];
	year?: number;
	originalLanguage?: string;
	voteAverage?: number;
}

type SwipeMetaKeys = 'genreIds' | 'year' | 'originalLanguage' | 'voteAverage';

function pickMeta(
	meta: SwipeTitleMeta,
	keys: SwipeMetaKeys[]
): Partial<Pick<SwipeTitleMeta, SwipeMetaKeys>> {
	return Object.fromEntries(
		keys.map((key) => [key, meta[key]]).filter(([, value]) => value !== undefined)
	) as Partial<Pick<SwipeTitleMeta, SwipeMetaKeys>>;
}

/**
 * Aplica o delta de um swipe no traço (`taste/{mediaType}`).
 * Re-swipe na mesma direção não reaplica peso; mudança de direção
 * reverte o peso anterior. Decaimento: quando `updatedAt` passou de um
 * período, regrava os scores já decaídos (escrita absoluta); senão
 * usa increments atômicos.
 */
function writeTasteDelta(
	tx: Transaction,
	ref: DocumentReference,
	current: { exists(): boolean; data(): Record<string, unknown> | undefined } | null,
	direction: SwipeDirection,
	previous: SwipeDirection | null,
	meta: SwipeTitleMeta,
	providerIds: number[]
) {
	if (direction === previous) return;

	const weight = SWIPE_WEIGHTS[direction] - (previous ? SWIPE_WEIGHTS[previous] : 0);
	const wasLike = previous ? LIKE_DIRECTIONS.includes(previous) : false;
	const isLike = LIKE_DIRECTIONS.includes(direction);

	const counters: Record<string, ReturnType<typeof increment>> = {};
	if (!previous) counters.swipes = increment(1);
	if (isLike !== wasLike) counters.likes = increment(isLike ? 1 : -1);
	if ((direction === 'up') !== (previous === 'up')) {
		counters.superLikes = increment(direction === 'up' ? 1 : -1);
	}
	if ((direction === 'left') !== (previous === 'left')) {
		counters.dislikes = increment(direction === 'left' ? 1 : -1);
	}
	if (meta.voteAverage !== undefined) {
		const ratingDelta = (isLike ? meta.voteAverage : 0) - (wasLike ? meta.voteAverage : 0);
		if (ratingDelta) counters.ratingSum = increment(ratingDelta);
	}

	const existing = current?.exists() ? (current.data() as Record<string, unknown>) : {};
	const decay = current?.exists() ? decayFactor(existing as never) : 1;

	const scoreFields = {
		genreScores: meta.genreIds.map(String),
		decadeScores: meta.year !== undefined ? [decadeKey(meta.year)] : [],
		languageScores: meta.originalLanguage ? [meta.originalLanguage] : [],
		providerScores: isLike && !wasLike ? providerIds.map(String) : []
	} as const;

	const data: Record<string, unknown> = { ...counters, updatedAt: serverTimestamp() };

	if (decay !== 1) {
		// Regrava todos os scores decaídos + delta do swipe atual.
		for (const [field, keys] of Object.entries(scoreFields)) {
			const old = (existing[field] as Record<string, number> | undefined) ?? {};
			const next: Record<string, number> = {};
			for (const [key, value] of Object.entries(old)) next[key] = value * decay;
			for (const key of keys) next[key] = (next[key] ?? 0) + weight;
			data[field] = next;
		}
	} else {
		for (const [field, keys] of Object.entries(scoreFields)) {
			data[field] = Object.fromEntries(keys.map((key) => [key, increment(weight)]));
		}
	}

	tx.set(ref, data, { merge: true });
}

/**
 * Registra um swipe. Dislikes apenas gravam o voto; likes/soberlikes
 * atualizam o tally e criam o match ao atingir 2+ likes distintos.
 * Likes também espelham na biblioteca do usuário; todo swipe alimenta
 * o traço de preferência. `previousDirection` vem do histórico local de
 * votos do chamador (a rule de leitura de swipes não permite get pontual
 * em doc inexistente). Retorna o match criado, se houver.
 */
export async function recordSwipe(
	roomId: string,
	movieId: number,
	direction: SwipeDirection,
	meta: SwipeTitleMeta,
	previousDirection: SwipeDirection | null = null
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
		const libRef = libraryRef(uid, meta.mediaType, movieId);
		const tasteDocRef = tasteRef(uid, meta.mediaType);
		const [tally, libEntry, tasteDoc] = await Promise.all([
			isLike ? tx.get(tallyRef) : Promise.resolve(null),
			isLike ? tx.get(libRef) : Promise.resolve(null),
			tx.get(tasteDocRef)
		]);

		tx.set(swipeRef(roomId, uid, movieId), {
			uid,
			movieId,
			direction,
			title: meta.title,
			posterPath: meta.posterPath,
			mediaType: meta.mediaType,
			...pickMeta(meta, ['genreIds', 'year', 'originalLanguage', 'voteAverage']),
			createdAt: serverTimestamp()
		});

		tx.update(doc(db, 'rooms', roomId), { lastActivityAt: serverTimestamp() });

		if (isLike) {
			const creating = !libEntry?.exists();
			// Mantém no máximo 20 salas de origem, mais recentes por último.
			const sourceRoomIds = [
				...((libEntry?.data()?.sourceRoomIds as string[] | undefined) ?? []).filter(
					(id) => id !== roomId
				),
				roomId
			].slice(-20);
			const entry = {
				tmdbId: movieId,
				mediaType: meta.mediaType,
				title: meta.title,
				posterPath: meta.posterPath,
				...pickMeta(meta, ['genreIds', 'year', 'voteAverage']),
				likeCount: increment(1),
				sourceRoomIds,
				lastLikedAt: serverTimestamp(),
				// superLiked só sobe para true — nunca desce num like comum.
				...(creating
					? { firstLikedAt: serverTimestamp(), superLiked: direction === 'up' }
					: direction === 'up'
						? { superLiked: true }
						: {})
			};
			tx.set(libRef, entry, { merge: true });

			// Contadores do perfil (merge — o doc completo vem do ensureProfile).
			tx.set(
				doc(db, 'users', uid),
				{
					'stats.likes': increment(1),
					...(direction === 'up' ? { 'stats.superLikes': increment(1) } : {})
				},
				{ merge: true }
			);
		}

		writeTasteDelta(tx, tasteDocRef, tasteDoc, direction, previousDirection, meta, [
			...new Set(providers.map((p) => p.providerId))
		]);

		if (!isLike || !tally) return null;

		const voterIds: string[] = tally.exists() ? ((tally.data().voterIds as string[]) ?? []) : [];

		if (voterIds.includes(uid)) return null; // já votou like nesse título

		voterIds.push(uid);
		tx.set(tallyRef, { likeCount: voterIds.length, voterIds }, { merge: true });

		if (voterIds.length >= 2) {
			tx.set(doc(db, 'users', uid), { 'stats.matches': increment(1) }, { merge: true });
			const matchData: RoomMatch = {
				movieId,
				title: meta.title,
				posterPath: meta.posterPath,
				voterIds,
				providers,
				matchedAt: serverTimestamp() as RoomMatch['matchedAt'],
				watched: false,
				origin: 'swipe'
			};
			tx.set(doc(db, 'rooms', roomId, 'matches', String(movieId)), matchData);
			return matchData;
		}
		return null;
	});

	// Amei + alguém da sala já assistiu → match por sobreposição (fora da
	// transação: depende de N leituras em diários alheios).
	if (direction === 'up' && !match) {
		void matchSuperLikeAgainstWatched(roomId, movieId, meta).catch(() => {});
	}

	return match;
}

/**
 * Cria/atualiza um match juntando os uids envolvidos (quem amou + quem já
 * assistiu). Se o match já existe, só funde os votantes — matchedAt e
 * origin originais são preservados.
 */
export async function createOverlapMatch(
	roomId: string,
	movieId: number,
	meta: SwipeTitleMeta,
	voterIds: string[]
): Promise<void> {
	const { uid } = await ensureSignedIn();
	const ref = doc(db, 'rooms', roomId, 'matches', String(movieId));
	const existing = await getDoc(ref);
	if (existing.exists()) {
		const merged = [...new Set([...(existing.data().voterIds as string[]), ...voterIds])];
		if (merged.length === (existing.data().voterIds as string[]).length) return;
		await setDoc(ref, { voterIds: merged }, { merge: true });
		return;
	}
	const providers = (await watchProviders(meta.mediaType, movieId)).map((p) => ({
		providerId: p.provider_id,
		name: p.provider_name,
		logoPath: p.logo_path
	}));
	const matchData: RoomMatch = {
		movieId,
		title: meta.title,
		posterPath: meta.posterPath,
		voterIds: [...new Set(voterIds)],
		providers,
		matchedAt: serverTimestamp() as RoomMatch['matchedAt'],
		watched: false,
		origin: 'watched'
	};
	await setDoc(ref, matchData);
	await setDoc(doc(db, 'users', uid), { 'stats.matches': increment(1) }, { merge: true });
}

/**
 * Um super-like procura membros ativos que já assistiram ao título.
 * Entradas cuja visibilidade a rules não deixa ler simplesmente não contam.
 */
async function matchSuperLikeAgainstWatched(
	roomId: string,
	movieId: number,
	meta: SwipeTitleMeta
): Promise<void> {
	const { uid } = await ensureSignedIn();
	const members = await getDocs(collection(db, 'rooms', roomId, 'members'));
	const watchers = await Promise.all(
		members.docs.map(async (d) => {
			if (d.id === uid || !(d.data() as Member).isActive) return null;
			try {
				const w = await getDoc(
					doc(db, 'users', d.id, 'watched', watchedKey(meta.mediaType, movieId))
				);
				return w.exists() ? d.id : null;
			} catch {
				return null; // visibilidade privada/mutuals — a rules nega e pulamos
			}
		})
	);
	const voterIds = [uid, ...watchers.filter((w): w is string => w !== null)];
	if (voterIds.length < 2) return;
	await createOverlapMatch(roomId, movieId, meta, voterIds);
}

/** Desfaz o último swipe — apenas dislikes podem ser revertidos (regra de produto). */
export async function undoSwipe(
	roomId: string,
	movieId: number,
	direction: SwipeDirection
): Promise<void> {
	if (direction !== 'left') throw new Error('Só é possível desfazer swipes para a esquerda');
	const { uid } = await ensureSignedIn();
	const ref = swipeRef(roomId, uid, movieId);

	// Reverte o peso do dislike no traço usando os metadados guardados no voto.
	const snap = await getDoc(ref);
	const swipe = snap.exists() ? (snap.data() as Swipe & Partial<SwipeTitleMeta>) : null;
	await deleteDoc(ref);
	if (!swipe) return;

	// Votos antigos não têm mediaType denormalizado — cai para a sala.
	let mediaType = swipe.mediaType;
	if (!mediaType) {
		const room = await getDoc(doc(db, 'rooms', roomId));
		mediaType = (room.data()?.mediaType as MediaType | undefined) ?? 'movie';
	}
	const revert: Record<string, ReturnType<typeof increment>> = {
		dislikes: increment(-1),
		swipes: increment(-1)
	};
	const scoreKeys: Record<string, string[]> = {
		genreScores: (swipe.genreIds ?? []).map(String),
		decadeScores: swipe.year !== undefined ? [decadeKey(swipe.year)] : [],
		languageScores: swipe.originalLanguage ? [swipe.originalLanguage] : []
	};
	const data: Record<string, unknown> = { ...revert, updatedAt: serverTimestamp() };
	for (const [field, keys] of Object.entries(scoreKeys)) {
		data[field] = Object.fromEntries(keys.map((key) => [key, increment(-SWIPE_WEIGHTS.left)]));
	}
	await setDoc(doc(db, 'users', uid, 'taste', mediaType), data, { merge: true });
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
