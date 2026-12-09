<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import { auth } from '#lib/firebase/app';
	import { user, signInWithGoogle } from '#lib/firebase/auth';
	import { getProfileByHandle } from '#lib/firebase/profile';
	import { block, follow, isFollowing, isMutual, unfollow } from '#lib/firebase/follows';
	import { ensureDuoRoom, onFollow, onUnfollow } from '#lib/firebase/duos';
	import { leaveCrewsWith } from '#lib/firebase/crews';
	import { compatibility, getTaste } from '#lib/duo-suggest';
	import { MIN_SWIPES_FOR_TASTE } from '#lib/taste';
	import TasteCard from '#lib/components/TasteCard.svelte';
	import LibraryGrid from '#lib/components/LibraryGrid.svelte';
	import type { Compatibility } from '#lib/duo-suggest';
	import type { UserProfile } from '#lib/types';

	const handle = page.params.handle ?? '';

	let profile = $state<UserProfile | null>(null);
	let uid = $state('');
	let loading = $state(true);
	let notFound = $state(false);
	let following = $state(false);
	let mutual = $state(false);
	let compat = $state<Compatibility | null>(null);
	let busy = $state(false);
	let feedback = $state('');

	onMount(async () => {
		const found = await getProfileByHandle(handle);
		if (!found) {
			notFound = true;
		} else {
			profile = found.profile;
			uid = found.uid;
			await refreshRelation();
		}
		loading = false;
	});

	async function refreshRelation() {
		const me = auth.currentUser;
		if (!me || !uid || me.uid === uid) return;
		[following, mutual] = await Promise.all([isFollowing(uid), isMutual(uid)]);
		if (mutual) {
			const [tA, tB] = await Promise.all([getTaste(me.uid, 'movie'), getTaste(uid, 'movie')]);
			if ((tA?.swipes ?? 0) >= MIN_SWIPES_FOR_TASTE && (tB?.swipes ?? 0) >= MIN_SWIPES_FOR_TASTE) {
				compat = compatibility(tA, tB, 0);
			}
		}
	}

	async function toggleFollow() {
		if (!uid || busy) return;
		busy = true;
		feedback = '';
		try {
			if (following) {
				await unfollow(uid);
				await onUnfollow(uid);
				following = false;
				mutual = false;
			} else {
				await follow(uid);
				const result = await onFollow(uid);
				following = true;
				mutual = result.mutual;
				feedback = result.mutual
					? `Agora vocês são uma dupla! ${result.seeded ? `${result.seeded} matches já esperando na sala.` : ''}`
					: 'Seguindo — quando a pessoa te seguir de volta a sala da dupla nasce.';
			}
		} catch {
			feedback = 'Não foi possível atualizar a conexão.';
		} finally {
			busy = false;
		}
	}

	async function openDuo(mediaType: 'movie' | 'tv') {
		if (!uid) return;
		const roomId = await ensureDuoRoom(uid, mediaType);
		void goto(resolve('/room/[roomId]', { roomId }));
	}

	async function handleBlock() {
		if (!uid || busy || !confirm(`Bloquear @${handle}? Follows nos dois sentidos serão removidos.`))
			return;
		busy = true;
		await block(uid);
		await onUnfollow(uid);
		void leaveCrewsWith(uid).catch(() => {}); // quem bloqueia sai dos grupos em comum
		following = false;
		mutual = false;
		busy = false;
	}

	const isMe = $derived(!!uid && uid === auth.currentUser?.uid);
	const isAnonymous = $derived($user?.isAnonymous ?? true);
	const canSeeLibrary = $derived(
		profile?.settings.libraryVisibility === 'public' ||
			(profile?.settings.libraryVisibility === 'mutuals' && mutual)
	);
</script>

<svelte:head>
	<title>@{handle} — Movie Match</title>
</svelte:head>

