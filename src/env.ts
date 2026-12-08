import { defineEnvVars } from '@sveltejs/kit/env';

// Variáveis públicas, embutidas no bundle em build time.
// Valores vêm do .env (ver .env.example).
export const variables = defineEnvVars({
	PUBLIC_FIREBASE_API_KEY: { public: true, static: true },
	PUBLIC_FIREBASE_AUTH_DOMAIN: { public: true, static: true },
	PUBLIC_FIREBASE_PROJECT_ID: { public: true, static: true },
	PUBLIC_FIREBASE_STORAGE_BUCKET: { public: true, static: true },
	PUBLIC_FIREBASE_MESSAGING_SENDER_ID: { public: true, static: true },
	PUBLIC_FIREBASE_APP_ID: { public: true, static: true },
	PUBLIC_FIREBASE_EMULATOR: {
		public: true,
		static: true,
		schema: (value) => value ?? 'false'
	},
	PUBLIC_TMDB_API_KEY: { public: true, static: true }
});
