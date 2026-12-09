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
	import Skeleton from '#lib/components/ui/Skeleton.svelte';
	import { toast } from '#lib/toast';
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
		toast('Marcado para assistir', 'success');
	}

	/** "Assistido": confirmação individual — sai da lista de pendentes. */
	async function watched(group: RoomGroup, matchId: string) {
		await confirmWatched(group.roomId, Number(matchId));
		toast('Assistido', 'success');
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
		<div class="sk-group" aria-label="Carregando">
			<Skeleton width="10rem" height="1rem" />
			<div class="row">
				{#each [0, 1, 2, 3] as i (i)}
					<Skeleton width="7.5rem" height="11.25rem" radius="var(--radius-md)" />
				{/each}
			</div>
		</div>
	{:else if !groups.length}
		<div class="empty-state">
			<span aria-hidden="true">🍿</span>
			<p>Nenhum match esperando</p>
			<p class="muted">Curta títulos nas suas salas e duplas — os matches aparecem aqui.</p>
			<a href={resolve('/')}>Voltar para o início</a>
		</div>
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
								aria-label="Detalhes de {match.title}"
								onclick={() =>
									(detail = {
										mediaType: group.mediaType,
										movieId: match.movieId,
										title: match.title,
										posterPath: match.posterPath
									})}
							>
								{#if match.posterPath}
									<img loading="lazy" decoding="async" src={posterUrl(match.posterPath, 'w185')} alt={match.title} />
								{:else}
									<span class="no-poster">{match.title}</span>
								{/if}
							</button>
							<p class="title" title={match.title}>{match.title}</p>
							<div class="actions">
								<button
									class="pick"
									title="Vamos ver esse"
									aria-label="Vamos ver esse"
									onclick={() => void pick(group, match.id)}
								>
									▶
								</button>
								<button
									class="watched-btn"
									title="Marcar como assistido"
									aria-label="Marcar como assistido"
									onclick={() => void watched(group, match.id)}
								>
									✓
								</button>
								<button
									class="dismiss"
									title="Ocultar desta lista"
									aria-label="Ocultar desta lista"
									onclick={() => void dismiss(group, match.id)}
								>
									✕
								</button>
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
		padding: var(--space-4);
		color: var(--text);
	}
	h1 {
		font-size: var(--text-xl);
	}
	h2 {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-base);
		margin: var(--space-5) 0 var(--space-3);
	}
	h2 a {
		color: var(--text);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	h2 a:hover {
		color: var(--accent);
	}
	.count {
		font-size: var(--text-xs);
		font-weight: 700;
		background: var(--accent);
		color: #fff;
		border-radius: var(--radius-full);
		padding: 0.1rem 0.5rem;
	}
	.row {
		display: flex;
		gap: var(--space-3);
		overflow-x: auto;
		padding-bottom: var(--space-2);
		scroll-snap-type: x proximity;
	}
	article {
		flex: none;
		width: 7.5rem;
		scroll-snap-align: start;
	}
	.poster {
		display: block;
		width: 7.5rem;
		aspect-ratio: 2 / 3;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		overflow: hidden;
		background: var(--surface-2);
		cursor: pointer;
		padding: 0;
		transition: transform 0.15s;
	}
	.poster:active {
		transform: scale(0.97);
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
		font-size: var(--text-xs);
		color: var(--text-faint);
		padding: var(--space-2);
	}
	.title {
		font-size: var(--text-xs);
		color: var(--text-muted);
		margin: var(--space-2) 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.actions {
		display: flex;
		justify-content: space-between;
		gap: var(--space-1);
	}
	.actions button {
		width: 34px;
		height: 34px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 0.85rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-full);
		background: var(--surface-2);
		color: var(--text-muted);
		cursor: pointer;
		transition:
			border-color 0.15s,
			color 0.15s,
			transform 0.1s;
	}
	.actions button:active {
		transform: scale(0.92);
	}
	.actions .pick {
		border-color: color-mix(in srgb, var(--accent) 45%, var(--border-strong));
		color: var(--accent);
	}
	.actions .pick:hover {
		border-color: var(--accent);
		background: var(--accent-soft);
	}
	.actions .watched-btn:hover {
		border-color: var(--success);
		color: var(--success);
	}
	.actions .dismiss:hover {
		border-color: var(--danger);
		color: var(--danger);
	}
	a {
		color: var(--accent);
	}
	.muted {
		color: var(--text-faint);
	}
	.sk-group {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}
	.empty-state {
		text-align: center;
		padding: var(--space-6) var(--space-4);
		border: 1px dashed var(--border);
		border-radius: var(--radius-lg);
	}
	.empty-state span {
		font-size: 2.5rem;
	}
	.empty-state p {
		margin: var(--space-3) 0 var(--space-1);
	}
	.empty-state .muted {
		font-size: var(--text-sm);
		margin-bottom: var(--space-4);
	}
</style>
