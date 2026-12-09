import {
	EmailAuthProvider,
	GoogleAuthProvider,
	createUserWithEmailAndPassword,
	linkWithCredential,
	linkWithPopup,
	onAuthStateChanged,
	sendPasswordResetEmail,
	signInAnonymously,
	signInWithEmailAndPassword,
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

function emailError(error: unknown): Error {
	const code = error instanceof Error && 'code' in error ? (error.code as string) : '';
	const messages: Record<string, string> = {
		'auth/invalid-email': 'E-mail inválido',
		'auth/user-not-found': 'Conta não encontrada',
		'auth/wrong-password': 'Senha incorreta',
		'auth/invalid-credential': 'E-mail ou senha incorretos',
		'auth/email-already-in-use': 'Este e-mail já tem uma conta — entre com a senha',
		'auth/credential-already-in-use': 'Este e-mail já está vinculado a outra conta',
		'auth/weak-password': 'Senha muito fraca — use pelo menos 6 caracteres',
		'auth/too-many-requests': 'Muitas tentativas — aguarde um pouco',
		'auth/operation-not-allowed':
			'Login por e-mail desativado — habilite "Email/Password" em Authentication > Sign-in method no console do Firebase'
	};
	return new Error(messages[code] ?? 'Erro de autenticação', { cause: error });
}

// Anônimo vincula o e-mail à mesma conta (preserva uid e salas);
// se a credencial já existir em outro uid, entra nela.
export async function signInWithEmail(email: string, password: string): Promise<User> {
	const current = auth.currentUser;
	try {
		if (current?.isAnonymous) {
			const credential = EmailAuthProvider.credential(email, password);
			const result = await linkWithCredential(current, credential);
			return result.user;
		}
		const credential = await signInWithEmailAndPassword(auth, email, password);
		return credential.user;
	} catch (error) {
		const code = error instanceof Error && 'code' in error ? (error.code as string) : '';
		if (code === 'auth/credential-already-in-use' || code === 'auth/email-already-in-use') {
			const credential = await signInWithEmailAndPassword(auth, email, password).catch((e) => {
				throw emailError(e);
			});
			return credential.user;
		}
		throw emailError(error);
	}
}

export async function signUpWithEmail(email: string, password: string): Promise<User> {
	const current = auth.currentUser;
	try {
		if (current?.isAnonymous) {
			const credential = EmailAuthProvider.credential(email, password);
			const result = await linkWithCredential(current, credential);
			return result.user;
		}
		const credential = await createUserWithEmailAndPassword(auth, email, password);
		return credential.user;
	} catch (error) {
		const code = error instanceof Error && 'code' in error ? (error.code as string) : '';
		// E-mail já cadastrado — tenta entrar com a senha informada.
		if (code === 'auth/email-already-in-use' || code === 'auth/credential-already-in-use') {
			const credential = await signInWithEmailAndPassword(auth, email, password).catch((e) => {
				throw emailError(e);
			});
			return credential.user;
		}
		throw emailError(error);
	}
}

export function resetPassword(email: string): Promise<void> {
	return sendPasswordResetEmail(auth, email).catch((e) => {
		throw emailError(e);
	});
}
