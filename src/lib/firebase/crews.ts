import {
	arrayRemove,
	arrayUnion,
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
import { getProfile, getProfiles } from './profile';
import { libraryKey } from './library';
import { seedLibraryMatch } from './duos';
import type { LibraryEntry, MediaType, Room } from '#lib/types';

// Grupos fixos (crew): criação explícita, convite a conexões mútuas,
// semeadura incremental por pares mútuos (opção B). Ver proposta 02 §4 e
// modelo-de-dados-social.md — a lógica migra para Function no plano Blaze.

export const CREW_MIN = 3;
export const CREW_MAX = 8;
const INVITE_BATCH = 4; // teto de convites por escrita (limite de reads nas rules)
const SEED_BATCH = 20;
const SEED_LIMIT = 500;
const SYNC_CREW_LIMIT = 10; // teto de grupos sincronizados por like

export function crewRoomId(crewId: string, mediaType: MediaType): string {
	return `crew_${crewId}_${mediaType}`;
}

/**
 * Cria um grupo fixo: sala de filmes `crew_{id}_movie` com o criador em
 * `participants` e os convidados (conexões mútuas, máx. CREW_MAX-1) em
 * `invited` — a regra exige lotes de até INVITE_BATCH por escrita, então
 * convites extras são enviados num update seguinte.
 */
export async function createCrew(name: string, invitees: string[]): Promise<string> {
	const { uid } = await ensureSignedIn();
	if (!invitees.length || invitees.length > CREW_MAX - 1) {
		throw new Error(`Um grupo precisa de ${CREW_MIN} a ${CREW_MAX} pessoas (você + convidados).`);
	}
	const crewId = doc(collection(db, 'rooms')).id;
	const roomId = crewRoomId(crewId, 'movie');
	const firstBatch = invitees.slice(0, INVITE_BATCH);
	const now = serverTimestamp();
	await setDoc(doc(db, 'rooms', roomId), {
		code: '',
		createdBy: uid,
		createdAt: now,
		lastActivityAt: now,
		status: 'open',
		mode: 'continuous',
		mediaType: 'movie',
		matchRule: 'two',
		recycleAfterDays: 30,
		filters: { genres: [] },
		kind: 'crew',
		name,
		crewId,
		participants: [uid],
		invited: firstBatch
	} satisfies Omit<
		Room,
		'createdAt' | 'lastActivityAt' | 'invited' | 'deckOrder' | 'includeWatched'
	> & {
		createdAt: unknown;
		lastActivityAt: unknown;
		invited: string[];
	});

	// Convites além do primeiro lote vão em updates (participants intactos).
	for (let i = INVITE_BATCH; i < invitees.length; i += INVITE_BATCH) {
		await updateDoc(doc(db, 'rooms', roomId), {
			invited: arrayUnion(...invitees.slice(i, i + INVITE_BATCH)),
			lastActivityAt: serverTimestamp()
		});
	}

	const myProfile = await getProfile(uid);
	const batch = writeBatch(db);
	batch.set(doc(db, 'rooms', roomId, 'members', uid), {
		nickname: myProfile?.displayName || 'Eu',
		joinedAt: serverTimestamp(),
		isActive: true
	});
	batch.set(doc(db, 'users', uid, 'rooms', roomId), {
		code: '',
		mediaType: 'movie',
		kind: 'crew',
		crewId,
		name,
		archived: false,
		joinedAt: serverTimestamp()
	});
	await batch.commit();
	return crewId;
}

/**
 * Sala do tipo de mídia do grupo (séries nasce preguiçosamente na primeira
 * abertura da aba). Copia os `participants` atuais e cria members/histórico
 * de todos — participantes de crew podem escrever o histórico uns dos outros.
 */
export async function ensureCrewRoom(crewId: string, mediaType: MediaType): Promise<string> {
	const { uid } = await ensureSignedIn();
	const roomId = crewRoomId(crewId, mediaType);
	const ref = doc(db, 'rooms', roomId);
	const existing = await getDoc(ref);
	if (existing.exists()) {
		// Sala já existe — se o usuário ainda não tem histórico (entrou depois
		// da criação dela), registra agora.
		await ensureHistory(uid, roomId, existing.data() as Room);
		return roomId;
	}

	// Descobre participants/nome na sala de filmes do grupo.
	const movieRoom = await getDoc(doc(db, 'rooms', crewRoomId(crewId, 'movie')));
	if (!movieRoom.exists()) throw new Error('Grupo não encontrado');
	const crew = movieRoom.data() as Room;
	if (!(crew.participants ?? []).includes(uid)) throw new Error('Você não participa deste grupo');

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
		kind: 'crew',
		name: crew.name,
		crewId,
		participants: crew.participants
	} satisfies Omit<
		Room,
		'createdAt' | 'lastActivityAt' | 'invited' | 'deckOrder' | 'includeWatched'
	> & {
		createdAt: unknown;
		lastActivityAt: unknown;
	});

	const profiles = await getProfiles(crew.participants ?? []);
	const batch = writeBatch(db);
	for (const memberUid of crew.participants ?? []) {
		batch.set(doc(db, 'rooms', roomId, 'members', memberUid), {
			nickname: profiles.get(memberUid)?.displayName || 'Membro',
			joinedAt: serverTimestamp(),
			isActive: true
		});
		batch.set(
			doc(db, 'users', memberUid, 'rooms', roomId),
			{
				code: '',
				mediaType,
				kind: 'crew',
				crewId,
				name: crew.name ?? '',
				archived: false,
				joinedAt: serverTimestamp()
			},
			{ merge: true }
		);
	}
	await batch.commit();
	return roomId;
}

