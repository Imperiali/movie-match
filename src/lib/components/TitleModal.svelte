<script lang="ts">
	import { details, logoUrl, posterUrl, titleYear, watchProviders } from '#lib/tmdb/client';
	import { addToLibrary, isInLibrary, removeFromLibrary } from '#lib/firebase/library';
	import { connectionsReviews, getWatched, markWatchedTitle, review } from '#lib/firebase/watched';
	import { getMutuals } from '#lib/firebase/follows';
	import { getProfiles } from '#lib/firebase/profile';
	import StarRating from './StarRating.svelte';
	import type { TmdbDetails } from '#lib/tmdb/types';
	import type { MediaType, WatchProvider, WatchedEntry } from '#lib/types';

	let {
		mediaType,
		movieId,
		title,
		posterPath = '',
		subtitle = '',
		providers = null,
		onclose
	}: {
		mediaType: MediaType;
		movieId: number;
		title: string;
		posterPath?: string;
		subtitle?: string;
		// Se passado, usa essa lista; senão busca watch/providers da TMDB
		providers?: WatchProvider[] | null;
		onclose: () => void;
	} = $props();

	let detail = $state<TmdbDetails | null>(null);
	let providerList = $state<WatchProvider[]>([]);
	let loading = $state(true);
	let inLibrary = $state(false);
	let libraryBusy = $state(false);
	let watched = $state<WatchedEntry | null>(null);
	let watchedBusy = $state(false);
	let connectionReviews = $state<{ uid: string; name: string; entry: WatchedEntry }[]>([]);

	const shownProviders = $derived(providers ?? providerList);

	$effect(() => {
		loading = true;
		void isInLibrary(mediaType, movieId)
			.then((v) => (inLibrary = v))
			.catch(() => {});
		void getWatched(mediaType, movieId)
			.then((w) => (watched = w))
			.catch(() => {});
		void (async () => {
			const mutuals = await getMutuals().catch(() => [] as string[]);
			if (!mutuals.length) return;
			const [reviews, profiles] = await Promise.all([
				connectionsReviews(mutuals, mediaType, movieId),
				getProfiles(mutuals)
			]);
			connectionReviews = reviews
				.filter((r) => r.entry.rating !== undefined || r.entry.comment)
				.map((r) => ({
					uid: r.uid,
					name: profiles.get(r.uid)?.displayName || profiles.get(r.uid)?.handle || 'Conexão',
					entry: r.entry
				}));
		})();
		void details(mediaType, movieId).then((d) => {
			detail = d;
			loading = false;
		});
		if (providers === null) {
			void watchProviders(mediaType, movieId).then(
				(p) =>
					(providerList = p.map((x) => ({
						providerId: x.provider_id,
						name: x.provider_name,
						logoPath: x.logo_path
					})))
			);
		}
	});

	function year(d: TmdbDetails): string {
		return (d.release_date ?? d.first_air_date ?? '').slice(0, 4);
	}

	async function toggleLibrary() {
		if (!detail || libraryBusy) return;
		libraryBusy = true;
		try {
			if (inLibrary) {
				await removeFromLibrary(mediaType, movieId);
				inLibrary = false;
			} else {
				await addToLibrary({
					tmdbId: movieId,
					mediaType,
					title,
					posterPath,
					genreIds: detail.genres.map((g) => g.id),
					year: titleYear(detail),
					voteAverage: detail.vote_average,
					originalLanguage: detail.original_language
				});
				inLibrary = true;
			}
		} finally {
			libraryBusy = false;
		}
	}

	async function markWatched() {
		if (!detail || watchedBusy) return;
		watchedBusy = true;
		try {
			await markWatchedTitle({
				tmdbId: movieId,
				mediaType,
				title,
				posterPath,
				genreIds: detail.genres.map((g) => g.id),
				year: titleYear(detail),
				originalLanguage: detail.original_language
			});
			watched = await getWatched(mediaType, movieId);
			inLibrary = false; // saiu de "Quero ver" para "Assistidos"
		} finally {
			watchedBusy = false;
		}
	}

	async function rate(rating: number) {
		if (!detail) return;
		if (!rating) return; // limpar nota: mantém assistido — edição completa no diário
		await review({
			tmdbId: movieId,
			mediaType,
			title,
			posterPath,
			genreIds: detail.genres.map((g) => g.id),
			year: titleYear(detail),
			originalLanguage: detail.original_language,
			rating
		});
		watched = await getWatched(mediaType, movieId);
	}
</script>

