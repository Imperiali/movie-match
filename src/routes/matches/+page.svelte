<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import {
		collection,
		getDocs,
		orderBy,
		query,
		updateDoc,
		doc,
		where,
		arrayUnion
	} from 'firebase/firestore';
	import { auth, db } from '#lib/firebase/app';
	import { getProfiles } from '#lib/firebase/profile';
	import { confirmWatched } from '#lib/firebase/watched';
	import { posterUrl } from '#lib/tmdb/client';
	import TitleModal from '#lib/components/TitleModal.svelte';
	import type { MediaType, RoomMatch, UserProfile } from '#lib/types';

	interface RoomGroup {
		roomId: string;
		label: string;
		mediaType: MediaType;
		matches: (RoomMatch & { id: string })[];
	}

	let groups = $state<RoomGroup[]>([]);
	let loading = $state(true);
	let detail = $state<{
		mediaType: MediaType;
		movieId: number;
		title: string;
		posterPath: string;
	} | null>(null);

	onMount(async () => {
		const uid = auth.currentUser?.uid;
		if (!uid) {
			loading = false;
			return;
		}
		const myRooms = await getDocs(collection(db, 'users', uid, 'rooms'));
		const active = myRooms.docs.filter((d) => !d.data().archived);
		const result: RoomGroup[] = [];
		await Promise.all(
			active.map(async (roomDoc) => {
				const roomId = roomDoc.id;
				const [roomSnap, matchesSnap] = await Promise.all([
					getDocs(collection(db, 'rooms', roomId, 'members')),
					getDocs(
						query(
							collection(db, 'rooms', roomId, 'matches'),
							where('watched', '==', false),
							orderBy('matchedAt', 'desc')
						)
					)
				]);
				const matches = matchesSnap.docs
					.map((d) => ({ id: d.id, ...(d.data() as RoomMatch) }))
					.filter((m) => !(m.dismissedBy ?? []).includes(uid));
				if (!matches.length) return;
				const data = roomDoc.data() as { code?: string; mediaType?: string };
				const memberUids = roomSnap.docs.map((m) => m.id);
				const profiles = await getProfiles(memberUids);
				const label = duoLabel(roomId, uid, profiles) ?? data.code ?? roomId;
				result.push({
					roomId,
					label,
					mediaType: data.mediaType === 'tv' ? 'tv' : 'movie',
					matches
				});
			})
		);
		groups = result.sort((a, b) => b.matches.length - a.matches.length);
		loading = false;
	});

	function duoLabel(
		roomId: string,
		myUid: string,
		profiles: Map<string, UserProfile>
	): string | null {
		const parts = roomId.split('_');
		if (parts[0] !== 'duo') return null;
		const other = parts[1] === myUid ? parts[2] : parts[1];
		const name = profiles.get(other)?.displayName || profiles.get(other)?.handle;
		return name ? `Dupla com ${name}` : 'Sala da dupla';
	}

	/** "Vamos ver esse": marca o match como escolhido (queuedAt). */
	async function pick(group: RoomGroup, matchId: string) {
		await updateDoc(doc(db, 'rooms', group.roomId, 'matches', matchId), {
			queuedAt: new Date()
		});
	}

	/** "Assistido": confirmação individual — sai da lista de pendentes. */
	async function watched(group: RoomGroup, matchId: string) {
		await confirmWatched(group.roomId, Number(matchId));
		groups = groups
			.map((g) =>
				g.roomId === group.roomId ? { ...g, matches: g.matches.filter((m) => m.id !== matchId) } : g
			)
			.filter((g) => g.matches.length);
	}

	/** Some da lista global só para mim — o match continua na sala. */
	async function dismiss(group: RoomGroup, matchId: string) {
		const uid = auth.currentUser?.uid;
		if (!uid) return;
		await updateDoc(doc(db, 'rooms', group.roomId, 'matches', matchId), {
			dismissedBy: arrayUnion(uid)
		});
		groups = groups
			.map((g) =>
				g.roomId === group.roomId ? { ...g, matches: g.matches.filter((m) => m.id !== matchId) } : g
			)
			.filter((g) => g.matches.length);
	}
