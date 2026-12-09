import {
	collection,
	doc,
	getDoc,
	getDocs,
	query,
	serverTimestamp,
	setDoc,
	updateDoc,
	where,
	writeBatch
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { getProfile } from './profile';
import { libraryKey } from './library';
import { watchProviders } from '#lib/tmdb/client';
import type { LibraryEntry, MediaType, Room, RoomMatch } from '#lib/types';

// Módulo isolado para a interseção de bibliotecas (opção B, plano Spark):
// quando o plano Blaze sair do standby, esta lógica migra para Cloud
// Function sem mudar o modelo de dados — ver modelo-de-dados-social.md.

const SEED_BATCH = 20; // gets paralelos por lote ao checar a biblioteca do outro
const SEED_LIMIT = 500; // teto de entradas da própria biblioteca verificadas

export function duoRoomId(a: string, b: string, mediaType: MediaType): string {
	const [menor, maior] = [a, b].sort();
	return `duo_${menor}_${maior}_${mediaType}`;
}

function otherParticipant(roomId: string, myUid: string): string | null {
	const parts = roomId.split('_');
	if (parts.length !== 4 || parts[0] !== 'duo') return null;
	return parts[1] === myUid ? parts[2] : parts[1];
}

/** Cria (se preciso) a sala da dupla para o tipo de mídia dado. */
export async function ensureDuoRoom(
	otherUid: string,
	mediaType: MediaType = 'movie'
): Promise<string> {
	const { uid } = await ensureSignedIn();
	const [menor, maior] = [uid, otherUid].sort();
	const roomId = duoRoomId(uid, otherUid, mediaType);
	const ref = doc(db, 'rooms', roomId);
	const existing = await getDoc(ref);
	if (existing.exists()) return roomId;

	const now = serverTimestamp();
	await setDoc(ref, {
		code: '',
		createdBy: uid,
		createdAt: now,
		lastActivityAt: now,
		status: 'open',
		mode: 'continuous',
		mediaType,
		matchRule: 'two',
		recycleAfterDays: 30,
		filters: { genres: [] },
		kind: 'duo',
		participants: [menor, maior]
	} satisfies Omit<
		Room,
		'createdAt' | 'lastActivityAt' | 'name' | 'invited' | 'deckOrder' | 'includeWatched'
	> & {
		createdAt: unknown;
		lastActivityAt: unknown;
	});

	// Members dos dois — a rule permite o parceiro criar o membro do outro em duo.
	const [myProfile, otherProfile] = await Promise.all([getProfile(uid), getProfile(otherUid)]);
	const batch = writeBatch(db);
	for (const [memberUid, nickname] of [
		[uid, myProfile?.displayName || 'Eu'],
		[otherUid, otherProfile?.displayName || 'Dupla']
	] as const) {
		batch.set(doc(db, 'rooms', roomId, 'members', memberUid), {
			nickname,
			joinedAt: serverTimestamp(),
			isActive: true
		});
		batch.set(
			doc(db, 'users', memberUid, 'rooms', roomId),
			{
				code: '',
				mediaType,
				kind: 'duo',
				archived: false,
				joinedAt: serverTimestamp()
			},
			{ merge: true }
		);
	}
	await batch.commit();
	return roomId;
}

/**
 * Semeadura opção B: para cada título da MINHA biblioteca, pergunta via
 * `get` pontual se o outro também o curtiu (rules só permitem isso a
 * mútuos com shareLikesWithDuos). Cada hit vira match origin:'library'
 * via a mesma deduplicação do tally (voterIds).
 */
export async function seedDuoMatches(
	otherUid: string,
	mediaType: MediaType = 'movie'
): Promise<number> {
	const { uid } = await ensureSignedIn();
	const roomId = duoRoomId(uid, otherUid, mediaType);
	const myLibrary = await getDocs(
		query(collection(db, 'users', uid, 'library'), where('mediaType', '==', mediaType))
	);
	const keys = myLibrary.docs.slice(0, SEED_LIMIT);
	let seeded = 0;

	for (let i = 0; i < keys.length; i += SEED_BATCH) {
		const slice = keys.slice(i, i + SEED_BATCH);
		const hits = await Promise.all(
			slice.map(async (myEntry) => {
				try {
					const other = await getDoc(doc(db, 'users', otherUid, 'library', myEntry.id));
					return other.exists() ? (myEntry.data() as LibraryEntry) : null;
				} catch {
					return null; // shareLikesWithDuos desligado ou erro transitório
				}
			})
		);
		await Promise.all(
			hits.map(async (entry) => {
				if (!entry) return;
				if (await seedLibraryMatch(roomId, uid, otherUid, entry)) seeded++;
			})
		);
	}
	return seeded;
}

/**
 * Grava um match de biblioteca na sala via o mesmo tally/deduplicação
 * dos swipes: voterIds acumulam e o match nasce com 2+.
 */
export async function seedLibraryMatch(
	roomId: string,
	voterA: string,
	voterB: string,
	entry: Pick<LibraryEntry, 'tmdbId' | 'title' | 'posterPath'>
): Promise<boolean> {
	const tallyRef = doc(db, 'rooms', roomId, 'tally', String(entry.tmdbId));
	const tally = await getDoc(tallyRef);
	const voterIds: string[] = tally.exists() ? ((tally.data().voterIds as string[]) ?? []) : [];
	for (const voter of [voterA, voterB]) {
		if (!voterIds.includes(voter)) voterIds.push(voter);
	}
	await setDoc(tallyRef, { likeCount: voterIds.length, voterIds }, { merge: true });
	if (voterIds.length < 2) return false;

	const matchRef = doc(db, 'rooms', roomId, 'matches', String(entry.tmdbId));
	if ((await getDoc(matchRef)).exists()) return false;
	const providers = await watchProviders((entry as LibraryEntry).mediaType ?? 'movie', entry.tmdbId)
		.then((ps) =>
			ps.map((p) => ({ providerId: p.provider_id, name: p.provider_name, logoPath: p.logo_path }))
		)
		.catch(() => []);
	const matchData: Omit<RoomMatch, 'matchedAt'> & { matchedAt: unknown } = {
		movieId: entry.tmdbId,
		title: entry.title,
		posterPath: entry.posterPath,
		voterIds,
		providers,
		matchedAt: serverTimestamp(),
		watched: false,
		origin: 'library'
	};
	await setDoc(matchRef, matchData);
	return true;
}

/**
 * Sincronização contínua: um like em qualquer lugar checa as duplas do
 * usuário — se a outra pessoa já tem o título na biblioteca, vira match
 * na sala da dupla. Chamado fora da transação do swipe (não bloqueia).
 */
export async function syncDuoLike(
	mediaType: MediaType,
	entry: Pick<LibraryEntry, 'tmdbId' | 'title' | 'posterPath' | 'mediaType'>
): Promise<void> {
	const { uid } = await ensureSignedIn();
	const myRooms = await getDocs(collection(db, 'users', uid, 'rooms'));
	const duoRoomIds = myRooms.docs
		.filter(
			(d) => d.data().kind === 'duo' && d.data().mediaType === mediaType && !d.data().archived
		)
		.map((d) => d.id);

	for (const roomId of duoRoomIds) {
		const other = otherParticipant(roomId, uid);
		if (!other) continue;
		try {
			const otherEntry = await getDoc(
				doc(db, 'users', other, 'library', libraryKey(mediaType, entry.tmdbId))
			);
			if (otherEntry.exists()) {
				await seedLibraryMatch(roomId, uid, other, entry);
			}
		} catch {
			// shareLikesWithDuos desligado ou erro transitório — sem sync
		}
	}
}

/** Unfollow: encerra a sala da dupla e arquiva o histórico dos dois. */
export async function deactivateDuo(otherUid: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	for (const mediaType of ['movie', 'tv'] as const) {
		const roomId = duoRoomId(uid, otherUid, mediaType);
		const ref = doc(db, 'rooms', roomId);
		if (!(await getDoc(ref)).exists()) continue;
		await updateDoc(ref, { status: 'finished', lastActivityAt: serverTimestamp() });
		await setDoc(doc(db, 'users', uid, 'rooms', roomId), { archived: true }, { merge: true });
	}
}

/** Refollow: reativa salas de dupla previamente encerradas. */
export async function reactivateDuo(otherUid: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	for (const mediaType of ['movie', 'tv'] as const) {
		const roomId = duoRoomId(uid, otherUid, mediaType);
		const ref = doc(db, 'rooms', roomId);
		if (!(await getDoc(ref)).exists()) continue;
		await updateDoc(ref, { status: 'open', lastActivityAt: serverTimestamp() });
		await setDoc(doc(db, 'users', uid, 'rooms', roomId), { archived: false }, { merge: true });
	}
}

/**
 * Ponto único chamado após `follow`: se virou mútuo, garante a sala de
 * filmes, semeia os matches e reativa se a dupla já existia.
 */
export async function onFollow(targetUid: string): Promise<{ mutual: boolean; seeded: number }> {
	const { uid } = await ensureSignedIn();
	const back = await getDoc(doc(db, 'users', targetUid, 'following', uid));
	if (!back.exists()) return { mutual: false, seeded: 0 };
	const roomId = await ensureDuoRoom(targetUid, 'movie');
	const room = await getDoc(doc(db, 'rooms', roomId));
	if (room.data()?.status === 'finished') await reactivateDuo(targetUid);
	const seeded = await seedDuoMatches(targetUid, 'movie');
	return { mutual: true, seeded };
}

/** Ao deixar de seguir, além do unfollow desativa a dupla. */
export async function onUnfollow(targetUid: string): Promise<void> {
	await deactivateDuo(targetUid);
}
