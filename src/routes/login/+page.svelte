<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		resetPassword,
		signInWithEmail,
		signInWithGoogle,
		signUpWithEmail,
		user
	} from '#lib/firebase/auth';
	import Button from '#lib/components/ui/Button.svelte';
	import Input from '#lib/components/ui/Input.svelte';

	let mode = $state<'signin' | 'signup'>('signin');
	let email = $state('');
	let password = $state('');
	let busy = $state(false);
	let error = $state('');
	let notice = $state('');

	// ?next=/rota para voltar ao destino original após o login.
	const next = $derived.by(() => {
		const n = page.url.searchParams.get('next') ?? '';
		return n.startsWith('/') ? n : '/';
	});

	// Já autenticado (não anônimo) — segue adiante.
	$effect(() => {
		if ($user && !$user.isAnonymous) void goto(next as '/');
	});

	function redirect() {
		void goto(next as '/');
	}

	async function handleSubmit() {
		if (!email.trim() || !password) {
			error = 'Informe e-mail e senha';
			return;
		}
		busy = true;
		error = '';
		notice = '';
		try {
			if (mode === 'signin') await signInWithEmail(email.trim(), password);
			else await signUpWithEmail(email.trim(), password);
			redirect();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro de autenticação';
		} finally {
			busy = false;
		}
	}

	async function handleGoogle() {
		busy = true;
		error = '';
		notice = '';
		try {
			await signInWithGoogle();
			redirect();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao entrar com Google';
		} finally {
			busy = false;
		}
	}

	async function handleReset() {
		if (!email.trim()) {
			error = 'Informe seu e-mail para recuperar a senha';
			return;
		}
		busy = true;
		error = '';
		notice = '';
		try {
			await resetPassword(email.trim());
			notice = 'E-mail de recuperação enviado — confira sua caixa de entrada.';
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao enviar recuperação';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Entrar — Movie Match</title>
</svelte:head>

<main>
	<div class="hero">
		<span class="logo">🎬</span>
		<h1>Movie Match</h1>
		<p class="tagline">Sua conta guarda salas, matches e gosto cinematográfico.</p>
	</div>

	<div class="card">
		<div class="segmented" role="tablist">
			<button
				role="tab"
				aria-selected={mode === 'signin'}
				class:active={mode === 'signin'}
				onclick={() => {
					mode = 'signin';
					error = '';
				}}
			>
				Entrar
			</button>
			<button
				role="tab"
				aria-selected={mode === 'signup'}
				class:active={mode === 'signup'}
				onclick={() => {
					mode = 'signup';
					error = '';
				}}
			>
				Criar conta
			</button>
		</div>

		<form
			onsubmit={(e) => {
				e.preventDefault();
				void handleSubmit();
			}}
		>
			<Input
				label="E-mail"
				type="email"
				bind:value={email}
				placeholder="voce@exemplo.com"
				autocomplete="email"
				required
			/>
			<Input
				label="Senha"
				type="password"
				bind:value={password}
				placeholder={mode === 'signup' ? 'Mínimo 6 caracteres' : 'Sua senha'}
				autocomplete={mode === 'signin' ? 'current-password' : 'new-password'}
				required
			/>

			{#if error}
				<p class="error" role="alert">{error}</p>
			{/if}
			{#if notice}
				<p class="notice" role="status">{notice}</p>
			{/if}

			<Button full type="submit" disabled={busy}>
				{mode === 'signin' ? 'Entrar' : 'Criar conta'}
			</Button>
		</form>

		{#if mode === 'signin'}
			<button class="forgot" onclick={() => void handleReset()} disabled={busy}>
				Esqueci a senha
			</button>
		{/if}

		<div class="divider"><span>ou</span></div>

		<Button full variant="ghost" onclick={handleGoogle} disabled={busy}>
			<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
				<path
					fill="#4285F4"
					d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.1h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.2-2 3.7-5 3.7-8.6z"
				/>
				<path
					fill="#34A853"
					d="M12 24c3.2 0 6-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-6-2.2-7-5.1l-3.9 3C3.2 21.3 7.3 24 12 24z"
				/>
				<path
					fill="#FBBC05"
					d="M5 14.3c-.2-.7-.4-1.5-.4-2.3s.2-1.6.4-2.3l-3.9-3C.4 8.1 0 10 0 12s.4 3.9 1.1 5.3l3.9-3z"
				/>
				<path
					fill="#EA4335"
					d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17 1.1 15.2 0 12 0 7.3 0 3.2 2.7 1.1 6.7l3.9 3c1-2.9 3.8-5 7-5z"
				/>
			</svg>
			Continuar com Google
		</Button>
	</div>

	<a class="back" href={resolve('/')}>Continuar sem conta →</a>
</main>

<style>
	main {
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-6) var(--space-4);
		min-height: 80dvh;
		display: flex;
		flex-direction: column;
		justify-content: center;
	}
	.hero {
		text-align: center;
		margin-bottom: var(--space-6);
	}
	.logo {
		font-size: 2.5rem;
	}
	h1 {
		font-size: var(--text-2xl);
		font-weight: 800;
		color: var(--accent);
		margin: var(--space-2) 0;
		letter-spacing: 0.02em;
	}
	.tagline {
		color: var(--text-muted);
		font-size: var(--text-sm);
		margin: 0;
	}
	.card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: var(--space-5) var(--space-4);
	}
	.segmented {
		display: flex;
		gap: var(--space-1);
		background: var(--surface-2);
		border-radius: var(--radius-md);
		padding: var(--space-1);
		margin-bottom: var(--space-5);
	}
	.segmented button {
		flex: 1;
		padding: var(--space-2);
		border: none;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-muted);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		min-height: 40px;
	}
	.segmented button.active {
		background: var(--surface-3);
		color: var(--text);
	}
	form :global(.field:last-of-type) {
		margin-bottom: var(--space-4);
	}
	.error {
		color: var(--danger);
		font-size: var(--text-sm);
		margin: 0 0 var(--space-3);
	}
	.notice {
		color: var(--success);
		font-size: var(--text-sm);
		margin: 0 0 var(--space-3);
	}
	.forgot {
		display: block;
		margin: var(--space-3) auto 0;
		border: none;
		background: none;
		color: var(--text-muted);
		font-size: var(--text-sm);
		cursor: pointer;
		padding: var(--space-2);
	}
	.forgot:hover {
		color: var(--text);
	}
	.divider {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		color: var(--text-faint);
		font-size: var(--text-xs);
		margin: var(--space-5) 0;
	}
	.divider::before,
	.divider::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--border);
	}
	.back {
		display: block;
		text-align: center;
		margin-top: var(--space-5);
		color: var(--text-muted);
		font-size: var(--text-sm);
		text-decoration: none;
		padding: var(--space-2);
	}
	.back:hover {
		color: var(--text);
	}
</style>