/** Histórico do usuário para uma sala crew (idempotente). */
async function ensureHistory(uid: string, roomId: string, room: Room): Promise<void> {
	if (!(room.participants ?? []).includes(uid)) return;
	await setDoc(
		doc(db, 'users', uid, 'rooms', roomId),
		{
			code: '',
			mediaType: room.mediaType,
			kind: 'crew',
			crewId: room.crewId,
			name: room.name ?? '',
			archived: false,
			joinedAt: serverTimestamp()
		},
		{ merge: true }
	);
}

/** Convidar mais conexões (só criador; até INVITE_BATCH por chamada). */
export async function inviteToCrew(roomId: string, uids: string[]): Promise<void> {
	if (!uids.length || uids.length > INVITE_BATCH) {
		throw new Error(`Convide até ${INVITE_BATCH} pessoas por vez.`);
	}
	await updateDoc(doc(db, 'rooms', roomId), {
		invited: arrayUnion(...uids),
		lastActivityAt: serverTimestamp()
	});
}

/** Convites pendentes para mim: salas crew onde estou em `invited`. */
export async function myCrewInvites(): Promise<{ roomId: string; room: Room }[]> {
	const { uid } = await ensureSignedIn();
	const snap = await getDocs(
		query(collection(db, 'rooms'), where('invited', 'array-contains', uid))
	);
	return snap.docs
		.map((d) => ({ roomId: d.id, room: d.data() as Room }))
		.filter((r) => r.room.kind === 'crew' && r.room.mediaType === 'movie');
}

/**
 * Aceita o convite: entra em `participants` de todas as salas do grupo já
 * existentes, cria member/histórico e semeia. Dois commits porque a rule de
 * `members` lê o estado pré-batch da sala.
 */
export async function acceptCrew(roomId: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	const room = (await getDoc(doc(db, 'rooms', roomId))).data() as Room | undefined;
	if (!room?.crewId) throw new Error('Convite inválido');

	const roomIds = [roomId];
	for (const mediaType of ['movie', 'tv'] as const) {
		if (mediaType === room.mediaType) continue;
		const sibling = crewRoomId(room.crewId, mediaType);
		if ((await getDoc(doc(db, 'rooms', sibling))).exists()) roomIds.push(sibling);
	}

	const join = writeBatch(db);
	for (const id of roomIds) {
		const data: Record<string, unknown> = {
			participants: arrayUnion(uid),
			lastActivityAt: serverTimestamp()
		};
		if (id === roomId) data.invited = arrayRemove(uid);
		join.update(doc(db, 'rooms', id), data);
	}
	await join.commit();

	const myProfile = await getProfile(uid);
	const batch = writeBatch(db);
	for (const id of roomIds) {
		const mediaType = id === roomId ? room.mediaType : id.endsWith('_tv') ? 'tv' : 'movie';
		batch.set(doc(db, 'rooms', id, 'members', uid), {
			nickname: myProfile?.displayName || 'Eu',
			joinedAt: serverTimestamp(),
			isActive: true
		});
		batch.set(
			doc(db, 'users', uid, 'rooms', id),
			{
				code: '',
				mediaType,
				kind: 'crew',
				crewId: room.crewId,
				name: room.name ?? '',
				archived: false,
				joinedAt: serverTimestamp()
			},
			{ merge: true }
		);
	}
	await batch.commit();
	// Semeadura incremental do novo membro (opção B por pares mútuos).
	await seedCrewMatches(roomId).catch(() => {});
}

