<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { logout, user } from '#lib/firebase/auth';
	import { ensureProfile } from '#lib/firebase/profile';
	import { backfillIfNeeded } from '#lib/firebase/backfill';
	import '../app.css';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	$effect(() => {
		const u = $user;
		if (!u) return;
		// Cria o perfil e migra swipes antigos em segundo plano, uma vez por uid.
		void ensureProfile(u)
			.then(() => backfillIfNeeded(u.uid))
			.catch((e) => console.warn('Perfil/backfill:', e));
	});

	const pathname = $derived(page.url.pathname);

	async function handleLogout() {
		await logout();
		void goto(resolve('/'));
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<nav>
	<a class="brand" href={resolve('/')}>Movie Match</a>
	<div class="links">
		<a href={resolve('/')} class:active={pathname === '/'}>Início</a>
		<a href={resolve('/matches')} class:active={pathname === '/matches'}>Matches</a>
		<a href={resolve('/me')} class:active={pathname === '/me'}>Perfil</a>
		{#if $user && !$user.isAnonymous}
			<button class="logout" onclick={() => void handleLogout()}>Sair</button>
		{/if}
	</div>
</nav>

{@render children()}

<style>
	nav {
		display: flex;
		align-items: center;
		justify-content: space-between;
		max-width: 28rem;
		margin: 0 auto;
		padding: 0.9rem 1rem 0;
		font-family: system-ui, sans-serif;
	}
	.brand {
		font-weight: 800;
		font-size: 1.05rem;
		color: #e50914;
		text-decoration: none;
		letter-spacing: 0.02em;
	}
	.links {
		display: flex;
		gap: 1rem;
	}
	.links a {
		color: #999;
		text-decoration: none;
		font-size: 0.9rem;
	}
	.links a.active,
	.links a:hover {
		color: #eee;
	}
	.logout {
		border: none;
		background: none;
		padding: 0;
		color: #999;
		font-size: 0.9rem;
		font-family: inherit;
		cursor: pointer;
	}
	.logout:hover {
		color: #eee;
	}
</style>
