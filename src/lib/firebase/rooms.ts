import {
	collection,
	deleteDoc,
	doc,
	getCountFromServer,
	getDoc,
	getDocs,
	onSnapshot,
	orderBy,
	query,
	setDoc,
	serverTimestamp,
	updateDoc,
	where,
	writeBatch,
	type Timestamp,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { rememberRoom } from '#lib/localRooms';
import type { Member, Room, UserRoom } from '#lib/types';

export type { UserRoom };

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem I/O/0/1 ambíguos
const CODE_LENGTH = 6;

function generateCode(): string {
	return Array.from({ length: CODE_LENGTH }, () =>
		CODE_ALPHABET.charAt(Math.floor(Math.random() * CODE_ALPHABET.length))
	).join('');
}

async function findRoomByCode(code: string) {
	const q = query(collection(db, 'rooms'), where('code', '==', code.toUpperCase()));
	const snapshot = await getDocs(q);
	return snapshot.docs[0] ?? null;
}

export async function createRoom(options: {
	nickname: string;
	mediaType: Room['mediaType'];
	mode: Room['mode'];
	filters?: Room['filters'];
	name?: string;
	deckOrder?: Room['deckOrder'];
}): Promise<{ roomId: string; code: string }> {
	const { uid } = await ensureSignedIn();

	// Garante código único (baixa chance de colisão, mas re-tenta se necessário)
	let code = generateCode();
	while (await findRoomByCode(code)) {
		code = generateCode();
	}

	const roomRef = doc(collection(db, 'rooms'));
	const now = serverTimestamp();

	await setDoc(roomRef, {
		code,
		createdBy: uid,
		createdAt: now,
		lastActivityAt: now,
		status: 'open',
		mode: options.mode,
		mediaType: options.mediaType,
		matchRule: 'two',
		recycleAfterDays: 30,
		...(options.name?.trim() ? { name: options.name.trim() } : {}),
		...(options.deckOrder && options.deckOrder !== 'personalized'
			? { deckOrder: options.deckOrder }
			: {}),
		filters: Object.fromEntries(
			Object.entries(options.filters ?? { genres: [] }).filter(([, v]) => v !== undefined)
		) as Room['filters']
	} satisfies Omit<Room, 'createdAt' | 'lastActivityAt'> & {
		createdAt: unknown;
		lastActivityAt: unknown;
	});

	await joinRoom(roomRef.id, options.nickname);
	rememberRoom({
		roomId: roomRef.id,
		code,
		mediaType: options.mediaType,
		nickname: options.nickname
	});
	return { roomId: roomRef.id, code };
}

export async function joinRoomByCode(
	code: string,
	nickname: string
): Promise<{ roomId: string; code: string }> {
	await ensureSignedIn(); // autentica antes de ler — rules exigem request.auth != null
	const room = await findRoomByCode(code);
	if (!room) throw new Error(`Sala "${code}" não encontrada`);
	const data = room.data() as Room;
	if (data.status !== 'open' || isExpired(data)) throw new Error('Essa sala já foi encerrada');
	await joinRoom(room.id, nickname);
	rememberRoom({ roomId: room.id, code: data.code, mediaType: data.mediaType, nickname });
	return { roomId: room.id, code: data.code };
}

async function joinRoom(roomId: string, nickname: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	await setDoc(
		doc(db, 'rooms', roomId, 'members', uid),
		{
			nickname,
			joinedAt: serverTimestamp(),
			isActive: true
		} satisfies Omit<Member, 'joinedAt'> & { joinedAt: unknown },
		{ merge: true }
	);
	await updateDoc(doc(db, 'rooms', roomId), { lastActivityAt: serverTimestamp() });
	// Histórico do usuário (funciona também para contas anônimas)
	const room = (await getDoc(doc(db, 'rooms', roomId))).data() as Room | undefined;
	await setDoc(
		doc(db, 'users', uid, 'rooms', roomId),
		{
			code: room?.code ?? '',
			mediaType: room?.mediaType ?? 'movie',
			...(room?.kind ? { kind: room.kind } : {}),
			archived: false, // reentrar numa sala arquivada a traz de volta ao painel
			joinedAt: serverTimestamp()
		},
		{ merge: true }
	);
}

/** Atualiza filtros, reciclagem, deck e nome — só o criador (ver firestore.rules). */
export async function updateRoomSettings(
	roomId: string,
	settings: {
		filters: Room['filters'];
		recycleAfterDays: number;
		deckOrder?: Room['deckOrder'];
		includeWatched?: boolean;
		name?: string;
	}
): Promise<void> {
	await updateDoc(doc(db, 'rooms', roomId), {
		filters: settings.filters,
		recycleAfterDays: settings.recycleAfterDays,
		...(settings.deckOrder !== undefined ? { deckOrder: settings.deckOrder } : {}),
		...(settings.includeWatched !== undefined ? { includeWatched: settings.includeWatched } : {}),
		...(settings.name !== undefined ? { name: settings.name.trim() || null } : {}),
		lastActivityAt: serverTimestamp()
	});
}

/** Flags pessoais do histórico: fixar/arquivar (só valem para o próprio usuário). */
export async function setUserRoomFlags(
	roomId: string,
	flags: { pinned?: boolean; archived?: boolean }
): Promise<void> {
	const { uid } = await ensureSignedIn();
	await setDoc(doc(db, 'users', uid, 'rooms', roomId), flags, { merge: true });
}

/** Marca a última visualização de matches — base do badge "matches novos". */
export async function touchLastSeenMatches(roomId: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	await setDoc(
		doc(db, 'users', uid, 'rooms', roomId),
		{ lastSeenMatchesAt: serverTimestamp() },
		{ merge: true }
	).catch(() => {}); // sala pode não estar no histórico ainda
}

/** Remove um membro da sala — só o criador (ver firestore.rules). */
export async function removeMember(roomId: string, memberUid: string): Promise<void> {
	await deleteDoc(doc(db, 'rooms', roomId, 'members', memberUid));
}

/**
 * Reabre uma sessão única encerrada como sala contínua nova, copiando os
 * matches para não perder o que o grupo já decidiu junto.
 */
export async function reopenAsContinuous(
	roomId: string,
	nickname: string
): Promise<{ roomId: string; code: string }> {
	const room = await getRoom(roomId);
	if (!room) throw new Error('Sala não encontrada');
	const { roomId: newRoomId, code } = await createRoom({
		nickname,
		mediaType: room.mediaType,
		mode: 'continuous',
		filters: room.filters,
		name: room.name,
		deckOrder: room.deckOrder
	});
	const matches = await getDocs(collection(db, 'rooms', roomId, 'matches'));
	const batch = writeBatch(db);
	for (const matchDoc of matches.docs) {
		batch.set(doc(db, 'rooms', newRoomId, 'matches', matchDoc.id), matchDoc.data());
	}
	await batch.commit();
	return { roomId: newRoomId, code };
}

export async function getMyRooms(): Promise<(UserRoom & { roomId: string })[]> {
	const { uid } = await ensureSignedIn();
	const snapshot = await getDocs(
		query(collection(db, 'users', uid, 'rooms'), orderBy('joinedAt', 'desc'))
	);
	return snapshot.docs.map((d) => ({ roomId: d.id, ...(d.data() as UserRoom) }));
}

export interface RoomCard {
	userRoom: UserRoom & { roomId: string };
	room: Room | null;
	members: (Member & { uid: string })[];
	memberCount: number;
	newMatches: number;
}

/**
 * Monta o painel de salas: lê o histórico do usuário e busca o doc de cada
 * sala em paralelo (teto de `limit` não arquivadas), com a contagem de
 * matches novos desde `lastSeenMatchesAt`.
 */
export async function getRoomCards(limit = 30): Promise<RoomCard[]> {
	const mine = await getMyRooms();
	const active = mine.filter((r) => !r.archived).slice(0, limit);
	const archived = mine.filter((r) => r.archived);
	return Promise.all(
		[...active, ...archived].map(async (userRoom) => {
			const room = await getRoom(userRoom.roomId);
			const seenAt = userRoom.lastSeenMatchesAt;
			const [membersSnap, newMatches] = await Promise.all([
				getDocs(collection(db, 'rooms', userRoom.roomId, 'members')),
				seenAt
					? getCountFromServer(
							query(
								collection(db, 'rooms', userRoom.roomId, 'matches'),
								where('matchedAt', '>', seenAt)
							)
						)
					: Promise.resolve(null)
			]);
			const members = membersSnap.docs.map((d) => ({
				uid: d.id,
				...(d.data() as Member)
			}));
			return {
				userRoom,
				room,
				members,
				memberCount: members.filter((m) => m.isActive).length,
				newMatches: newMatches?.data().count ?? 0
			};
		})
	);
}

export async function getRoom(roomId: string): Promise<Room | null> {
	const snapshot = await getDoc(doc(db, 'rooms', roomId));
	if (!snapshot.exists()) return null;
	return snapshot.data() as Room;
}

/** Acompanha a sala em tempo real — mudanças do host chegam a todos os membros. */
export function subscribeRoom(roomId: string, callback: (room: Room | null) => void): Unsubscribe {
	return onSnapshot(doc(db, 'rooms', roomId), (snapshot) => {
		// 'estimate' evita lastActivityAt nulo enquanto o serverTimestamp local está pendente
		callback(snapshot.exists() ? (snapshot.data({ serverTimestamps: 'estimate' }) as Room) : null);
	});
}

export const SINGLE_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dias

/** Sala de sessão única expirada por inatividade? */
export function isExpired(room: Room): boolean {
	if (room.mode !== 'single_session' || room.status !== 'open') return false;
	return room.lastActivityAt.toMillis() + SINGLE_SESSION_TTL_MS < Date.now();
}

export async function updateRecycleDays(roomId: string, days: number): Promise<void> {
	await updateDoc(doc(db, 'rooms', roomId), { recycleAfterDays: days });
}

export async function finishRoom(roomId: string): Promise<void> {
	await updateDoc(doc(db, 'rooms', roomId), {
		status: 'finished',
		lastActivityAt: serverTimestamp()
	});
}

export type { Timestamp };
