<script lang="ts">
	/**
	 * Nota de 0,5 a 5 estrelas. Clicar numa estrela define a nota cheia;
	 * clicar de novo na mesma reduz para meia estrela. "Limpar" zera.
	 */
	let {
		value = 0,
		onRate,
		size = '1.6rem'
	}: {
		value?: number;
		onRate: (rating: number) => void;
		size?: string;
	} = $props();

	function rate(star: number) {
		onRate(value === star ? star - 0.5 : star);
	}
</script>

<div class="stars" style="--size:{size}">
	{#each [1, 2, 3, 4, 5] as star (star)}
		<button
			class="star"
			class:rated={value >= star - 0.5}
			onclick={() => rate(star)}
			aria-label="{star} estrelas"
		>
			<span class="glyph">
				<span class="empty">★</span>
				{#if value >= star}
					<span class="fill">★</span>
				{:else if value === star - 0.5}
					<span class="fill half">★</span>
				{/if}
			</span>
		</button>
	{/each}
	{#if value}
		<button class="clear" onclick={() => onRate(0)} aria-label="Limpar nota">✕</button>
	{/if}
</div>

<style>
	.stars {
		display: inline-flex;
		align-items: center;
		gap: 0.15rem;
	}
	.star {
		border: none;
		background: none;
		padding: 0;
		font-size: var(--size);
		cursor: pointer;
		line-height: 1;
	}
	.glyph {
		position: relative;
		display: inline-block;
	}
	.glyph .empty {
		color: #444;
	}
	.glyph .fill {
		position: absolute;
		inset: 0;
		color: #facc15;
	}
	.glyph .fill.half {
		clip-path: inset(0 50% 0 0);
	}
	.clear {
		border: none;
		background: none;
		color: #666;
		font-size: 0.9rem;
		cursor: pointer;
		margin-left: 0.4rem;
	}
</style>