</script>

<svelte:head>
	<title>Matches — Movie Match</title>
</svelte:head>

<main>
	<h1>Matches pendentes</h1>
	{#if loading}
		<p class="muted">Carregando…</p>
	{:else if !groups.length}
		<p class="muted">Nenhum match esperando. Curta títulos nas suas salas e duplas!</p>
		<a href={resolve('/')}>Voltar para o início</a>
	{:else}
		{#each groups as group (group.roomId)}
			<section>
				<h2>
					<a href={resolve('/room/[roomId]', { roomId: group.roomId })}>{group.label}</a>
					<span class="count">{group.matches.length}</span>
				</h2>
				<div class="row">
					{#each group.matches as match (match.id)}
						<article>
							<button
								class="poster"
								onclick={() =>
									(detail = {
										mediaType: group.mediaType,
										movieId: match.movieId,
										title: match.title,
										posterPath: match.posterPath
									})}
							>
								{#if match.posterPath}
									<img src={posterUrl(match.posterPath, 'w185')} alt={match.title} />
								{:else}
									<span class="no-poster">{match.title}</span>
								{/if}
							</button>
							<p class="title">{match.title}</p>
							<div class="actions">
								<button onclick={() => void pick(group, match.id)}>Vamos ver esse</button>
								<button class="watched-btn" onclick={() => void watched(group, match.id)}>
									Assistido
								</button>
								<button class="dismiss" onclick={() => void dismiss(group, match.id)}>✕</button>
							</div>
						</article>
					{/each}
				</div>
			</section>
		{/each}
	{/if}

	{#if detail}
		<TitleModal
			mediaType={detail.mediaType}
			movieId={detail.movieId}
			title={detail.title}
			posterPath={detail.posterPath}
			onclose={() => (detail = null)}
		/>
	{/if}
</main>

<style>
	main {
		max-width: 34rem;
		margin: 0 auto;
		padding: 1rem;
		font-family: system-ui, sans-serif;
		color: #eee;
	}
	h1 {
		font-size: 1.3rem;
	}
	h2 {
		font-size: 1rem;
		margin: 1.5rem 0 0.75rem;
	}
	h2 a {
		color: #eee;
		text-decoration: none;
	}
	.count {
		font-size: 0.75rem;
		background: #e50914;
		border-radius: 1rem;
		padding: 0.1rem 0.5rem;
		vertical-align: middle;
	}
	.row {
		display: flex;
		gap: 0.75rem;
		overflow-x: auto;
		padding-bottom: 0.5rem;
	}
	article {
		flex: 0 0 7.5rem;
	}
	.poster {
		display: block;
		width: 7.5rem;
		aspect-ratio: 2 / 3;
		border: none;
		border-radius: 0.5rem;
		overflow: hidden;
		background: #1c1c1c;
		cursor: pointer;
		padding: 0;
	}
	.poster img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.no-poster {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 100%;
		font-size: 0.7rem;
		color: #888;
		padding: 0.5rem;
	}
	.title {
		font-size: 0.7rem;
		color: #bbb;
		margin: 0.4rem 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.actions {
		display: flex;
		gap: 0.3rem;
	}
	.actions button {
		flex: 1;
		font-size: 0.65rem;
		padding: 0.3rem 0.4rem;
		border: 1px solid #444;
		border-radius: 0.4rem;
		background: #222;
		color: #eee;
		cursor: pointer;
	}
	.actions .dismiss {
		flex: 0 0 auto;
		color: #888;
	}
	.actions .watched-btn {
		border-color: #4ade80;
		color: #4ade80;
	}
	a {
		color: #e50914;
	}
	.muted {
		color: #777;
	}
</style>
