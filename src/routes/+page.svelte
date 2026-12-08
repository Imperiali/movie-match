<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createRoom, getMyRooms, joinRoomByCode } from '#lib/firebase/rooms';
	import { getLocalRooms } from '#lib/localRooms';
	import { signInWithGoogle, user } from '#lib/firebase/auth';
	import { genres, streamingProviders } from '#lib/tmdb/client';
	import type { TmdbGenre, TmdbWatchProvider } from '#lib/tmdb/types';
	import type { MediaType, RoomMode } from '#lib/types';
	import { onMount } from 'svelte';

	let nickname = $state('');
	let mediaType = $state<MediaType>('movie');
	let mode = $state<RoomMode>('single_session');
	let joinCode = $state('');
	let busy = $state(false);
	let error = $state('');

	let showFilters = $state(false);
	let genreList = $state<TmdbGenre[]>([]);
	let providerList = $state<TmdbWatchProvider[]>([]);
	let selectedGenres = $state<number[]>([]);
	let selectedProviders = $state<number[]>([]);
	let minYear = $state('');
	let minRating = $state('');
	interface ListedRoom {
		roomId: string;
		code: string;
		mediaType: string;
	}
	let myRooms = $state<ListedRoom[]>([]);

	onMount(() => {
		loadCatalogs();
		// Histórico local aparece imediatamente; Firestore complementa/funde
		const local = getLocalRooms().map((r) => ({
			roomId: r.roomId,
			code: r.code,
			mediaType: r.mediaType
		}));
		if (local.length) myRooms = local;
	});

	$effect(() => {
		if (!$user) return;
		void getMyRooms().then((remote) => {
			const seen = new Set(myRooms.map((r) => r.roomId));
			for (const r of remote) {
				if (!seen.has(r.roomId)) {
					myRooms.push({ roomId: r.roomId, code: r.code, mediaType: r.mediaType });
				}
			}
		});
	});

	function loadCatalogs() {
		void genres(mediaType).then((g) => (genreList = g.genres));
		void streamingProviders(mediaType).then(
			(p) => (providerList = p.results.slice(0, 24)) // top providers do BR
		);
	}

	function toggle(list: number[], id: number): number[] {
		return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
	}

	async function handleCreate() {
		if (!nickname.trim()) {
			error = 'Informe um apelido';
			return;
		}
		busy = true;
		error = '';
		try {
			const { roomId } = await createRoom({
				nickname: nickname.trim(),
				mediaType,
				mode,
				filters: {
					genres: selectedGenres,
					providers: selectedProviders.length ? selectedProviders : undefined,
					minYear: minYear ? Number(minYear) : undefined,
					minRating: minRating ? Number(minRating) : undefined
				}
			});
			void goto(resolve('/room/[roomId]', { roomId }));
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao criar sala';
		} finally {
			busy = false;
		}
	}

	async function handleJoin() {
		if (!nickname.trim()) {
			error = 'Informe um apelido';
			return;
		}
		if (joinCode.trim().length < 4) {
			error = 'Informe o código da sala';
			return;
		}
		busy = true;
		error = '';
		try {
			const { roomId } = await joinRoomByCode(joinCode.trim(), nickname.trim());
			void goto(resolve('/room/[roomId]', { roomId }));
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao entrar na sala';
		} finally {
			busy = false;
		}
	}

	async function handleGoogle() {
		busy = true;
		error = '';
		try {
			await signInWithGoogle();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao entrar com Google';
		} finally {
			busy = false;
		}
	}
</script>

<svelte:head>
	<title>Movie Match</title>
</svelte:head>

