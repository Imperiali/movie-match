<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { auth } from '#lib/firebase/app';
	import { getProfileByHandle } from '#lib/firebase/profile';
	import TasteCard from '#lib/components/TasteCard.svelte';
	import LibraryGrid from '#lib/components/LibraryGrid.svelte';
	import type { UserProfile } from '#lib/types';

	const handle = page.params.handle ?? '';

	let profile = $state<UserProfile | null>(null);
	let uid = $state('');
	let loading = $state(true);
	let notFound = $state(false);

	onMount(async () => {
		const found = await getProfileByHandle(handle);
		if (!found) {
			notFound = true;
		} else {
			profile = found.profile;
			uid = found.uid;
		}
		loading = false;
	});

	const isMe = $derived(!!uid && uid === auth.currentUser?.uid);
	const canSeeLibrary = $derived(profile?.settings.libraryVisibility === 'public');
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

		<div class="stats">
			<span><strong>{profile.stats.likes}</strong> curtidas</span>
			<span><strong>{profile.stats.superLikes}</strong> super-likes</span>
			<span><strong>{profile.stats.matches}</strong> matches</span>
			<span><strong>{profile.stats.watched}</strong> assistidos</span>
		</div>

		{#if uid}
			<TasteCard {uid} showBreakdown={false} />
			{#if canSeeLibrary}
				<h2 class="section">Biblioteca pública</h2>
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
	.handle {
		color: #e50914;
		margin: 0.15rem 0 0;
		font-size: 0.9rem;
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
	}
	a {
		color: #e50914;
	}
</style>
