<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createRoom } from '#lib/firebase/rooms';
	import { user } from '#lib/firebase/auth';
	import { genres, streamingProviders } from '#lib/tmdb/client';
	import { canonicalToGenreId } from '#lib/tmdb/genres';
	import { normalizedScores } from '#lib/taste';
	import { doc, getDoc } from 'firebase/firestore';
	import { db } from '#lib/firebase/app';
	import FilterPicker from '#lib/components/FilterPicker.svelte';
	import type { TmdbGenre, TmdbWatchProvider } from '#lib/tmdb/types';
	import type { DeckOrder, MediaType, RoomMode, TasteProfile } from '#lib/types';

	let { nickname = $bindable(''), onclose }: { nickname?: string; onclose: () => void } = $props();

	let mediaType = $state<MediaType>('movie');
	let mode = $state<RoomMode>('single_session');
	let deckOrder = $state<DeckOrder>('personalized');
	let roomName = $state('');
	let busy = $state(false);
	let error = $state('');

	let showFilters = $state(false);
	let genreList = $state<TmdbGenre[]>([]);
	let providerList = $state<TmdbWatchProvider[]>([]);
	let selectedGenres = $state<number[]>([]);
	let selectedProviders = $state<number[]>([]);
	let minYear = $state('');
	let minRating = $state('');
	let suggestedGenres = $state<number[]>([]);

	$effect(() => {
		void genres(mediaType).then((g) => (genreList = g.genres));
		void streamingProviders(mediaType).then(
			(p) => (providerList = p.results.slice(0, 24)) // top providers do BR
		);
		void suggestGenresFromTaste();
	});

	// Pré-seleciona os gêneros favoritos do traço na criação (desmarcável).
	async function suggestGenresFromTaste() {
		const uid = $user?.uid;
		if (!uid) return;
		const snapshot = await getDoc(doc(db, 'users', uid, 'taste', mediaType));
		if (!snapshot.exists()) {
			suggestedGenres = [];
			return;
		}
		const taste = snapshot.data() as TasteProfile;
		const top = Object.entries(normalizedScores(taste.genreScores))
			.filter(([, score]) => score > 0)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 3)
			.map(([id]) => canonicalToGenreId(mediaType, Number(id)));
		suggestedGenres = top;
		if (!selectedGenres.length) selectedGenres = [...top];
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
				name: roomName,
				deckOrder,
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
</script>

<svelte:window onkeydown={(e: KeyboardEvent) => e.key === 'Escape' && onclose()} />

<div class="backdrop" onclick={onclose} role="presentation"></div>
<div class="modal" role="dialog" aria-modal="true" aria-label="Criar sala">
	<button class="close" onclick={onclose} aria-label="Fechar">✕</button>
	<h2>Criar sala</h2>

	<label>
		Seu apelido
		<input bind:value={nickname} placeholder="Ex.: Igor" maxlength="30" />
	</label>

	<div class="options">
		<fieldset>
			<legend>Conteúdo</legend>
			<label>
				<input type="radio" bind:group={mediaType} value="movie" /> Filmes
			</label>
			<label>
				<input type="radio" bind:group={mediaType} value="tv" /> Séries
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

		<fieldset>
			<legend>Ordem do deck</legend>
			<label>
				<input type="radio" bind:group={deckOrder} value="personalized" />
				Personalizado (pelo gosto do grupo)
			</label>
			<label>
				<input type="radio" bind:group={deckOrder} value="discovery" />
				Modo descoberta (ordem do TMDB)
			</label>
		</fieldset>
	</div>

	<label>
		Nome da sala (opcional)
		<input bind:value={roomName} placeholder="Ex.: Cinema de sexta" maxlength="40" />
	</label>

	<details bind:open={showFilters} class="filters">
		<summary>
			Filtros (opcional){suggestedGenres.length ? ' · gêneros sugeridos pelo seu perfil' : ''}
		</summary>

		<FilterPicker
			{genreList}
			{providerList}
			bind:genres={selectedGenres}
			bind:providers={selectedProviders}
			bind:minYear
			bind:minRating
		/>
	</details>

	{#if error}
		<p class="error">{error}</p>
	{/if}

	<button class="create" onclick={handleCreate} disabled={busy}>Criar sala</button>
</div>

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.7);
		z-index: 20;
	}
	.modal {
		position: fixed;
		top: 50%;
		left: 50%;
		transform: translate(-50%, -50%);
		width: min(92vw, 26rem);
		max-height: 85vh;
		overflow-y: auto;
		background: #1c1c1c;
		border-radius: 1rem;
		padding: 1.25rem;
		z-index: 21;
		color: #eee;
		font-family: system-ui, sans-serif;
	}
	.close {
		position: absolute;
		top: 0.75rem;
		right: 0.75rem;
		width: 2rem;
		height: 2rem;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: rgba(0, 0, 0, 0.5);
		color: #eee;
		cursor: pointer;
	}
	h2 {
		font-size: 1.1rem;
		margin: 0 0 0.75rem;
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
		background: #0f0f0f;
		color: #eee;
		font-size: 1rem;
		box-sizing: border-box;
	}
	fieldset {
		border: 1px solid #333;
		border-radius: 0.5rem;
		margin-bottom: 0.75rem;
	}
	fieldset label {
		margin-bottom: 0.4rem;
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
	.error {
		color: #ff6b6b;
	}
	.create {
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
</style>
