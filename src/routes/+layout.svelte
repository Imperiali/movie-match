<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { logout, user } from '#lib/firebase/auth';
	import { ensureProfile } from '#lib/firebase/profile';
	import { backfillIfNeeded } from '#lib/firebase/backfill';
	import Toast from '#lib/components/ui/Toast.svelte';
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

	const tabs = [
		{ href: '/', label: 'Início', icon: '⌂', match: (p: string) => p === '/' },
		{ href: '/matches', label: 'Matches', icon: '♥', match: (p: string) => p === '/matches' },
		{
			href: '/me',
			label: 'Perfil',
			icon: '☺',
			match: (p: string) => p === '/me' || p.startsWith('/u/')
		}
	] as const;

	async function handleLogout() {
		await logout();
		void goto(resolve('/'));
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<nav class="top">
	<a class="brand" href={resolve('/')}>Movie Match</a>
	<div class="links">
		{#each tabs as tab (tab.href)}
			<a href={resolve(tab.href)} class:active={tab.match(pathname)}>{tab.label}</a>
		{/each}
		{#if $user && !$user.isAnonymous}
			<button class="logout" onclick={() => void handleLogout()}>Sair</button>
		{/if}
	</div>
</nav>

<div class="page">
	{@render children()}
</div>

<Toast />

<nav class="bottom" aria-label="Navegação principal">
	{#each tabs as tab (tab.href)}
		<a href={resolve(tab.href)} class:active={tab.match(pathname)}>
			<span class="tab-icon" aria-hidden="true">{tab.icon}</span>
			{tab.label}
		</a>
	{/each}
</nav>

<style>
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		max-width: var(--content-max);
		margin: 0 auto;
		padding: calc(0.9rem + var(--safe-top)) 1rem 0;
	}
	.brand {
		font-weight: 800;
		font-size: var(--text-lg);
		color: var(--accent);
		text-decoration: none;
		letter-spacing: 0.02em;
	}
	.links {
		display: flex;
		align-items: center;
		gap: var(--space-4);
	}
	.links a {
		color: var(--text-muted);
		text-decoration: none;
		font-size: var(--text-sm);
	}
	.links a.active,
	.links a:hover {
		color: var(--text);
	}
	.logout {
		border: none;
		background: none;
		padding: 0;
		color: var(--text-muted);
		font-size: var(--text-sm);
		cursor: pointer;
	}
	.logout:hover {
		color: var(--text);
	}

	.page {
		padding-bottom: calc(var(--nav-height) + var(--safe-bottom));
	}

	.bottom {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: var(--z-nav);
		display: flex;
		height: calc(var(--nav-height) + var(--safe-bottom));
		padding-bottom: var(--safe-bottom);
		background: color-mix(in srgb, var(--surface) 92%, transparent);
		backdrop-filter: blur(12px);
		border-top: 1px solid var(--border);
	}
	.bottom a {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 2px;
		color: var(--text-muted);
		text-decoration: none;
		font-size: var(--text-xs);
		min-height: 44px;
	}
	.bottom a.active {
		color: var(--accent);
	}
	.tab-icon {
		font-size: 1.25rem;
		line-height: 1;
	}

	@media (min-width: 48rem) {
		.bottom {
			display: none;
		}
		.page {
			padding-bottom: 0;
		}
	}
	@media (max-width: 48rem) {
		.links a {
			display: none;
		}
	}
</style>
