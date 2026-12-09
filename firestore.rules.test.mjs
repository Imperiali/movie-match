import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import {
	arrayRemove,
	arrayUnion,
	collection,
	connectFirestoreEmulator,
	deleteDoc,
	doc,
	getDoc,
	getDocs,
	getFirestore,
	query,
	serverTimestamp,
	setDoc,
	updateDoc,
	where
} from 'firebase/firestore';

/** @type {import('firebase/app').FirebaseApp[]} */
const apps = [];
async function client() {
	const app = initializeApp(
		{ projectId: 'movie-match-web', apiKey: 'emulator-only' },
		`rules-test-${crypto.randomUUID()}`
	);
	apps.push(app);
	const auth = getAuth(app);
	connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
	const db = getFirestore(app);
	connectFirestoreEmulator(db, '127.0.0.1', 8180);
	const { user } = await signInAnonymously(auth);
	return { db, uid: user.uid };
}

void test('swipe rules allow own history and dislike undo without exposing other votes', async () => {
	try {
		const owner = await client();
		const other = await client();
		const roomId = `rules-test-${crypto.randomUUID()}`;
		await setDoc(doc(owner.db, 'rooms', roomId), { status: 'open' });
		await setDoc(doc(owner.db, 'rooms', roomId, 'members', owner.uid), { isActive: true });
		const votes = collection(owner.db, 'rooms', roomId, 'swipes');
		const ownHistory = query(votes, where('uid', '==', owner.uid));
		assert.equal((await getDocs(ownHistory)).size, 0);
		const dislike = doc(votes, `${owner.uid}_1`);
		await setDoc(dislike, { uid: owner.uid, movieId: 1, direction: 'left' });
		assert.equal((await getDocs(ownHistory)).size, 1);
		assert.equal((await getDoc(dislike)).data().uid, owner.uid);
		await assert.rejects(getDocs(votes), { code: 'permission-denied' });
		await assert.rejects(
			getDocs(
				query(collection(other.db, 'rooms', roomId, 'swipes'), where('uid', '==', owner.uid))
			),
			{ code: 'permission-denied' }
		);
		await assert.rejects(deleteDoc(doc(other.db, 'rooms', roomId, 'swipes', dislike.id)), {
			code: 'permission-denied'
		});
		const like = doc(votes, `${owner.uid}_2`);
		await setDoc(like, { uid: owner.uid, movieId: 2, direction: 'right' });
		await assert.rejects(deleteDoc(like), { code: 'permission-denied' });
		// Re-swipe: o dono pode sobrescrever o próprio voto; outro membro não pode.
		await setDoc(like, { uid: owner.uid, movieId: 2, direction: 'up' });
		await assert.rejects(
			setDoc(doc(other.db, 'rooms', roomId, 'swipes', like.id), {
				uid: other.uid,
				movieId: 2,
				direction: 'left'
			}),
			{ code: 'permission-denied' }
		);
		await deleteDoc(dislike);
		assert.deepEqual(
			(await getDocs(ownHistory)).docs.map((vote) => vote.id),
			[like.id]
		);
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

void test('room settings are host-only while members can update operational fields', async () => {
	try {
		const host = await client();
		const guest = await client();
		const roomId = `rules-test-${crypto.randomUUID()}`;
		await setDoc(doc(host.db, 'rooms', roomId), {
			createdBy: host.uid,
			status: 'open',
			mode: 'continuous',
			mediaType: 'movie',
			matchRule: 'two',
			recycleAfterDays: 30,
			filters: { genres: [] }
		});
		await setDoc(doc(host.db, 'rooms', roomId, 'members', host.uid), { isActive: true });
		await setDoc(doc(guest.db, 'rooms', roomId, 'members', guest.uid), { isActive: true });
		const room = doc(host.db, 'rooms', roomId);
		await updateDoc(room, { filters: { genres: [28] }, recycleAfterDays: 10 });
		await assert.rejects(updateDoc(doc(guest.db, 'rooms', roomId), { filters: { genres: [35] } }), {
			code: 'permission-denied'
		});
		await assert.rejects(updateDoc(doc(guest.db, 'rooms', roomId), { recycleAfterDays: 5 }), {
			code: 'permission-denied'
		});
		await assert.rejects(updateDoc(doc(guest.db, 'rooms', roomId), { matchRule: 'all' }), {
			code: 'permission-denied'
		});
		await updateDoc(doc(guest.db, 'rooms', roomId), { lastActivityAt: serverTimestamp() });
		const snapshot = await getDoc(doc(guest.db, 'rooms', roomId));
		assert.deepEqual(snapshot.data().filters, { genres: [28] });
		assert.equal(snapshot.data().recycleAfterDays, 10);
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

const EMULATOR_BASE = 'http://127.0.0.1:8180';
const PROJECT = 'movie-match-web';

/**
 * Escreve um documento no emulador ignorando as rules (Bearer owner).
 * Usado para semear estado que as rules só permitem com conta Google
 * (follows) ou para montar cenários de leitura de outros usuários.
 */
/**
 * @param {string} path
 * @param {Record<string, unknown>} fields
 */
async function seedDoc(path, fields) {
	const response = await fetch(
		`${EMULATOR_BASE}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`,
		{
			method: 'PATCH',
			headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
			body: JSON.stringify({ fields })
		}
	);
	assert.ok(response.ok, `seedDoc ${path} falhou: ${response.status}`);
}

// Atalhos para montar documentos via REST do emulador.
/** @param {string} v */
const str = (v) => ({ stringValue: v });
/** @param {number} v */
const num = (v) => ({ integerValue: v });
/** @param {unknown[]} items */
const arr = (items = []) => ({ arrayValue: { values: items } });
const ts = { timestampValue: new Date(0).toISOString() };

/** Garante o doc de perfil com as settings padrão de um usuário real. */
async function seedProfile(uid, overrides = {}) {
	await seedDoc(`users/${uid}`, {
		displayName: { stringValue: 'Seed' },
		isAnonymous: { booleanValue: false },
		settings: {
			mapValue: {
				fields: {
					libraryVisibility: { stringValue: 'private' },
					shareLikesWithDuos: { booleanValue: true },
					reviewVisibility: { stringValue: 'mutuals' },
					...overrides
				}
			}
		}
	});
}

void test('library is private by default; mutuals with opt-in can probe single keys', async () => {
	try {
		const me = await client();
		const stranger = await client();
		const buddy = await client();
		await seedProfile(me.uid);
		await seedProfile(buddy.uid);
		const key = 'movie_603';
		const entry = doc(me.db, 'users', me.uid, 'library', key);
		await setDoc(entry, { tmdbId: 603, mediaType: 'movie', title: 'Matrix', superLiked: false });
		// Dono lê e lista a própria biblioteca.
		assert.ok((await getDoc(entry)).exists());
		assert.equal((await getDocs(collection(me.db, 'users', me.uid, 'library'))).size, 1);
		// Estranho (não mútuo): nem list nem get pontual.
		await assert.rejects(getDoc(doc(stranger.db, 'users', me.uid, 'library', key)), {
			code: 'permission-denied'
		});
		await assert.rejects(getDocs(collection(stranger.db, 'users', me.uid, 'library')), {
			code: 'permission-denied'
		});
		// Follow mútuo semeado (create exige conta Google — fora do escopo do teste).
		await seedDoc(`users/${buddy.uid}/following/${me.uid}`, {
			createdAt: { timestampValue: new Date(0).toISOString() }
		});
		await seedDoc(`users/${me.uid}/following/${buddy.uid}`, {
			createdAt: { timestampValue: new Date(0).toISOString() }
		});
		// Mútuo com shareLikesWithDuos (padrão): get pontual ok, list continua negado.
		assert.ok((await getDoc(doc(buddy.db, 'users', me.uid, 'library', key))).exists());
		await assert.rejects(getDocs(collection(buddy.db, 'users', me.uid, 'library')), {
			code: 'permission-denied'
		});
		// Mútuo com opt-out do compartilhamento: get pontual também negado.
		await seedProfile(me.uid, { shareLikesWithDuos: { booleanValue: false } });
		await assert.rejects(getDoc(doc(buddy.db, 'users', me.uid, 'library', key)), {
			code: 'permission-denied'
		});
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

void test('taste profile is readable by any signed-in user but writable only by owner', async () => {
	try {
		const me = await client();
		const other = await client();
		const taste = doc(me.db, 'users', me.uid, 'taste', 'movie');
		await setDoc(taste, { swipes: 10, genreScores: { 28: 3 } });
		assert.ok((await getDoc(doc(other.db, 'users', me.uid, 'taste', 'movie'))).exists());
		await assert.rejects(setDoc(doc(other.db, 'users', me.uid, 'taste', 'movie'), { swipes: 1 }), {
			code: 'permission-denied'
		});
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

void test('handles require a google account to claim but can be released by the owner', async () => {
	try {
		const me = await client();
		const handle = `user-${me.uid.slice(0, 8)}`;
		// Reserva exige conta Google — anônimo é negado.
		await assert.rejects(setDoc(doc(me.db, 'handles', handle), { uid: me.uid }), {
			code: 'permission-denied'
		});
		// Handle existente pode ser lido por qualquer autenticado…
		await seedDoc(`handles/${handle}`, { uid: { stringValue: me.uid } });
		assert.equal((await getDoc(doc(me.db, 'handles', handle))).data().uid, me.uid);
		// …e liberado apenas pelo dono.
		const other = await client();
		await assert.rejects(deleteDoc(doc(other.db, 'handles', handle)), {
			code: 'permission-denied'
		});
		await deleteDoc(doc(me.db, 'handles', handle));
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

void test('duo room creation requires deterministic id, sorted participants and mutual follow', async () => {
	try {
		const a = await client();
		const b = await client();
		const stranger = await client();
		const [menor, maior] = [a.uid, b.uid].sort();
		const roomId = `duo_${menor}_${maior}_movie`;
		const roomData = {
			code: '',
			createdBy: a.uid,
			status: 'open',
			mode: 'continuous',
			mediaType: 'movie',
			matchRule: 'two',
			recycleAfterDays: 30,
			filters: { genres: [] },
			kind: 'duo',
			participants: [menor, maior]
		};
		// Sem follow mútuo, ninguém cria a sala da dupla.
		await assert.rejects(setDoc(doc(a.db, 'rooms', roomId), roomData), {
			code: 'permission-denied'
		});
		// Follow só de um lado não basta.
		await seedDoc(`users/${a.uid}/following/${b.uid}`, {
			createdAt: { timestampValue: new Date(0).toISOString() }
		});
		await assert.rejects(setDoc(doc(a.db, 'rooms', roomId), roomData), {
			code: 'permission-denied'
		});
		// Mútuo → o participante cria.
		await seedDoc(`users/${b.uid}/following/${a.uid}`, {
			createdAt: { timestampValue: new Date(0).toISOString() }
		});
		await setDoc(doc(a.db, 'rooms', roomId), roomData);
		// Quem não é participante não cria outra sala duo para o par.
		const altRoomId = `duo_${menor}_${maior}_tv`;
		await assert.rejects(
			setDoc(doc(stranger.db, 'rooms', altRoomId), {
				...roomData,
				createdBy: stranger.uid,
				mediaType: 'tv'
			}),
			{ code: 'permission-denied' }
		);
		// Id fora do formato determinístico é negado.
		await assert.rejects(setDoc(doc(a.db, 'rooms', 'duo_wrong_id_movie'), roomData), {
			code: 'permission-denied'
		});
		// Membro do outro participante pode ser criado pelo parceiro (regra duo).
		await setDoc(doc(a.db, 'rooms', roomId, 'members', a.uid), { isActive: true });
		await setDoc(doc(a.db, 'rooms', roomId, 'members', b.uid), {
			nickname: 'Parceiro',
			isActive: true
		});
		// O histórico do outro participante só aceita escrita vinda de um participante da dupla.
		await setDoc(
			doc(a.db, 'users', b.uid, 'rooms', roomId),
			{ code: '', mediaType: 'movie', kind: 'duo' },
			{ merge: true }
		);
		await assert.rejects(
			setDoc(
				doc(stranger.db, 'users', b.uid, 'rooms', 'qualquer'),
				{ code: '', mediaType: 'movie' },
				{ merge: true }
			),
			{ code: 'permission-denied' }
		);
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

void test('match ratings and comments require watchedBy confirmation', async () => {
	try {
		const a = await client();
		const b = await client();
		const roomId = `room_${Math.random().toString(36).slice(2, 10)}`;
		// Sala comum semeada com os dois membros e um match assistido por A.
		await seedDoc(`rooms/${roomId}`, {
			code: str('ABC123'),
			createdBy: str(a.uid),
			status: str('open'),
			mode: str('continuous'),
			mediaType: str('movie'),
			matchRule: str('two'),
			recycleAfterDays: num(30),
			filters: { mapValue: { fields: { genres: arr() } } }
		});
		await seedDoc(`rooms/${roomId}/members/${a.uid}`, { isActive: { booleanValue: true } });
		await seedDoc(`rooms/${roomId}/members/${b.uid}`, { isActive: { booleanValue: true } });
		await seedDoc(`rooms/${roomId}/matches/100`, {
			movieId: num(100),
			title: str('Filme'),
			posterPath: str('/p.jpg'),
			voterIds: arr([str(a.uid), str(b.uid)]),
			matchedAt: ts,
			watched: { booleanValue: true },
			watchedBy: arr([str(a.uid)]),
			providers: arr()
		});

		// Quem confirmou (A) avalia e comenta; quem não confirmou (B) é negado.
		await setDoc(doc(a.db, 'rooms', roomId, 'matches', '100', 'ratings', a.uid), {
			rating: 4.5,
			ratedAt: new Date()
		});
		await assert.rejects(
			setDoc(doc(b.db, 'rooms', roomId, 'matches', '100', 'ratings', b.uid), {
				rating: 5,
				ratedAt: new Date()
			}),
			{ code: 'permission-denied' }
		);
		const { addDoc, collection } = await import('firebase/firestore');
		await addDoc(collection(a.db, 'rooms', roomId, 'matches', '100', 'comments'), {
			uid: a.uid,
			text: 'Adorei!',
			spoiler: false,
			createdAt: new Date()
		});
		await assert.rejects(
			addDoc(collection(b.db, 'rooms', roomId, 'matches', '100', 'comments'), {
				uid: b.uid,
				text: 'Não vi ainda',
				spoiler: false,
				createdAt: new Date()
			}),
			{ code: 'permission-denied' }
		);
		// Nota fora da faixa 0,5–5 é negada.
		await assert.rejects(
			setDoc(doc(a.db, 'rooms', roomId, 'matches', '100', 'ratings', a.uid), {
				rating: 6,
				ratedAt: new Date()
			}),
			{ code: 'permission-denied' }
		);
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

void test('watched entries require source and valid rating; imports need google', async () => {
	try {
		const me = await client();
		// Assistido sem source é negado; fonte inválida também.
		await assert.rejects(
			setDoc(doc(me.db, 'users', me.uid, 'watched', 'movie_1'), {
				title: 'X',
				visibility: 'private'
			}),
			{ code: 'permission-denied' }
		);
		await assert.rejects(
			setDoc(doc(me.db, 'users', me.uid, 'watched', 'movie_1'), {
				title: 'X',
				source: 'netflix',
				visibility: 'private'
			}),
			{ code: 'permission-denied' }
		);
		// Importado só nasce privado; com nota válida passa.
		await setDoc(doc(me.db, 'users', me.uid, 'watched', 'movie_1'), {
			tmdbId: 1,
			mediaType: 'movie',
			title: 'X',
			source: 'letterboxd',
			visibility: 'private',
			rating: 4.5,
			watchedAt: new Date()
		});
		await assert.rejects(
			setDoc(doc(me.db, 'users', me.uid, 'watched', 'movie_2'), {
				tmdbId: 2,
				mediaType: 'movie',
				title: 'Y',
				source: 'letterboxd',
				visibility: 'public',
				watchedAt: new Date()
			}),
			{ code: 'permission-denied' }
		);
		await assert.rejects(
			setDoc(doc(me.db, 'users', me.uid, 'watched', 'movie_3'), {
				tmdbId: 3,
				mediaType: 'movie',
				title: 'Z',
				source: 'app',
				visibility: 'mutuals',
				rating: 5.5,
				watchedAt: new Date()
			}),
			{ code: 'permission-denied' }
		);
		// imports/{id} exige conta Google — anônimo é negado.
		await assert.rejects(
			setDoc(doc(me.db, 'users', me.uid, 'imports', 'imp1'), {
				source: 'letterboxd',
				status: 'running'
			}),
			{ code: 'permission-denied' }
		);
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});

void test('crew: create requires mutual invites; accept/leave move only self', async () => {
	try {
		const creator = await client();
		const invitee = await client();
		const stranger = await client();
		const crewId = crypto.randomUUID().replaceAll('-', '');
		const roomId = `crew_${crewId}_movie`;

		// Sem follow mútuo, convidar é negado.
		await assert.rejects(
			setDoc(doc(creator.db, 'rooms', roomId), {
				createdBy: creator.uid,
				kind: 'crew',
				crewId,
				mediaType: 'movie',
				participants: [creator.uid],
				invited: [invitee.uid],
				status: 'open'
			}),
			{ code: 'permission-denied' }
		);

		// Com follow mútuo semeado, a criação passa.
		for (const [a, b] of [
			[creator.uid, invitee.uid],
			[invitee.uid, creator.uid]
		]) {
			await seedDoc(`users/${a}/following/${b}`, { createdAt: ts });
		}
		await setDoc(doc(creator.db, 'rooms', roomId), {
			createdBy: creator.uid,
			kind: 'crew',
			crewId,
			mediaType: 'movie',
			participants: [creator.uid],
			invited: [invitee.uid],
			status: 'open'
		});
		await setDoc(doc(creator.db, 'rooms', roomId, 'members', creator.uid), {
			isActive: true
		});

		// Estranho não cria membro nem entra em participants de um crew.
		await assert.rejects(
			setDoc(doc(stranger.db, 'rooms', roomId, 'members', stranger.uid), { isActive: true }),
			{ code: 'permission-denied' }
		);
		await assert.rejects(
			updateDoc(doc(stranger.db, 'rooms', roomId), {
				participants: arrayUnion(stranger.uid)
			}),
			{ code: 'permission-denied' }
		);

		// O convidado aceita: sai de invited, entra em participants e cria membro.
		await updateDoc(doc(invitee.db, 'rooms', roomId), {
			invited: arrayRemove(invitee.uid),
			participants: arrayUnion(invitee.uid),
			lastActivityAt: serverTimestamp()
		});
		await setDoc(doc(invitee.db, 'rooms', roomId, 'members', invitee.uid), { isActive: true });

		// Membro não pode mover outro uid em participants/invited.
		await assert.rejects(
			updateDoc(doc(invitee.db, 'rooms', roomId), {
				participants: arrayUnion(stranger.uid)
			}),
			{ code: 'permission-denied' }
		);
		// Nem o criador edita participants diretamente (só via convites).
		await assert.rejects(
			updateDoc(doc(creator.db, 'rooms', roomId), {
				participants: arrayUnion(stranger.uid)
			}),
			{ code: 'permission-denied' }
		);
		// Criador renomeia o grupo normalmente.
		await updateDoc(doc(creator.db, 'rooms', roomId), { name: 'Família' });

		// Membro sai do grupo (self-only).
		await updateDoc(doc(invitee.db, 'rooms', roomId), {
			participants: arrayRemove(invitee.uid)
		});
		assert.deepEqual((await getDoc(doc(creator.db, 'rooms', roomId))).data().participants, [
			creator.uid
		]);
	} finally {
		await Promise.all(apps.splice(0).map((app) => deleteApp(app)));
	}
});
