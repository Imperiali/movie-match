<script lang="ts">
	import { details, logoUrl, posterUrl } from '#lib/tmdb/client';
	import { auth } from '#lib/firebase/app';
	import {
		addMatchComment,
		confirmWatched,
		deleteMatchComment,
		getMyMatchRating,
		review,
		subscribeMatchComments,
		subscribeMatchRatings
	} from '#lib/firebase/watched';
	import StarRating from './StarRating.svelte';
	import type { TmdbDetails } from '#lib/tmdb/types';
	import type { MatchComment, MediaType, Member, RoomMatch } from '#lib/types';

	let {
		roomId,
		matches,
		members,
		mediaType
	}: {
		roomId: string;
		matches: RoomMatch[];
		members: (Member & { uid: string })[];
		mediaType: MediaType;
	} = $props();

	let selected = $state<RoomMatch | null>(null);
	let detail = $state<TmdbDetails | null>(null);
	let detailLoading = $state(false);
	let ratings = $state<Map<string, number>>(new Map());
	let comments = $state<(MatchComment & { id: string })[]>([]);
	let commentInput = $state('');
	let commentSpoiler = $state(false);
	let busy = $state(false);

	let unsubRatings: (() => void) | undefined;
	let unsubComments: (() => void) | undefined;

	const myUid = $derived(auth.currentUser?.uid ?? '');

	function nicknames(voterIds: string[]): string {
		return voterIds.map((uid) => members.find((m) => m.uid === uid)?.nickname ?? '?').join(' + ');
	}

	function confirmed(match: RoomMatch): boolean {
		return (match.watchedBy ?? []).includes(myUid);
	}

	async function open(match: RoomMatch) {
		selected = match;
		detail = null;
		ratings = new Map();
		comments = [];
		detailLoading = true;
		// Notas: a lista completa só abre após ratingsRevealed; a minha é sempre legível.
		unsubRatings = subscribeMatchRatings(roomId, match.movieId, (r) => (ratings = r));
		void getMyMatchRating(roomId, match.movieId).then((mine) => {
			if (mine !== null && !ratings.has(myUid)) {
				ratings = new Map([...ratings, [myUid, mine]]);
			}
		});
		unsubComments = subscribeMatchComments(roomId, match.movieId, (c) => (comments = c));
		try {
			detail = await details(mediaType, match.movieId);
		} finally {
			detailLoading = false;
		}
	}

	function close() {
		unsubRatings?.();
		unsubComments?.();
		unsubRatings = unsubComments = undefined;
		selected = null;
		detail = null;
	}

	async function confirm(match: RoomMatch) {
		if (busy) return;
		busy = true;
		try {
			await confirmWatched(roomId, match.movieId);
		} finally {
			busy = false;
		}
	}

	async function rate(match: RoomMatch, rating: number) {
		if (!rating) return;
		await review({
			tmdbId: match.movieId,
			mediaType,
			title: match.title,
			posterPath: match.posterPath,
			roomId,
			rating
		});
	}

	async function sendComment(match: RoomMatch) {
		const text = commentInput.trim();
		if (!text || busy) return;
		busy = true;
		try {
			const nickname = members.find((m) => m.uid === myUid)?.nickname;
			await addMatchComment(roomId, match.movieId, text, commentSpoiler, undefined, nickname);
			commentInput = '';
			commentSpoiler = false;
		} finally {
			busy = false;
		}
	}

	function year(d: TmdbDetails): string {
		return (d.release_date ?? d.first_air_date ?? '').slice(0, 4);
	}
</script>