<main>
	<h1>Movie Match</h1>
	<p class="tagline">Decidam juntos o que assistir. Swipe até dar match.</p>

	{#if myRooms.length}
		<section class="my-rooms-section">
			<h2>Minhas salas</h2>
			<ul class="my-rooms">
				{#each myRooms as r (r.roomId)}
					<li>
						<a href={resolve('/room/[roomId]', { roomId: r.roomId })}>
							<span class="icon">{r.mediaType === 'movie' ? '🎬' : '📺'}</span>
							<span class="room-code">{r.code}</span>
							<span class="arrow">→</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<label>
		Seu apelido
		<input bind:value={nickname} placeholder="Ex.: Igor" maxlength="30" />
	</label>

	<section>
		<h2>Criar sala</h2>

		<div class="options">
			<fieldset>
				<legend>Conteúdo</legend>
				<label>
					<input type="radio" bind:group={mediaType} value="movie" onchange={loadCatalogs} /> Filmes
				</label>
				<label>
					<input type="radio" bind:group={mediaType} value="tv" onchange={loadCatalogs} /> Séries
				</label>
			</fieldset>

			<fieldset>
				<legend>Modo</legend>
				<label>
					<input type="radio" bind:group={mode} value="single_session" />
					Sessão única (expira)
				</label>
				<label>
					<input type="radio" bind:group={mode} value="continuous" />
					Contínuo (grupo recorrente)
				</label>
			</fieldset>
		</div>

		<details bind:open={showFilters} class="filters">
			<summary>Filtros (opcional)</summary>

			<div class="filter-row">
				<label>
					Ano mínimo
					<input bind:value={minYear} placeholder="Ex.: 2010" inputmode="numeric" maxlength="4" />
				</label>
				<label>
					Nota mínima (0–10)
					<input bind:value={minRating} placeholder="Ex.: 7" inputmode="decimal" maxlength="3" />
				</label>
			</div>

			{#if genreList.length}
				<p class="filter-label">Gêneros</p>
				<div class="chips">
					{#each genreList as g (g.id)}
						<button
							class="chip"
							class:active={selectedGenres.includes(g.id)}
							onclick={() => (selectedGenres = toggle(selectedGenres, g.id))}
						>
							{g.name}
						</button>
					{/each}
				</div>
			{/if}

			{#if providerList.length}
				<p class="filter-label">Onde assistir</p>
				<div class="chips">
					{#each providerList as p (p.provider_id)}
						<button
							class="chip"
							class:active={selectedProviders.includes(p.provider_id)}
							onclick={() => (selectedProviders = toggle(selectedProviders, p.provider_id))}
						>
							{p.provider_name}
						</button>
					{/each}
				</div>
			{/if}
		</details>

		<button onclick={handleCreate} disabled={busy}>Criar sala</button>
	</section>

	<div class="divider">ou</div>

	<section>
		<h2>Entrar numa sala</h2>
		<label>
			Código da sala
			<input
				bind:value={joinCode}
				placeholder="Ex.: AB12CD"
				maxlength="6"
				style="text-transform: uppercase"
			/>
		</label>
		<button onclick={handleJoin} disabled={busy}>Entrar</button>
	</section>

	{#if error}
		<p class="error">{error}</p>
	{/if}

	<footer>
		{#if $user && !$user.isAnonymous}
			<p class="signed-in">Conectado como {$user.displayName ?? $user.email}</p>
		{:else}
			<button class="google" onclick={handleGoogle} disabled={busy}>
				Entrar com Google (opcional)
			</button>
			<p class="hint">Sem login, você entra de forma anônima — só o apelido é necessário.</p>
		{/if}
	</footer>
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
	label {
		display: block;
		margin-bottom: 1rem;
		font-size: 0.9rem;
	}
	input:not([type]) {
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
	section {
		margin-bottom: 1.5rem;
	}
	h2 {
		font-size: 1.1rem;
		margin-bottom: 0.75rem;
	}
	fieldset {
		border: 1px solid #333;
		border-radius: 0.5rem;
		margin-bottom: 0.75rem;
	}
	fieldset label {
		margin-bottom: 0.4rem;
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
	.divider {
		text-align: center;
		color: #666;
		margin: 0.5rem 0 1.25rem;
	}
	.error {
		color: #ff6b6b;
	}
	footer {
		margin-top: 2rem;
		text-align: center;
	}
	.google {
		background: #fff;
		color: #333;
	}
	.signed-in {
		color: #aaa;
	}
	.hint {
		color: #666;
		font-size: 0.85rem;
		margin-top: 0.5rem;
	}
	.filters {
		margin-bottom: 1rem;
	}
	.filters summary {
		cursor: pointer;
		color: #aaa;
		font-size: 0.9rem;
		margin-bottom: 0.75rem;
	}
	.filter-row {
		display: flex;
		gap: 0.75rem;
	}
	.filter-row label {
		flex: 1;
	}
	.filter-label {
		font-size: 0.85rem;
		color: #aaa;
		margin: 0.75rem 0 0.4rem;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.chip {
		width: auto;
		padding: 0.35rem 0.7rem;
		border: 1px solid #444;
		border-radius: 2rem;
		background: #1c1c1c;
		color: #ccc;
		font-size: 0.8rem;
		font-weight: 400;
	}
	.chip.active {
		background: #e50914;
		border-color: #e50914;
		color: #fff;
	}
	.my-rooms-section {
		background: linear-gradient(135deg, rgba(229, 9, 20, 0.12), transparent 60%);
		border: 1px solid #3a2023;
		border-radius: 0.75rem;
		padding: 1rem;
		margin-bottom: 1.5rem;
	}
	.my-rooms {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.my-rooms a {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.65rem 0.8rem;
		margin-bottom: 0.4rem;
		border: 1px solid #333;
		border-radius: 0.5rem;
		background: #161616;
		color: #eee;
		text-decoration: none;
		transition: border-color 0.15s;
	}
	.my-rooms a:hover {
		border-color: #e50914;
	}
	.my-rooms .icon {
		font-size: 1.1rem;
	}
	.my-rooms .room-code {
		font-weight: 700;
		letter-spacing: 0.12em;
		flex: 1;
	}
	.my-rooms .arrow {
		color: #e50914;
		font-weight: 700;
	}
</style>
