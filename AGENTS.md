# Verification

- Run `npm run check` for Svelte and TypeScript diagnostics.
- Run `node --test firestore.rules.test.mjs` for Firestore rule regression coverage. Start the project's Firebase emulators first with `npm run emulators`. The test connects only to local Auth (9099) and Firestore (8180), uses project `movie-match-web`, and creates isolated test users and room documents.
- The current ESLint type-aware project configuration does not include the root `.mjs` rule test; Prettier can check it with `npx prettier --check firestore.rules.test.mjs`.