<section class="matches">
	<h2>Matches ({matches.length})</h2>
	{#if matches.length === 0}
		<div class="empty">
			<span aria-hidden="true">🍿</span>
			<p>Nenhum match ainda</p>
			<p class="hint">Continuem dando swipe — o primeiro match aparece aqui.</p>
		</div>
	{:else}
		<ul>
			{#each matches as match (match.movieId)}
				<li class:watched={match.watched}>
					<button class="open" onclick={() => open(match)}>
						{#if match.posterPath}
							<img loading="lazy" decoding="async" src={posterUrl(match.posterPath, 'w185')} alt="" />
						{/if}
						<div class="info">
							<strong>{match.title}</strong>
							<span class="voters">{nicknames(match.voterIds)}</span>
							{#if match.providers.length}
								<span class="providers">
									{#each match.providers.slice(0, 4) as p (p.providerId)}
										<img loading="lazy" decoding="async" src={logoUrl(p.logoPath)} alt={p.name} title={p.name} />
									{/each}
								</span>
							{/if}
						</div>
					</button>
					{#if confirmed(match)}
						<span class="badge">✓ assistido</span>
					{:else}
						<button class="watch-btn" onclick={() => void confirm(match)} disabled={busy}>
							Assistido
						</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

{#if selected}
	<div class="backdrop" onclick={close} role="presentation"></div>
	<div class="modal" role="dialog" aria-modal="true" aria-label={selected.title}>
		<button class="close" onclick={close} aria-label="Fechar">✕</button>
		<div class="modal-head">
			{#if selected.posterPath}
				<img loading="lazy" decoding="async" src={posterUrl(selected.posterPath, 'w500')} alt="" />
			{/if}
			<div>
				<h3>{selected.title}</h3>
				{#if detail}
					<p class="meta">
						{year(detail)}
						{#if detail.runtime}· {detail.runtime} min{/if}
						{#if detail.number_of_seasons}· {detail.number_of_seasons} temp.{/if}
						{#if detail.vote_average}· ★ {detail.vote_average.toFixed(1)}{/if}
					</p>
					<p class="genres">{detail.genres.map((g) => g.name).join(', ')}</p>
				{:else if detailLoading}
					<p class="meta">Carregando…</p>
				{/if}
				<p class="voters">Match de: {nicknames(selected.voterIds)}</p>
				{#if (selected.watchedBy ?? []).length}
					<p class="confirmed">Assistido por: {nicknames(selected.watchedBy ?? [])}</p>
				{/if}
			</div>
		</div>
		{#if detail?.overview}
			<p class="synopsis">{detail.overview}</p>
		{/if}
		{#if selected.providers.length}
			<p class="where">Onde assistir:</p>
			<div class="providers big">
				{#each selected.providers as p (p.providerId)}
					<span><img loading="lazy" decoding="async" src={logoUrl(p.logoPath)} alt="" /> {p.name}</span>
				{/each}
			</div>
		{/if}

		{#if confirmed(selected)}
			<div class="rate-box">
				<p class="rate-label">Sua nota:</p>
				<StarRating
					value={ratings.get(myUid) ?? 0}
					onRate={(r: number) => void rate(selected!, r)}
				/>
				{#if selected.ratingsRevealed && ratings.size}
					<p class="revealed">
						{#each [...ratings.entries()] as [uid, rating] (uid)}
							<span>
								{uid === myUid ? 'Você' : (members.find((m) => m.uid === uid)?.nickname ?? '?')}
								★{rating}
							</span>
						{/each}
					</p>
				{/if}
			</div>

			<div class="comments">
				{#each comments as c (c.id)}
					<p class="comment">
						<strong>
							{c.uid === myUid
								? 'Você'
								: (c.nickname ?? members.find((m) => m.uid === c.uid)?.nickname ?? '?')}
						</strong>
						<span class:spoiler={c.spoiler}>{c.text}</span>
						{#if c.editedAt}<em class="edited">(editado)</em>{/if}
						{#if c.uid === myUid}
							<button
								class="del"
								onclick={() => void deleteMatchComment(roomId, selected!.movieId, c.id)}
							>
								✕
							</button>
						{/if}
					</p>
				{/each}
				<div class="comment-form">
					<input
						bind:value={commentInput}
						placeholder="O que acharam?"
						maxlength="500"
						onkeydown={(e) => e.key === 'Enter' && void sendComment(selected!)}
					/>
					<label><input type="checkbox" bind:checked={commentSpoiler} /> spoiler</label>
					<button onclick={() => void sendComment(selected!)}>→</button>
				</div>
			</div>
		{:else if (selected.watchedBy ?? []).length}
			<div class="blur-box">
				<p>Marque como assistido para ver as notas e os comentários.</p>
				<button class="watch-btn" onclick={() => void confirm(selected!)} disabled={busy}>
					Assistido
				</button>
			</div>
		{:else}
			<button class="watch-btn wide" onclick={() => void confirm(selected!)} disabled={busy}>
				Marcar como assistido
			</button>
		{/if}
	</div>
{/if}

<style>
	.matches {
		width: 100%;
		max-width: var(--content-max);
	}
	h2 {
		font-size: 1rem;
		margin-bottom: var(--space-3);
	}
	.empty {
		text-align: center;
		padding: var(--space-5) var(--space-4);
		border: 1px dashed var(--border);
		border-radius: var(--radius-lg);
		color: var(--text-muted);
	}
	.empty span {
		font-size: 2rem;
	}
	.empty p {
		margin: var(--space-2) 0 0;
		font-size: var(--text-sm);
	}
	.empty .hint {
		color: var(--text-faint);
		font-size: var(--text-xs);
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	li {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: 0.6rem;
		background: var(--surface-2);
		border-radius: var(--radius-lg);
	}
	li.watched {
		opacity: 0.55;
	}
	.open {
		flex: 1;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		background: none;
		border: none;
		padding: 0;
		color: inherit;
		text-align: left;
		cursor: pointer;
		width: auto;
	}
	.open > img {
		width: 3rem;
		border-radius: var(--radius-sm);
	}
	.info {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.voters {
		font-size: 0.75rem;
		color: var(--success);
	}
	.providers {
		display: flex;
		gap: var(--space-1);
		margin-top: 0.25rem;
	}
	.providers img {
		width: 1.4rem;
		border-radius: var(--radius-sm);
	}
	.badge {
		font-size: 0.7rem;
		color: var(--success);
	}
	.watch-btn {
		padding: 0.4rem 0.7rem;
		border: 1px solid var(--success);
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--success);
		font-size: 0.75rem;
		cursor: pointer;
		width: auto;
	}
	.watch-btn.wide {
		width: 100%;
		margin-top: 1rem;
	}
	.watch-btn:disabled {
		opacity: 0.5;
	}
	.confirmed {
		font-size: 0.75rem;
		color: var(--text-faint);
		margin: 0.3rem 0 0;
	}
	.backdrop {
		position: fixed;
		inset: 0;
		background: rgba(0, 0, 0, 0.7);
		z-index: 20;
	}
	.modal {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		width: 100%;
		max-width: var(--content-max);
		margin: 0 auto;
		max-height: 85dvh;
		overflow-y: auto;
		background: var(--surface-2);
		border: 1px solid var(--border);
		border-bottom: none;
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		padding: var(--space-5) var(--space-4) calc(var(--space-5) + var(--safe-bottom));
		box-shadow: var(--shadow-sheet);
		z-index: 21;
	}
	@media (min-width: 48rem) {
		.modal {
			top: 50%;
			bottom: auto;
			left: 50%;
			right: auto;
			transform: translate(-50%, -50%);
			width: min(92vw, 26rem);
			border: 1px solid var(--border);
			border-radius: var(--radius-lg);
			padding: var(--space-5);
		}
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
		color: var(--text);
		cursor: pointer;
	}
	.modal-head {
		display: flex;
		gap: var(--space-4);
		margin-bottom: 1rem;
	}
	.modal-head > img {
		width: 6rem;
		border-radius: var(--radius-md);
		align-self: flex-start;
	}
	h3 {
		margin: 0 0 0.3rem;
	}
	.meta {
		font-size: 0.8rem;
		color: var(--text-muted);
		margin: 0;
	}
	.genres {
		font-size: 0.8rem;
		color: var(--text-faint);
		margin: 0.2rem 0;
	}
	.synopsis {
		font-size: 0.85rem;
		color: var(--text-muted);
		line-height: 1.5;
	}
	.where {
		font-size: 0.8rem;
		color: var(--text-faint);
		margin: 0.75rem 0 0.4rem;
	}
	.providers.big {
		flex-wrap: wrap;
		gap: var(--space-2);
	}
	.providers.big span {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: 0.75rem;
		color: var(--text-muted);
		background: var(--surface-3);
		padding: 0.25rem 0.5rem;
		border-radius: var(--radius-sm);
	}
	.providers.big img {
		width: 1.2rem;
	}
	.rate-box {
		margin-top: 1rem;
		padding: 0.7rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
	}
	.rate-label {
		font-size: 0.75rem;
		color: var(--text-faint);
		margin: 0 0 0.3rem;
	}
	.revealed {
		display: flex;
		gap: var(--space-4);
		font-size: 0.8rem;
		color: #facc15;
		margin: 0.5rem 0 0;
	}
	.comments {
		margin-top: 1rem;
	}
	.comment {
		font-size: 0.8rem;
		color: var(--text-muted);
		margin: 0.4rem 0;
	}
	.comment strong {
		color: var(--text);
		margin-right: 0.3rem;
	}
	.spoiler {
		filter: blur(4px);
		cursor: pointer;
	}
	.spoiler:hover {
		filter: none;
	}
	.edited {
		color: var(--text-faint);
		font-size: 0.7rem;
	}
	.del {
		border: none;
		background: none;
		color: var(--text-faint);
		font-size: 0.7rem;
		cursor: pointer;
	}
	.comment-form {
		display: flex;
		gap: var(--space-2);
		align-items: center;
		margin-top: 0.6rem;
	}
	.comment-form input:not([type='checkbox']) {
		flex: 1;
		padding: 0.45rem;
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--bg);
		color: var(--text);
		font-size: 0.8rem;
	}
	.comment-form label {
		font-size: 0.7rem;
		color: var(--text-faint);
		display: flex;
		align-items: center;
		gap: var(--space-1);
	}
	.comment-form button {
		padding: 0.45rem 0.7rem;
		border: none;
		border-radius: var(--radius-sm);
		background: var(--accent);
		color: #fff;
		cursor: pointer;
	}
	.blur-box {
		margin-top: 1rem;
		padding: 0.8rem;
		border: 1px dashed var(--border-strong);
		border-radius: var(--radius-md);
		text-align: center;
	}
	.blur-box p {
		font-size: 0.8rem;
		color: var(--text-faint);
		margin: 0 0 0.6rem;
	}
</style>
