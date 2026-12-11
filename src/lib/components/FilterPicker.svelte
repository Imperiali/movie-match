<script lang="ts">
	import type { TmdbGenre, TmdbWatchProvider } from '#lib/tmdb/types';

	let {
		genreList,
		providerList,
		genres = $bindable<number[]>([]),
		providers = $bindable<number[]>([]),
		minYear = $bindable(''),
		minRating = $bindable('')
	}: {
		genreList: TmdbGenre[];
		providerList: TmdbWatchProvider[];
		genres?: number[];
		providers?: number[];
		minYear?: string;
		minRating?: string;
	} = $props();

	function toggle(list: number[], id: number): number[] {
		return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
	}
</script>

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
	<p class="filter-label">
		Gêneros <span class="filter-hint">
			· qualquer um dos marcados; quem tiver mais aparece antes
		</span>
	</p>
	<div class="chips">
		{#each genreList as g (g.id)}
			<button
				class="chip"
				class:active={genres.includes(g.id)}
				onclick={() => (genres = toggle(genres, g.id))}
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
				class:active={providers.includes(p.provider_id)}
				onclick={() => (providers = toggle(providers, p.provider_id))}
			>
				{p.provider_name}
			</button>
		{/each}
	</div>
{/if}

<style>
	.filter-row {
		display: flex;
		gap: 0.75rem;
	}
	.filter-row label {
		flex: 1;
		display: block;
		font-size: 0.9rem;
	}
	.filter-row input {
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
	.filter-label {
		font-size: 0.85rem;
		color: #aaa;
		margin: 0.75rem 0 0.4rem;
	}
	.filter-hint {
		color: #777;
		font-size: 0.75rem;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.chip {
		padding: 0.35rem 0.7rem;
		border: 1px solid #444;
		border-radius: 2rem;
		background: #1c1c1c;
		color: #ccc;
		font-size: 0.8rem;
		cursor: pointer;
	}
	.chip.active {
		background: #e50914;
		border-color: #e50914;
		color: #fff;
	}
</style>
