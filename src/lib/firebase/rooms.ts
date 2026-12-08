import {
	collection,
	doc,
	getDoc,
	getDocs,
	onSnapshot,
	orderBy,
	query,
	setDoc,
	serverTimestamp,
	updateDoc,
	where,
	type Timestamp,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import { rememberRoom } from '#lib/localRooms';
import type { Member, Room } from '#lib/types';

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
			joinedAt: serverTimestamp()
		},
		{ merge: true }
	);
}

export interface UserRoom {
	code: string;
	mediaType: string;
	joinedAt?: { toMillis(): number };
}

export async function getMyRooms(): Promise<(UserRoom & { roomId: string })[]> {
	const { uid } = await ensureSignedIn();
	const snapshot = await getDocs(
		query(collection(db, 'users', uid, 'rooms'), orderBy('joinedAt', 'desc'))
	);
	return snapshot.docs.map((d) => ({ roomId: d.id, ...(d.data() as UserRoom) }));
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

/** Atualiza filtros e reciclagem — só o criador (ver firestore.rules). */
export async function updateRoomSettings(
	roomId: string,
	settings: { filters: Room['filters']; recycleAfterDays: number }
): Promise<void> {
	await updateDoc(doc(db, 'rooms', roomId), {
		filters: settings.filters,
		recycleAfterDays: settings.recycleAfterDays,
		lastActivityAt: serverTimestamp()
	});
}

export async function finishRoom(roomId: string): Promise<void> {
	await updateDoc(doc(db, 'rooms', roomId), {
		status: 'finished',
		lastActivityAt: serverTimestamp()
	});
}

export type { Timestamp };
