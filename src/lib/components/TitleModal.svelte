<script lang="ts">
	import { Timestamp } from 'firebase/firestore';
	import { details, logoUrl, posterUrl, titleYear, watchProviders } from '#lib/tmdb/client';
	import { addToLibrary, isInLibrary, removeFromLibrary } from '#lib/firebase/library';
	import { connectionsReviews, getWatched, markWatchedTitle, review } from '#lib/firebase/watched';
	import { getMutuals } from '#lib/firebase/follows';
	import { getProfiles } from '#lib/firebase/profile';
	import { toast } from '#lib/toast';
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
		genreIds = [],
		year = undefined,
		onclose,
		onwatched
	}: {
		mediaType: MediaType;
		movieId: number;
		title: string;
		posterPath?: string;
		subtitle?: string;
		// Se passado, usa essa lista; senão busca watch/providers da TMDB
		providers?: WatchProvider[] | null;
		// Fallbacks enquanto os detalhes da TMDB não chegam (rating não espera)
		genreIds?: number[];
		year?: number;
		onclose: () => void;
		// Marcado como assistido (ou avaliado) aqui dentro — ex.: tirar do deck.
		onwatched?: () => void;
	} = $props();

	let detail = $state<TmdbDetails | null>(null);
	let providerList = $state<WatchProvider[]>([]);
	let loading = $state(true);
	let inLibrary = $state(false);
	let libraryBusy = $state(false);
	let watched = $state<WatchedEntry | null>(null);
	let watchedBusy = $state(false);
	let showSynopsis = $state(false);
	let connectionReviews = $state<{ uid: string; name: string; entry: WatchedEntry }[]>([]);
	let connState = $state<'idle' | 'loading' | 'loaded'>('idle');

	// Reviews de conexões são a consulta mais pesada do modal (mutuals +
	// N leituras + perfis) — só buscamos se a pessoa expandir a seção.
	async function loadConnectionReviews() {
		if (connState !== 'idle') return;
		connState = 'loading';
		const mutuals = await getMutuals().catch(() => [] as string[]);
		if (!mutuals.length) {
			connState = 'loaded';
			return;
		}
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
		connState = 'loaded';
	}

	const gids = $derived(detail ? detail.genres.map((g) => g.id) : genreIds);
	const yr = $derived(detail ? titleYear(detail) : year);

	function watchedStub(): WatchedEntry {
		return {
			tmdbId: movieId,
			mediaType,
			title,
			posterPath,
			watchedAt: Timestamp.now(),
			visibility: 'mutuals',
			source: 'app'
		};
	}

	const shownProviders = $derived(providers ?? providerList);

	$effect(() => {
		loading = true;
		void isInLibrary(mediaType, movieId)
			.then((v) => (inLibrary = v))
			.catch(() => {});
		void getWatched(mediaType, movieId)
			.then((w) => (watched = w))
			.catch(() => {});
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

	function metaYear(d: TmdbDetails): string {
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

	// Otimista: a entrada aparece na hora e a escrita vai em background.
	function markWatched() {
		if (watchedBusy) return;
		watchedBusy = true;
		watched = watchedStub();
		onwatched?.();
		void markWatchedTitle({
			tmdbId: movieId,
			mediaType,
			title,
			posterPath,
			genreIds: gids,
			year: yr,
			originalLanguage: detail?.original_language
		})
			.then(() => getWatched(mediaType, movieId))
			.then((w) => {
				watched = w ?? watched;
				inLibrary = false; // saiu de "Quero ver" para "Assistidos"
			})
			.catch(() => {
				watched = null;
				toast('Não foi possível marcar como assistido', 'error');
			})
			.finally(() => (watchedBusy = false));
	}

	// Otimista: as estrelas acendem na hora; em erro a nota anterior volta.
	function rate(rating: number) {
		if (!rating) return; // limpar nota: mantém assistido — edição completa no diário
		const previous = watched;
		watched = { ...(watched ?? watchedStub()), rating };
		onwatched?.();
		void review({
			tmdbId: movieId,
			mediaType,
			title,
			posterPath,
			genreIds: gids,
			year: yr,
			originalLanguage: detail?.original_language,
			rating
		}).catch(() => {
			watched = previous;
			toast('Não foi possível salvar a nota', 'error');
		});
	}
</script>

<div class="backdrop" onclick={onclose} role="presentation"></div>
<div class="modal" role="dialog" aria-modal="true" aria-label={title}>
	<button class="close" onclick={onclose} aria-label="Fechar">✕</button>
	<div class="modal-head">
		{#if posterPath}
			<img loading="lazy" decoding="async" src={posterUrl(posterPath, 'w500')} alt="" />
		{/if}
		<div class="head-info">
			<h3>{title}</h3>
			{#if detail}
				<p class="meta">
					{metaYear(detail)}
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
			{#if detail?.overview}
				<button
					class="synopsis-toggle"
					onclick={() => (showSynopsis = !showSynopsis)}
					aria-expanded={showSynopsis}
				>
					{showSynopsis ? 'Ocultar sinopse ▴' : 'Ver sinopse ▾'}
				</button>
			{/if}
			{#if shownProviders.length}
				<p class="where">Onde assistir:</p>
				<div class="providers">
					{#each shownProviders as p (p.providerId)}
						<span>
							<img loading="lazy" decoding="async" src={logoUrl(p.logoPath)} alt="" />
							{p.name}
						</span>
					{/each}
				</div>
			{/if}
		</div>
	</div>
	{#if showSynopsis && detail?.overview}
		<p class="synopsis">{detail.overview}</p>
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

	{#if connState === 'idle'}
		<button class="section-toggle" onclick={() => void loadConnectionReviews()}>
			O que suas conexões acharam ▾
		</button>
	{:else if connState === 'loading'}
		<p class="where">Carregando reviews de conexões…</p>
	{:else if connectionReviews.length}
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
		width: 7rem;
		aspect-ratio: 2 / 3;
		object-fit: cover;
		border-radius: 0.5rem;
		align-self: flex-start;
	}
	.head-info {
		flex: 1;
		min-width: 0;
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
	.section-toggle {
		border: none;
		background: none;
		padding: 0;
		margin-top: 0.75rem;
		font-size: 0.8rem;
		color: #8ab4f8;
		cursor: pointer;
	}
	.synopsis-toggle {
		border: none;
		background: none;
		padding: 0;
		font-size: 0.8rem;
		color: #8ab4f8;
		cursor: pointer;
	}
	.synopsis {
		font-size: 0.85rem;
		color: #ccc;
		line-height: 1.5;
		margin: 0.5rem 0 0;
	}
	.where {
		font-size: 0.8rem;
		color: #888;
		margin: 0.6rem 0 0.4rem;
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
