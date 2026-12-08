<script lang="ts">
	import { logoUrl, posterUrl } from '#lib/tmdb/client';
	import type { Member, RoomMatch } from '#lib/types';

	let {
		matches,
		members,
		onMarkWatched
	}: {
		matches: RoomMatch[];
		members: (Member & { uid: string })[];
		onMarkWatched?: (movieId: number) => void;
	} = $props();

	function nicknames(voterIds: string[]): string {
		return voterIds.map((uid) => members.find((m) => m.uid === uid)?.nickname ?? '?').join(' + ');
	}
</script>

<section class="matches">
	<h2>Matches ({matches.length})</h2>
	{#if matches.length === 0}
		<p class="empty">Nenhum match ainda. Continuem dando swipe!</p>
	{:else}
		<ul>
			{#each matches as match (match.movieId)}
				<li class:watched={match.watched}>
					{#if match.posterPath}
						<img src={posterUrl(match.posterPath, 'w185')} alt="" />
					{/if}
					<div class="info">
						<strong>{match.title}</strong>
						<span class="voters">{nicknames(match.voterIds)}</span>
						{#if match.providers.length}
							<span class="providers">
								{#each match.providers.slice(0, 4) as p (p.providerId)}
									<img src={logoUrl(p.logoPath)} alt={p.name} title={p.name} />
								{/each}
							</span>
						{/if}
					</div>
					{#if match.watched}
						<span class="badge">assistido</span>
					{:else}
						<button onclick={() => onMarkWatched?.(match.movieId)}>Assistido</button>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.matches {
		width: 100%;
		max-width: 28rem;
	}
	h2 {
		font-size: 1rem;
		margin-bottom: 0.75rem;
	}
	.empty {
		color: #777;
		font-size: 0.9rem;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 0.6rem;
	}
	li {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.6rem;
		background: #1c1c1c;
		border-radius: 0.75rem;
	}
	li.watched {
		opacity: 0.55;
	}
	li > img {
		width: 3rem;
		border-radius: 0.35rem;
	}
	.info {
		flex: 1;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}
	.voters {
		font-size: 0.75rem;
		color: #4ade80;
	}
	.providers {
		display: flex;
		gap: 0.3rem;
		margin-top: 0.25rem;
	}
	.providers img {
		width: 1.4rem;
		border-radius: 0.25rem;
	}
	.badge {
		font-size: 0.7rem;
		color: #888;
	}
	button {
		padding: 0.4rem 0.7rem;
		border: 1px solid #4ade80;
		border-radius: 0.5rem;
		background: transparent;
		color: #4ade80;
		font-size: 0.75rem;
		cursor: pointer;
	}
</style>
