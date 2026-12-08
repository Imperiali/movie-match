<script lang="ts">
	import { subscribeLibrary, removeFromLibrary } from '#lib/firebase/library';
	import { posterUrl } from '#lib/tmdb/client';
	import { genreName } from '#lib/tmdb/genres';
	import type { LibraryEntry, MediaType } from '#lib/types';
	import TitleModal from './TitleModal.svelte';

	let {
		uid,
		canRemove = false
	}: {
		uid: string;
		canRemove?: boolean;
	} = $props();

	let entries = $state<LibraryEntry[]>([]);
	let loaded = $state(false);
	let filterType = $state<'all' | MediaType>('all');
	let filterGenre = $state<number>(0);
	let onlyFavorites = $state(false);
	let sortBy = $state<'recent' | 'likeCount' | 'rating'>('recent');
	let detail = $state<LibraryEntry | null>(null);

	// A assinatura depende do filtro de tipo — recria quando muda.
	$effect(() => {
		const type = filterType;
		return subscribeLibrary(
			uid,
			(list) => {
				entries = list;
				loaded = true;
			},
			type === 'all' ? undefined : type
		);
	});

	const genresInLibrary = $derived(
		[...new Set(entries.flatMap((e) => e.genreIds))].sort((a, b) =>
			genreName(a).localeCompare(genreName(b))
		)
	);

	const shown = $derived(
		entries
			.filter(
				(e) =>
					(!onlyFavorites || e.superLiked) && (!filterGenre || e.genreIds.includes(filterGenre))
			)
			.sort((a, b) => {
				if (sortBy === 'likeCount') return b.likeCount - a.likeCount;
				if (sortBy === 'rating') return (b.voteAverage ?? 0) - (a.voteAverage ?? 0);
				return 0; // já vem por lastLikedAt desc
			})
	);

	async function remove(entry: LibraryEntry, event: Event) {
		event.stopPropagation();
		await removeFromLibrary(entry.mediaType, entry.tmdbId);
	}
</script>

<div class="library">
	<div class="controls">
		<select bind:value={filterType}>
			<option value="all">Filmes e séries</option>
			<option value="movie">Filmes</option>
			<option value="tv">Séries</option>
		</select>
		<select bind:value={filterGenre}>
			<option value={0}>Todos os gêneros</option>
			{#each genresInLibrary as id (id)}
				<option value={id}>{genreName(id)}</option>
			{/each}
		</select>
		<label class="fav">
			<input type="checkbox" bind:checked={onlyFavorites} /> ★ Favoritos
		</label>
		<select bind:value={sortBy}>
			<option value="recent">Recentes</option>
			<option value="likeCount">Mais curtidos</option>
			<option value="rating">Nota TMDB</option>
		</select>
	</div>

	{#if loaded && !shown.length}
		<p class="empty">Nada por aqui ainda — os títulos curtidos nas salas aparecem aqui.</p>
	{/if}

	<div class="grid">
		{#each shown as entry (entry.mediaType + entry.tmdbId)}
			<button class="poster" onclick={() => (detail = entry)}>
				{#if entry.posterPath}
					<img src={posterUrl(entry.posterPath, 'w185')} alt={entry.title} loading="lazy" />
				{:else}
					<span class="no-poster">{entry.title}</span>
				{/if}
				{#if entry.superLiked}
					<span class="star">★</span>
				{/if}
				{#if canRemove}
					<span
						class="remove"
						role="button"
						tabindex="-1"
						onclick={(e) => void remove(entry, e)}
						onkeydown={() => {}}
						title="Remover da biblioteca"
					>
						✕
					</span>
				{/if}
				<span class="title">{entry.title}</span>
			</button>
		{/each}
	</div>
</div>

{#if detail}
	<TitleModal
		mediaType={detail.mediaType}
		movieId={detail.tmdbId}
		title={detail.title}
		posterPath={detail.posterPath}
		onclose={() => (detail = null)}
	/>
{/if}

<style>
	.controls {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		align-items: center;
		margin-bottom: 0.9rem;
	}
	select {
		background: #1c1c1c;
		color: #eee;
		border: 1px solid #444;
		border-radius: 0.4rem;
		padding: 0.35rem 0.5rem;
		font-size: 0.8rem;
	}
	.fav {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.8rem;
		color: #f5c518;
	}
	.empty {
		color: #888;
		font-size: 0.85rem;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(5.5rem, 1fr));
		gap: 0.6rem;
	}
	.poster {
		position: relative;
		padding: 0;
		border: none;
		background: transparent;
		cursor: pointer;
		text-align: left;
		color: #eee;
	}
	.poster img {
		width: 100%;
		border-radius: 0.4rem;
		display: block;
		aspect-ratio: 2 / 3;
		object-fit: cover;
	}
	.no-poster {
		display: flex;
		align-items: center;
		justify-content: center;
		aspect-ratio: 2 / 3;
		background: #222;
		border-radius: 0.4rem;
		font-size: 0.7rem;
		text-align: center;
		padding: 0.4rem;
	}
	.star {
		position: absolute;
		top: 0.3rem;
		left: 0.3rem;
		color: #f5c518;
		text-shadow: 0 0 4px #000;
	}
	.remove {
		position: absolute;
		top: 0.25rem;
		right: 0.25rem;
		background: rgba(0, 0, 0, 0.7);
		border-radius: 50%;
		width: 1.3rem;
		height: 1.3rem;
		display: flex;
		align-items: center;
		justify-content: center;
		font-size: 0.7rem;
	}
	.title {
		display: block;
		font-size: 0.68rem;
		color: #bbb;
		margin-top: 0.25rem;
		line-height: 1.2;
	}
</style>
