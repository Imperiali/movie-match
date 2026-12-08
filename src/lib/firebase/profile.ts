import {
	doc,
	getDoc,
	onSnapshot,
	runTransaction,
	serverTimestamp,
	setDoc,
	type Timestamp,
	type Unsubscribe
} from 'firebase/firestore';
import { db } from './app';
import { ensureSignedIn } from './auth';
import type { UserProfile, Visibility } from '#lib/types';

export const DEFAULT_SETTINGS: UserProfile['settings'] = {
	libraryVisibility: 'private',
	shareLikesWithDuos: true,
	reviewVisibility: 'mutuals'
};

const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;

export function normalizeHandle(input: string): string {
	return input.trim().toLowerCase().replace(/^@/, '');
}

export function isValidHandle(handle: string): boolean {
	return HANDLE_PATTERN.test(handle);
}

export interface ProfileUser {
	uid: string;
	displayName: string | null;
	photoURL: string | null;
	isAnonymous: boolean;
}

/** Cria o doc de perfil no primeiro acesso; sincroniza nome/foto do provedor. */
export async function ensureProfile(user: ProfileUser): Promise<UserProfile> {
	const ref = doc(db, 'users', user.uid);
	const snapshot = await getDoc(ref);
	if (snapshot.exists()) {
		const profile = snapshot.data() as UserProfile;
		const patch: Record<string, unknown> = {};
		if (user.displayName && user.displayName !== profile.displayName) {
			patch.displayName = user.displayName;
		}
		if (user.photoURL && user.photoURL !== profile.photoURL) patch.photoURL = user.photoURL;
		if (profile.isAnonymous !== user.isAnonymous) patch.isAnonymous = user.isAnonymous;
		// Docs parciais (criados por writers que usam merge) ganham os defaults.
		if (!profile.settings) patch.settings = DEFAULT_SETTINGS;
		if (!profile.stats) patch.stats = { likes: 0, superLikes: 0, matches: 0, watched: 0 };
		if (Object.keys(patch).length) await setDoc(ref, patch, { merge: true });
		return { ...profile, ...patch };
	}
	const profile = {
		displayName: user.displayName ?? '',
		...(user.photoURL ? { photoURL: user.photoURL } : {}),
		isAnonymous: user.isAnonymous,
		createdAt: serverTimestamp(),
		settings: DEFAULT_SETTINGS,
		stats: { likes: 0, superLikes: 0, matches: 0, watched: 0 }
	};
	await setDoc(ref, profile);
	return { ...profile, createdAt: { toMillis: () => Date.now() } as Timestamp };
}

export async function getProfile(uid: string): Promise<UserProfile | null> {
	const snapshot = await getDoc(doc(db, 'users', uid));
	return snapshot.exists() ? (snapshot.data() as UserProfile) : null;
}

export function subscribeProfile(
	uid: string,
	callback: (profile: UserProfile | null) => void
): Unsubscribe {
	return onSnapshot(doc(db, 'users', uid), (snapshot) => {
		callback(snapshot.exists() ? (snapshot.data() as UserProfile) : null);
	});
}

export async function getProfileByHandle(
	handle: string
): Promise<{ uid: string; profile: UserProfile } | null> {
	const handleDoc = await getDoc(doc(db, 'handles', normalizeHandle(handle)));
	const uid = handleDoc.data()?.uid as string | undefined;
	if (!uid) return null;
	const profile = await getProfile(uid);
	return profile ? { uid, profile } : null;
}

/** Reserva @handle numa transação: o handle não pode estar em uso por outro uid. */
export async function claimHandle(handle: string): Promise<string> {
	const { uid } = await ensureSignedIn();
	const normalized = normalizeHandle(handle);
	if (!isValidHandle(normalized)) {
		throw new Error('Use 3–20 caracteres: letras minúsculas, números e _');
	}
	const handleRef = doc(db, 'handles', normalized);
	const profileRef = doc(db, 'users', uid);
	await runTransaction(db, async (tx) => {
		const existing = await tx.get(handleRef);
		if (existing.exists() && existing.data().uid !== uid) {
			throw new Error(`@${normalized} já está em uso`);
		}
		const previous = await tx.get(profileRef);
		const oldHandle = previous.data()?.handle as string | undefined;
		if (oldHandle && oldHandle !== normalized) {
			tx.delete(doc(db, 'handles', oldHandle));
		}
		tx.set(handleRef, { uid });
		tx.set(profileRef, { handle: normalized }, { merge: true });
	});
	return normalized;
}

export async function updateProfile(
	patch: Partial<Pick<UserProfile, 'displayName' | 'photoURL'>>
): Promise<void> {
	const { uid } = await ensureSignedIn();
	await setDoc(doc(db, 'users', uid), patch, { merge: true });
}

export async function updateSettings(
	patch: Partial<{
		libraryVisibility: Visibility;
		shareLikesWithDuos: boolean;
		reviewVisibility: Visibility;
	}>
): Promise<void> {
	const { uid } = await ensureSignedIn();
	const data = Object.fromEntries(
		Object.entries(patch).map(([key, value]) => [`settings.${key}`, value])
	);
	await setDoc(doc(db, 'users', uid), data, { merge: true });
}

/** Busca exata por @handle — não há busca aberta por nome (decisão de produto). */
export async function findUidByHandle(handle: string): Promise<string | null> {
	const snapshot = await getDoc(doc(db, 'handles', normalizeHandle(handle)));
	return (snapshot.data()?.uid as string | undefined) ?? null;
}

/** Perfis de uma lista de uids (ex.: membros de sala com conta). */
export async function getProfiles(uids: string[]): Promise<Map<string, UserProfile>> {
	const result = new Map<string, UserProfile>();
	await Promise.all(
		uids.map(async (uid) => {
			const profile = await getProfile(uid);
			if (profile) result.set(uid, profile);
		})
	);
	return result;
}

/** Lista todos os perfis com handle (para "pessoas das suas salas" filtrar). */
export async function listHandledUids(uids: string[]): Promise<string[]> {
	const handled: string[] = [];
	const chunks = uids.filter((uid) => uid);
	await Promise.all(
		chunks.map(async (uid) => {
			const profile = await getProfile(uid);
			if (profile?.handle) handled.push(uid);
		})
	);
	return handled;
}
