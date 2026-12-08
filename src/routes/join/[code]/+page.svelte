<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { joinRoomByCode } from '#lib/firebase/rooms';

	const code = (page.params.code ?? '').toUpperCase();

	let nickname = $state('');
	let busy = $state(false);
	let error = $state('');

	async function handleJoin() {
		if (!nickname.trim()) {
			error = 'Informe um apelido';
			return;
		}
		busy = true;
		error = '';
		try {
			const { roomId } = await joinRoomByCode(code, nickname.trim());
			void goto(resolve('/room/[roomId]', { roomId }));
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao entrar na sala';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Entrar na sala {code} — Movie Match</title>
</svelte:head>

<main>
	<h1>Movie Match</h1>
	<p class="tagline">Você foi convidado para a sala <strong>{code}</strong></p>

	<label>
		Seu apelido
		<input
			bind:value={nickname}
			placeholder="Ex.: Igor"
			maxlength="30"
			onkeydown={(e) => e.key === 'Enter' && handleJoin()}
		/>
	</label>

	<button onclick={handleJoin} disabled={busy}>Entrar na sala</button>

	{#if error}
		<p class="error">{error}</p>
	{/if}
</main>

<style>
	main {
		max-width: 28rem;
		margin: 0 auto;
		padding: 2rem 1rem;
		font-family: system-ui, sans-serif;
		color: #eee;
	}
	h1 {
		margin-bottom: 0.25rem;
	}
	.tagline {
		color: #aaa;
		margin-bottom: 2rem;
	}
	.tagline strong {
		color: #e50914;
		letter-spacing: 0.1em;
	}
	label {
		display: block;
		margin-bottom: 1rem;
		font-size: 0.9rem;
	}
	input {
		display: block;
		width: 100%;
		margin-top: 0.25rem;
		padding: 0.6rem;
		border-radius: 0.5rem;
		border: 1px solid #444;
		background: #1c1c1c;
		color: #eee;
		font-size: 1rem;
	}
	button {
		width: 100%;
		padding: 0.75rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-size: 1rem;
		font-weight: 600;
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.5;
	}
	.error {
		color: #ff6b6b;
	}
</style>
