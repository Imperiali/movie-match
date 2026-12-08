<script lang="ts">
	import { onMount } from 'svelte';
	import { genres, streamingProviders } from '#lib/tmdb/client';
	import { updateRoomSettings } from '#lib/firebase/rooms';
	import type { TmdbGenre, TmdbWatchProvider } from '#lib/tmdb/types';
	import type { Room } from '#lib/types';
	import FilterPicker from './FilterPicker.svelte';

	let {
		room,
		roomId,
		onsaved
	}: {
		room: Room;
		roomId: string;
		onsaved: (filters: Room['filters'], recycleAfterDays: number) => void;
	} = $props();

	let genreList = $state<TmdbGenre[]>([]);
	let providerList = $state<TmdbWatchProvider[]>([]);
	let selGenres = $state<number[]>([]);
	let selProviders = $state<number[]>([]);
	let minYear = $state('');
	let minRating = $state('');
	let recycleDays = $state(30);
	let busy = $state(false);
	let error = $state('');

	onMount(() => {
		// Snapshot inicial dos valores atuais da sala para edição
		selGenres = [...(room.filters.genres ?? [])];
		selProviders = [...(room.filters.providers ?? [])];
		minYear = room.filters.minYear?.toString() ?? '';
		minRating = room.filters.minRating?.toString() ?? '';
		recycleDays = room.recycleAfterDays ?? 30;
		void genres(room.mediaType).then((g) => (genreList = g.genres));
		void streamingProviders(room.mediaType).then((p) => (providerList = p.results.slice(0, 24)));
	});

	async function save() {
		busy = true;
		error = '';
		const filters: Room['filters'] = {
			genres: selGenres,
			...(selProviders.length ? { providers: selProviders } : {}),
			...(minYear ? { minYear: Number(minYear) } : {}),
			...(minRating ? { minRating: Number(minRating) } : {})
		};
		const days = Math.max(1, Math.floor(recycleDays) || 30);
		try {
			await updateRoomSettings(roomId, { filters, recycleAfterDays: days });
			onsaved(filters, days);
		} catch {
			error = 'Não foi possível salvar';
		} finally {
			busy = false;
		}
	}
</script>

<div class="backdrop" role="presentation"></div>
<div class="modal" role="dialog" aria-modal="true" aria-label="Configurações da sala">
	<h3>Configurações da sala</h3>
	<p class="hint">Novos filtros valem para os próximos títulos carregados.</p>

	<FilterPicker
		{genreList}
		{providerList}
		bind:genres={selGenres}
		bind:providers={selProviders}
		bind:minYear
		bind:minRating
	/>

	{#if room.mode === 'continuous'}
		<label class="recycle">
			Rejeitados voltam à pilha após
			<input type="number" min="1" max="365" bind:value={recycleDays} />
			dias
		</label>
	{/if}

	{#if error}
		<p class="error">{error}</p>
	{/if}

	<div class="actions">
		<button class="ghost" onclick={() => onsaved(room.filters, room.recycleAfterDays)}>
			Fechar
		</button>
		<button onclick={save} disabled={busy}>Salvar</button>
	</div>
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
	h3 {
		margin: 0 0 0.25rem;
	}
	.hint {
		font-size: 0.8rem;
		color: #888;
		margin: 0 0 1rem;
	}
	.recycle {
		display: block;
		font-size: 0.85rem;
		color: #aaa;
		margin-top: 1rem;
	}
	.recycle input {
		width: 4rem;
		padding: 0.25rem;
		border: 1px solid #444;
		border-radius: 0.4rem;
		background: #2a2a2a;
		color: #eee;
		text-align: center;
	}
	.error {
		color: #ff6b6b;
		font-size: 0.85rem;
	}
	.actions {
		display: flex;
		gap: 0.75rem;
		margin-top: 1.25rem;
	}
	.actions button {
		flex: 1;
		padding: 0.6rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
	}
	.actions button:disabled {
		opacity: 0.5;
	}
	.actions .ghost {
		background: transparent;
		border: 1px solid #555;
		color: #ccc;
	}
</style>
