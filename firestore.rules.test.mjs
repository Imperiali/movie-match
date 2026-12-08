import assert from 'node:assert/strict';
import test from 'node:test';
import { initializeApp, deleteApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInAnonymously } from 'firebase/auth';
import {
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
