import {
	GoogleAuthProvider,
	linkWithPopup,
	onAuthStateChanged,
	signInAnonymously,
	signInWithPopup,
	signOut,
	type User
} from 'firebase/auth';
import { readable } from 'svelte/store';
import { auth } from './app';

// undefined = ainda carregando, null = não autenticado, User = autenticado
export const user = readable<User | null | undefined>(undefined, (set) => {
	return onAuthStateChanged(auth, set);
});

export async function ensureSignedIn(): Promise<User> {
	if (auth.currentUser) return auth.currentUser;
	try {
		const credential = await signInAnonymously(auth);
		return credential.user;
	} catch (error) {
		if (
			error instanceof Error &&
			'code' in error &&
			['auth/admin-restricted-operation', 'auth/operation-not-allowed'].includes(
				error.code as string
			)
		) {
			throw new Error(
				'Login anônimo desativado — habilite "Anonymous" em Authentication > Sign-in method no console do Firebase',
				{ cause: error }
			);
		}
		throw error;
	}
}

export function logout(): Promise<void> {
	return signOut(auth);
}

const googleProvider = new GoogleAuthProvider();

// Se o usuário já está anônimo, vincula o Google à mesma conta —
// preserva o uid (e, consequentemente, salas/memberships existentes).
export async function signInWithGoogle(): Promise<User> {
	const current = auth.currentUser;
	try {
		const credential = current?.isAnonymous
			? await linkWithPopup(current, googleProvider)
			: await signInWithPopup(auth, googleProvider);
		return credential.user;
	} catch (error) {
		// Conta Google já existe vinculada a outro uid — faz login nela.
		if (
			error instanceof Error &&
			'code' in error &&
			error.code === 'auth/credential-already-in-use'
		) {
			const credential = await signInWithPopup(auth, googleProvider);
			return credential.user;
		}
		throw error;
	}
}
