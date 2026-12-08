import { initializeApp, getApps } from 'firebase/app';
import { getAuth, connectAuthEmulator } from 'firebase/auth';
import {
	getFirestore,
	persistentLocalCache,
	initializeFirestore,
	connectFirestoreEmulator
} from 'firebase/firestore';
import { browser, dev } from '$app/env';
import {
	PUBLIC_FIREBASE_API_KEY,
	PUBLIC_FIREBASE_AUTH_DOMAIN,
	PUBLIC_FIREBASE_PROJECT_ID,
	PUBLIC_FIREBASE_STORAGE_BUCKET,
	PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
	PUBLIC_FIREBASE_APP_ID,
	PUBLIC_FIREBASE_EMULATOR
} from '$app/env/public';

// No emulador, o SDK valida que projectId bate com o do emulador — manter
// o projeto real funciona, pois as regras/índices vêm do firebase.json.
const firebaseConfig = {
	apiKey: PUBLIC_FIREBASE_API_KEY,
	authDomain: PUBLIC_FIREBASE_AUTH_DOMAIN,
	projectId: PUBLIC_FIREBASE_PROJECT_ID,
	storageBucket: PUBLIC_FIREBASE_STORAGE_BUCKET,
	messagingSenderId: PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
	appId: PUBLIC_FIREBASE_APP_ID
};

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
const useEmulator = dev && PUBLIC_FIREBASE_EMULATOR === 'true';

// Cache offline nativo — swipes feitos offline sincronizam ao reconectar.
// Desativado no emulador para não mascarar comportamento de sync real.
export const db =
	browser && !useEmulator
		? initializeFirestore(app, { localCache: persistentLocalCache() })
		: getFirestore(app);

export const auth = getAuth(app);

if (useEmulator) {
	connectFirestoreEmulator(db, 'localhost', 8180);
	connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true });
}