<div class="backdrop" onclick={onclose} role="presentation"></div>
<div class="modal" role="dialog" aria-modal="true" aria-label={title}>
	<button class="close" onclick={onclose} aria-label="Fechar">✕</button>
	<div class="modal-head">
		{#if posterPath}
			<img loading="lazy" decoding="async" src={posterUrl(posterPath, 'w500')} alt="" />
		{/if}
		<div>
			<h3>{title}</h3>
			{#if detail}
				<p class="meta">
					{year(detail)}
					{#if detail.runtime}· {detail.runtime} min{/if}
					{#if detail.number_of_seasons}· {detail.number_of_seasons} temp.{/if}
					{#if detail.vote_average}· ★ {detail.vote_average.toFixed(1)}{/if}
				</p>
				<p class="genres">{detail.genres.map((g) => g.name).join(', ')}</p>
			{:else if loading}
				<p class="meta">Carregando…</p>
			{/if}
			{#if subtitle}
				<p class="subtitle">{subtitle}</p>
			{/if}
		</div>
	</div>
	{#if detail?.overview}
		<p class="synopsis">{detail.overview}</p>
	{/if}
	{#if shownProviders.length}
		<p class="where">Onde assistir:</p>
		<div class="providers">
			{#each shownProviders as p (p.providerId)}
				<span><img loading="lazy" decoding="async" src={logoUrl(p.logoPath)} alt="" /> {p.name}</span>
			{/each}
		</div>
	{/if}
	<button class="want" class:in-library={inLibrary} onclick={toggleLibrary} disabled={libraryBusy}>
		{inLibrary ? '✓ Na sua biblioteca' : '♥ Quero ver'}
	</button>

	{#if watched}
		<div class="watched-box">
			<p class="watched-line">✓ Assistido — como foi?</p>
			<StarRating value={watched.rating ?? 0} onRate={(r: number) => void rate(r)} />
		</div>
	{:else}
		<button class="seen" onclick={markWatched} disabled={watchedBusy}>Já vi</button>
	{/if}

	{#if connectionReviews.length}
		<div class="connections">
			<p class="where">O que suas conexões acharam:</p>
			{#each connectionReviews as r (r.uid)}
				<p class="creview">
					<strong>{r.name}</strong>
					{#if r.entry.rating !== undefined}
						★ {r.entry.rating}{/if}
					{#if r.entry.comment}
						<span class:spoiler={r.entry.spoiler}>{r.entry.comment}</span>
					{/if}
				</p>
			{/each}
		</div>
	{/if}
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
	.modal-head {
		display: flex;
		gap: 1rem;
		margin-bottom: 1rem;
	}
	.modal-head > img {
		width: 6rem;
		border-radius: 0.5rem;
		align-self: flex-start;
	}
	h3 {
		margin: 0 0 0.3rem;
	}
	.meta {
		font-size: 0.8rem;
		color: #aaa;
		margin: 0;
	}
	.genres {
		font-size: 0.8rem;
		color: #888;
		margin: 0.2rem 0;
	}
	.subtitle {
		font-size: 0.75rem;
		color: #4ade80;
	}
	.synopsis {
		font-size: 0.85rem;
		color: #ccc;
		line-height: 1.5;
	}
	.where {
		font-size: 0.8rem;
		color: #888;
		margin: 0.75rem 0 0.4rem;
	}
	.providers {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
	}
	.providers span {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		font-size: 0.75rem;
		color: #ccc;
		background: #2a2a2a;
		padding: 0.25rem 0.5rem;
		border-radius: 0.4rem;
	}
	.providers img {
		width: 1.2rem;
	}
	.want {
		width: 100%;
		margin-top: 1rem;
		padding: 0.65rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
	}
	.want.in-library {
		background: #2a2a2a;
		color: #4ade80;
	}
	.want:disabled {
		opacity: 0.5;
	}
	.seen {
		width: 100%;
		margin-top: 0.5rem;
		padding: 0.55rem;
		border: 1px solid #444;
		border-radius: 0.5rem;
		background: transparent;
		color: #ccc;
		cursor: pointer;
	}
	.watched-box {
		margin-top: 0.75rem;
		padding: 0.6rem;
		border: 1px solid #333;
		border-radius: 0.5rem;
		text-align: center;
	}
	.watched-line {
		margin: 0 0 0.4rem;
		font-size: 0.8rem;
		color: #4ade80;
	}
	.connections {
		margin-top: 1rem;
	}
	.creview {
		font-size: 0.8rem;
		color: #ccc;
		margin: 0.3rem 0;
	}
	.creview strong {
		color: #eee;
	}
	.spoiler {
		filter: blur(4px);
		cursor: pointer;
	}
	.spoiler:hover {
		filter: none;
	}
</style>
