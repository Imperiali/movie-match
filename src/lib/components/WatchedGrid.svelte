<script lang="ts">
	import { onMount } from 'svelte';
	import { posterUrl } from '#lib/tmdb/client';
	import { review, subscribeWatched } from '#lib/firebase/watched';
	import StarRating from './StarRating.svelte';
	import type { MediaType, WatchedEntry } from '#lib/types';

	let { uid }: { uid: string } = $props();

	let entries = $state<WatchedEntry[]>([]);
	let filter = $state<MediaType | 'all'>('all');
	let openId = $state<number | null>(null);
	let commentDraft = $state('');
	let busy = $state(false);

	onMount(() => subscribeWatched(uid, (list) => (entries = list)));

	const filtered = $derived(
		filter === 'all' ? entries : entries.filter((e) => e.mediaType === filter)
	);

	function fmtDate(entry: WatchedEntry): string {
		if (entry.dateUnknown) return 'antes da importação';
		const ms = entry.watchedAt?.toMillis?.();
		return ms ? new Date(ms).toLocaleDateString('pt-BR') : '';
	}

	async function rate(entry: WatchedEntry, rating: number) {
		if (busy) return;
		busy = true;
		try {
			await review({
				tmdbId: entry.tmdbId,
				mediaType: entry.mediaType,
				title: entry.title,
				posterPath: entry.posterPath,
				rating
			});
		} finally {
			busy = false;
		}
	}

	async function saveComment(entry: WatchedEntry) {
		busy = true;
		try {
			await review({
				tmdbId: entry.tmdbId,
				mediaType: entry.mediaType,
				title: entry.title,
				posterPath: entry.posterPath,
				rating: entry.rating ?? 3,
				comment: commentDraft
			});
			openId = null;
		} finally {
			busy = false;
		}
	}
</script>

<div class="filters">
	<button class:active={filter === 'all'} onclick={() => (filter = 'all')}>Todos</button>
	<button class:active={filter === 'movie'} onclick={() => (filter = 'movie')}>Filmes</button>
	<button class:active={filter === 'tv'} onclick={() => (filter = 'tv')}>Séries</button>
</div>

{#if !filtered.length}
	<p class="empty">Nada assistido ainda — marque "Já vi" em qualquer título.</p>
{:else}
	<ul>
		{#each filtered as entry (entry.tmdbId)}
			<li>
				{#if entry.posterPath}
					<img loading="lazy" decoding="async" src={posterUrl(entry.posterPath, 'w185')} alt="" />
				{/if}
				<div class="info">
					<strong>{entry.title}</strong>
					<span class="date">{fmtDate(entry)}{entry.mediaType === 'tv' ? ' · série' : ''}</span>
					<StarRating
						value={entry.rating ?? 0}
						size="1.2rem"
						onRate={(r: number) => void rate(entry, r)}
					/>
				</div>
				<button
					class="note"
					onclick={() => {
						openId = openId === entry.tmdbId ? null : entry.tmdbId;
						commentDraft = entry.comment ?? '';
					}}
					aria-label="Comentário"
				>
					{entry.comment ? '💬' : '✎'}
				</button>
			</li>
			{#if openId === entry.tmdbId}
				<li class="editor">
					{#if entry.comment}
						<p class="comment" class:spoiler={entry.spoiler}>{entry.comment}</p>
					{/if}
					<textarea
						bind:value={commentDraft}
						maxlength="1000"
						rows="2"
						placeholder="Comentário (opcional)"></textarea>
					<button onclick={() => void saveComment(entry)} disabled={busy}>Salvar</button>
				</li>
			{/if}
		{/each}
	</ul>
{/if}

<style>
	.filters {
		display: flex;
		gap: 0.4rem;
	}
	.filters button {
		padding: 0.3rem 0.7rem;
		border: 1px solid #333;
		border-radius: 1rem;
		background: transparent;
		color: #999;
		font-size: 0.75rem;
		cursor: pointer;
	}
	.filters button.active {
		border-color: #e50914;
		color: #eee;
	}
	.empty {
		color: #777;
		font-size: 0.85rem;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	li {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.55rem;
		background: #1c1c1c;
		border-radius: 0.6rem;
	}
	li img {
		width: 2.6rem;
		border-radius: 0.3rem;
	}
	.info {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.date {
		font-size: 0.7rem;
		color: #888;
	}
	.note {
		border: none;
		background: none;
		color: #888;
		cursor: pointer;
		font-size: 0.9rem;
	}
	li.editor {
		flex-direction: column;
		align-items: stretch;
		background: #181818;
	}
	.comment {
		font-size: 0.8rem;
		color: #ccc;
		margin: 0;
	}
	.spoiler {
		filter: blur(4px);
	}
	.spoiler:hover {
		filter: none;
	}
	textarea {
		border: 1px solid #444;
		border-radius: 0.4rem;
		background: #111;
		color: #eee;
		padding: 0.45rem;
		font-size: 0.8rem;
		resize: vertical;
	}
	.editor button {
		align-self: flex-end;
		padding: 0.35rem 0.8rem;
		border: none;
		border-radius: 0.4rem;
		background: #e50914;
		color: #fff;
		font-size: 0.75rem;
		cursor: pointer;
	}
</style>
