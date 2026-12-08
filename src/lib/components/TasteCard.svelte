<script lang="ts">
	import { onMount } from 'svelte';
	import { doc, getDoc } from 'firebase/firestore';
	import { db } from '#lib/firebase/app';
	import {
		combineTastes,
		MIN_SWIPES_FOR_TASTE,
		tasteLabel,
		topDecades,
		topGenres,
		type CombinedTaste
	} from '#lib/taste';
	import { genreName } from '#lib/tmdb/genres';
	import type { MediaType, TasteProfile } from '#lib/types';

	let { uid, showBreakdown = true }: { uid: string; showBreakdown?: boolean } = $props();

	let tastes = $state<Partial<Record<MediaType, TasteProfile>>>({});
	let loaded = $state(false);

	onMount(async () => {
		const [movie, tv] = await Promise.all([
			getDoc(doc(db, 'users', uid, 'taste', 'movie')),
			getDoc(doc(db, 'users', uid, 'taste', 'tv'))
		]);
		tastes = {
			...(movie.exists() ? { movie: movie.data() as TasteProfile } : {}),
			...(tv.exists() ? { tv: tv.data() as TasteProfile } : {})
		};
		loaded = true;
	});

	const combined = $derived<CombinedTaste>(combineTastes(tastes.movie ?? null, tastes.tv ?? null));
	const ready = $derived(combined.swipes >= MIN_SWIPES_FOR_TASTE);
	const genresTop = $derived(topGenres(combined));
	const decadesTop = $derived(topDecades(combined));
	const label = $derived(tasteLabel(combined));

	function topEntries(scores: Record<string, number>): string {
		return Object.entries(scores)
			.sort((a, b) => b[1] - a[1])
			.slice(0, 3)
			.map(([id]) => genreName(Number(id)))
			.join(', ');
	}
</script>

{#if loaded}
	<section class="taste-card">
		<h3>Traço de preferência</h3>
		{#if !ready}
			<p class="locked">
				{combined.swipes}/{MIN_SWIPES_FOR_TASTE} votos — continue votando para descobrir seu perfil.
			</p>
		{:else}
			{#if label}
				<p class="label">{label}</p>
			{/if}
			<ul class="genres">
				{#each genresTop as g (g.id)}
					<li>
						<span class="name">{g.name}</span>
						<div class="bar"><i style="width: {Math.round(g.percent)}%"></i></div>
						<span class="pct">{Math.round(g.percent)}%</span>
					</li>
				{/each}
			</ul>
			<p class="meta">
				{#if decadesTop.length}Décadas favoritas: {decadesTop.join(' e ')} ·
				{/if}
				Taxa de like: {Math.round(combined.likeRate * 100)}%
			</p>
			{#if showBreakdown}
				<details class="breakdown">
					<summary>Filmes · Séries</summary>
					{#each ['movie', 'tv'] as MediaType[] as type (type)}
						{@const t = tastes[type]}
						<p>
							<strong>{type === 'movie' ? 'Filmes' : 'Séries'}:</strong>
							{#if !t || t.swipes < MIN_SWIPES_FOR_TASTE}
								{t?.swipes ?? 0}/{MIN_SWIPES_FOR_TASTE} votos para revelar
							{:else}
								{topEntries(t.genreScores)}
								· {t.swipes} votos
							{/if}
						</p>
					{/each}
				</details>
			{/if}
		{/if}
	</section>
{/if}

<style>
	.taste-card {
		background: linear-gradient(135deg, rgba(229, 9, 20, 0.1), transparent 55%);
		border: 1px solid #3a2023;
		border-radius: 0.75rem;
		padding: 1rem;
		width: 100%;
	}
	h3 {
		margin: 0 0 0.6rem;
		font-size: 0.95rem;
	}
	.locked {
		color: #888;
		font-size: 0.85rem;
		margin: 0;
	}
	.label {
		font-weight: 700;
		color: #f5b7b1;
		margin: 0 0 0.75rem;
	}
	.genres {
		list-style: none;
		padding: 0;
		margin: 0 0 0.6rem;
	}
	.genres li {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.82rem;
		margin-bottom: 0.35rem;
	}
	.name {
		width: 8.5rem;
		flex-shrink: 0;
		color: #ddd;
	}
	.bar {
		flex: 1;
		height: 0.45rem;
		background: #2a2a2a;
		border-radius: 0.25rem;
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		background: #e50914;
		border-radius: 0.25rem;
	}
	.pct {
		width: 2.5rem;
		text-align: right;
		color: #888;
		font-size: 0.75rem;
	}
	.meta {
		font-size: 0.78rem;
		color: #888;
		margin: 0;
	}
	.breakdown {
		margin-top: 0.6rem;
		font-size: 0.8rem;
		color: #999;
	}
	.breakdown summary {
		cursor: pointer;
		color: #aaa;
	}
	.breakdown p {
		margin: 0.35rem 0 0;
	}
</style>