<main>
	{#if loading}
		<p class="muted">Carregando…</p>
	{:else if notFound || !profile}
		<h1>Perfil não encontrado</h1>
		<p class="muted">@{handle} não existe ou ainda não reservou um @.</p>
		<a href={resolve('/')}>Voltar para o início</a>
	{:else}
		<header class="card">
			{#if profile.photoURL}
				<img class="avatar" src={profile.photoURL} alt="" />
			{:else}
				<span class="avatar placeholder">
					{(profile.displayName || '?').charAt(0).toUpperCase()}
				</span>
			{/if}
			<div>
				<h1>{profile.displayName || 'Sem nome'}</h1>
				<p class="handle">@{profile.handle}</p>
			</div>
		</header>

		{#if !isMe}
			{#if isAnonymous}
				<div class="cta">
					<p>Entre com Google para seguir pessoas e formar duplas.</p>
					<button onclick={() => void signInWithGoogle()}>Entrar com Google</button>
				</div>
			{:else}
				<div class="actions">
					<button
						class="primary"
						class:following
						onclick={() => void toggleFollow()}
						disabled={busy}
					>
						{following ? (mutual ? 'Dupla ✓' : 'Seguindo') : 'Seguir'}
					</button>
					<button class="ghost danger" onclick={() => void handleBlock()} disabled={busy}>
						Bloquear
					</button>
				</div>
			{/if}
		{/if}

		{#if feedback}
			<p class="feedback">{feedback}</p>
		{/if}

		{#if mutual}
			<div class="duo">
				<h2>Sala da dupla</h2>
				<p class="muted">Privada, contínua, semeadas pelas curtidas dos dois.</p>
				<div class="actions">
					<button class="primary" onclick={() => void openDuo('movie')}>🎬 Filmes</button>
					<button class="primary" onclick={() => void openDuo('tv')}>📺 Séries</button>
				</div>
			</div>
			{#if compat}
				<div class="compat">
					<h2>Compatibilidade: {compat.score}%</h2>
					{#if compat.commonGenres.length}
						<p class="muted">Em comum: {compat.commonGenres.join(', ')}</p>
					{/if}
					{#if compat.divergentGenres.length}
						<p class="muted">Divergem em: {compat.divergentGenres.join(', ')}</p>
					{/if}
				</div>
			{/if}
		{/if}

		<div class="stats">
			<span><strong>{profile.stats.likes}</strong> curtidas</span>
			<span><strong>{profile.stats.superLikes}</strong> super-likes</span>
			<span><strong>{profile.stats.matches}</strong> matches</span>
			<span><strong>{profile.stats.watched}</strong> assistidos</span>
		</div>

		{#if uid}
			<TasteCard {uid} showBreakdown={false} />
			{#if canSeeLibrary}
				<h2 class="section">Biblioteca</h2>
				<LibraryGrid {uid} />
			{/if}
		{/if}

		{#if isMe}
			<a class="edit" href={resolve('/me')}>Editar meu perfil</a>
		{/if}
	{/if}
</main>

<style>
	main {
		max-width: 28rem;
		margin: 0 auto;
		padding: 1rem;
		font-family: system-ui, sans-serif;
		color: #eee;
		display: flex;
		flex-direction: column;
		gap: 1.25rem;
	}
	.card {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.avatar {
		width: 4rem;
		height: 4rem;
		border-radius: 50%;
		object-fit: cover;
	}
	.avatar.placeholder {
		display: flex;
		align-items: center;
		justify-content: center;
		background: #333;
		font-size: 1.6rem;
		font-weight: 700;
	}
	h1 {
		font-size: 1.4rem;
		margin: 0;
	}
	h2 {
		font-size: 1rem;
		margin: 0 0 0.4rem;
	}
	.handle {
		color: #e50914;
		margin: 0.15rem 0 0;
		font-size: 0.9rem;
	}
	.actions {
		display: flex;
		gap: 0.75rem;
	}
	.primary {
		flex: 1;
		padding: 0.65rem 1rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
	}
	.primary.following {
		background: #2a2a2a;
		border: 1px solid #444;
	}
	.primary:disabled {
		opacity: 0.5;
	}
	.ghost.danger {
		padding: 0.65rem 1rem;
		border: 1px solid #e50914;
		border-radius: 0.5rem;
		background: transparent;
		color: #e50914;
		cursor: pointer;
	}
	.cta {
		background: linear-gradient(135deg, rgba(229, 9, 20, 0.12), transparent 60%);
		border: 1px solid #3a2023;
		border-radius: 0.75rem;
		padding: 1rem;
	}
	.cta p {
		color: #aaa;
		font-size: 0.85rem;
		margin: 0 0 0.75rem;
	}
	.cta button {
		width: 100%;
		padding: 0.7rem;
		border: none;
		border-radius: 0.5rem;
		background: #fff;
		color: #333;
		font-weight: 600;
		cursor: pointer;
	}
	.duo,
	.compat {
		border: 1px solid #333;
		border-radius: 0.75rem;
		padding: 1rem;
	}
	.duo .actions {
		margin-top: 0.75rem;
	}
	.stats {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
		color: #999;
		font-size: 0.8rem;
	}
	.stats strong {
		color: #eee;
	}
	.section {
		font-size: 1rem;
		margin: 0;
	}
	.edit {
		color: #e50914;
		text-align: center;
	}
	.muted {
		color: #777;
		font-size: 0.85rem;
		margin: 0;
	}
	.feedback {
		color: #4ade80;
		font-size: 0.85rem;
		margin: 0;
	}
	a {
		color: #e50914;
	}
</style>
