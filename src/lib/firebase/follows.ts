import {
	collection,
	deleteDoc,
	doc,
	getDoc,
	getDocs,
	onSnapshot,
	query,
	serverTimestamp,
	writeBatch,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';

/**
 * Seguir é unilateral (modelo Instagram): escreve a aresta `following` e o
 * espelho `followers` no alvo. Efeitos (dupla, interseção) só existem quando
 * o follow é mútuo — verificados em `duos.ts`, chamado após o follow.
 */
export async function follow(targetUid: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	const batch = writeBatch(db);
	batch.set(doc(db, 'users', uid, 'following', targetUid), {
		createdAt: serverTimestamp()
	});
	batch.set(doc(db, 'users', targetUid, 'followers', uid), {
		createdAt: serverTimestamp()
	});
	await batch.commit();
}

/** Deixa de seguir: a sala da dupla é arquivada/finalizada em `duos.ts`. */
export async function unfollow(targetUid: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	const batch = writeBatch(db);
	batch.delete(doc(db, 'users', uid, 'following', targetUid));
	batch.delete(doc(db, 'users', targetUid, 'followers', uid));
	await batch.commit();
}

/**
 * Bloquear remove os follows nos dois sentidos e impede novos follows
 * (a rule de `following` valida `blocked`). Também apaga o follow do alvo
 * em mim — o que só é possível porque o alvo não pode se recusar a me
 * deixar de seguir (delete de followers permite o dono do doc).
 */
export async function block(targetUid: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	const batch = writeBatch(db);
	batch.set(doc(db, 'users', uid, 'blocked', targetUid), {
		createdAt: serverTimestamp()
	});
	// Remove minhas arestas nos dois sentidos.
	batch.delete(doc(db, 'users', uid, 'following', targetUid));
	batch.delete(doc(db, 'users', targetUid, 'followers', uid));
	await batch.commit();

	// Arestas reversas pertencem ao alvo — só o próprio pode apagá-las.
	// Bloquear impede *novos* follows e convites; se o alvo me seguia, ele
	// continuará seguindo até deixar de seguir (a dupla, se existir, é
	// desativada pelo chamador via deactivateDuo).
}

export async function unblock(targetUid: string): Promise<void> {
	const { uid } = await ensureSignedIn();
	await deleteDoc(doc(db, 'users', uid, 'blocked', targetUid));
}

export async function isFollowing(targetUid: string): Promise<boolean> {
	const { uid } = await ensureSignedIn();
	return (await getDoc(doc(db, 'users', uid, 'following', targetUid))).exists();
}

export async function isMutual(otherUid: string): Promise<boolean> {
	const { uid } = await ensureSignedIn();
	const [a, b] = await Promise.all([
		getDoc(doc(db, 'users', uid, 'following', otherUid)),
		getDoc(doc(db, 'users', otherUid, 'following', uid))
	]);
	return a.exists() && b.exists();
}

/** Uids que eu sigo e que me seguem de volta (duplas). */
export async function getMutuals(): Promise<string[]> {
	const { uid } = await ensureSignedIn();
	const following = await getDocs(collection(db, 'users', uid, 'following'));
	const mutuals = await Promise.all(
		following.docs.map(async (edge) => {
			const back = await getDoc(doc(db, 'users', edge.id, 'following', uid));
			return back.exists() ? edge.id : null;
		})
	);
	return mutuals.filter((x): x is string => x !== null);
}

export interface FollowEdge {
	createdAt?: { toMillis(): number };
}

export function subscribeFollowing(callback: (uids: string[]) => void): Unsubscribe {
	let unsub: Unsubscribe = () => {};
	void ensureSignedIn().then(({ uid }) => {
		unsub = onSnapshot(collection(db, 'users', uid, 'following'), (snapshot) => {
			callback(snapshot.docs.map((d) => d.id));
		});
	});
	return () => unsub();
}

export function subscribeFollowers(callback: (uids: string[]) => void): Unsubscribe {
	let unsub: Unsubscribe = () => {};
	void ensureSignedIn().then(({ uid }) => {
		unsub = onSnapshot(collection(db, 'users', uid, 'followers'), (snapshot) => {
			callback(snapshot.docs.map((d) => d.id));
		});
	});
	return () => unsub();
}

/** Uids das pessoas com quem já dividi sala (sugestão de conexão). */
export async function getRoommates(): Promise<string[]> {
	const { uid } = await ensureSignedIn();
	const myRooms = await getDocs(collection(db, 'users', uid, 'rooms'));
	const uids = new Set<string>();
	await Promise.all(
		myRooms.docs.map(async (roomDoc) => {
			const members = await getDocs(query(collection(db, 'rooms', roomDoc.id, 'members')));
			for (const member of members.docs) {
				if (member.id !== uid) uids.add(member.id);
			}
		})
	);
	return [...uids];
}