/** Recusa o convite: só sai de `invited`. */
export async function declineCrew(roomId: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	await updateDoc(doc(db, 'rooms', roomId), {
		invited: arrayRemove(uid),
		lastActivityAt: serverTimestamp()
	});
}

/**
 * Semeadura incremental: cruza a MINHA biblioteca com a de cada outro
 * participante que é conexão mútua com shareLikesWithDuos (a regra do `get`
 * pontual já filtra — falhas viram skip). voterIds acumulam; 2+ viram match.
 */
export async function seedCrewMatches(roomId: string): Promise<number> {
	const { uid } = await ensureSignedIn();
	const room = (await getDoc(doc(db, 'rooms', roomId))).data() as Room | undefined;
	if (!room) return 0;
	const others = (room.participants ?? []).filter((p) => p !== uid);
	if (!others.length) return 0;

	const myLibrary = await getDocs(
		query(collection(db, 'users', uid, 'library'), where('mediaType', '==', room.mediaType))
	);
	const keys = myLibrary.docs.slice(0, SEED_LIMIT);
	let seeded = 0;

	for (let i = 0; i < keys.length; i += SEED_BATCH) {
		const slice = keys.slice(i, i + SEED_BATCH);
		const hits = await Promise.all(
			slice.map(async (myEntry) => {
				const inBoth = await Promise.all(
					others.map(async (otherUid) => {
						try {
							const other = await getDoc(doc(db, 'users', otherUid, 'library', myEntry.id));
							return other.exists() ? otherUid : null;
						} catch {
							return null; // não é mútuo, shareLikesWithDuos off ou erro
						}
					})
				);
				const mutuals = inBoth.filter((x): x is string => !!x);
				return mutuals.length ? { entry: myEntry.data() as LibraryEntry, mutuals } : null;
			})
		);
		for (const hit of hits) {
			if (!hit) continue;
			for (const otherUid of hit.mutuals) {
				if (await seedLibraryMatch(roomId, uid, otherUid, hit.entry)) seeded++;
			}
		}
	}
	return seeded;
}

/**
 * Sincronização contínua para grupos: um like em qualquer lugar checa os
 * grupos do usuário (teto SYNC_CREW_LIMIT) — para cada membro, 1 `get`
 * pontual; a regra já restringe a mútuos com shareLikesWithDuos.
 */
export async function syncCrewLike(
	mediaType: MediaType,
	entry: Pick<LibraryEntry, 'tmdbId' | 'title' | 'posterPath' | 'mediaType'>
): Promise<void> {
	const { uid } = await ensureSignedIn();
	const myRooms = await getDocs(collection(db, 'users', uid, 'rooms'));
	const crewRoomIds = myRooms.docs
		.filter(
			(d) => d.data().kind === 'crew' && d.data().mediaType === mediaType && !d.data().archived
		)
		.map((d) => d.id)
		.slice(0, SYNC_CREW_LIMIT);

	for (const roomId of crewRoomIds) {
		const room = (await getDoc(doc(db, 'rooms', roomId))).data() as Room | undefined;
		const others = (room?.participants ?? []).filter((p) => p !== uid);
		for (const other of others) {
			try {
				const otherEntry = await getDoc(
					doc(db, 'users', other, 'library', libraryKey(mediaType, entry.tmdbId))
				);
				if (otherEntry.exists()) await seedLibraryMatch(roomId, uid, other, entry);
			} catch {
				// não mútuo, share desligado ou erro transitório — sem sync
			}
		}
	}
}

/** Sair do grupo: remove de participants, apaga member e arquiva histórico. */
export async function leaveCrew(roomId: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	const batch = writeBatch(db);
	batch.update(doc(db, 'rooms', roomId), {
		participants: arrayRemove(uid),
		lastActivityAt: serverTimestamp()
	});
	batch.delete(doc(db, 'rooms', roomId, 'members', uid));
	batch.set(doc(db, 'users', uid, 'rooms', roomId), { archived: true }, { merge: true });
	await batch.commit();
}

/**
 * Bloqueio: quem bloqueia sai de todos os grupos em que o bloqueado
 * participa (um grupo não pode juntar duas pessoas que se bloquearam).
 */
export async function leaveCrewsWith(targetUid: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	const myRooms = await getDocs(collection(db, 'users', uid, 'rooms'));
	const crewRoomIds = myRooms.docs
		.filter((d) => d.data().kind === 'crew' && !d.data().archived)
		.map((d) => d.id);
	for (const roomId of crewRoomIds) {
		const room = (await getDoc(doc(db, 'rooms', roomId))).data() as Room | undefined;
		if (room?.participants?.includes(targetUid)) {
			await leaveCrew(roomId).catch(() => {});
		}
	}
}
