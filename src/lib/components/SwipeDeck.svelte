<script lang="ts">
	import SwipeCard from './SwipeCard.svelte';
	import type { TmdbTitle } from '#lib/tmdb/types';
	import type { SwipeDirection } from '#lib/types';

	let {
		deck = $bindable([]),
		onSwipe,
		onUndo,
		canUndo = false,
		onNeedMore,
		onInfo,
		onWatched
	}: {
		deck: TmdbTitle[];
		onSwipe: (title: TmdbTitle, direction: SwipeDirection) => void;
		// onSwipe do card recebe também o id para remover o card certo da pilha
		onUndo?: () => void;
		canUndo?: boolean;
		onNeedMore?: () => void;
		onInfo?: (title: TmdbTitle) => void;
		onWatched?: (title: TmdbTitle) => void;
	} = $props();

	function vibrate(ms = 15) {
		navigator.vibrate?.(ms);
	}

	function handleSwipe(direction: SwipeDirection, id: number) {
		const idx = deck.findIndex((t) => t.id === id);
		if (idx === -1) return; // card já saiu da pilha (ex.: botão clicado durante a animação)
		const [top] = deck.splice(idx, 1);
		deck = [...deck];
		vibrate();
		onSwipe(top, direction);
		if (deck.length < 5) onNeedMore?.();
	}

	function handleWatched(id: number) {
		const idx = deck.findIndex((t) => t.id === id);
		if (idx === -1) return;
		const [top] = deck.splice(idx, 1);
		deck = [...deck];
		vibrate();
		onWatched?.(top);
		if (deck.length < 5) onNeedMore?.();
	}
</script>

<div class="deck-wrap">
	<div class="deck">
		{#each deck.slice(0, 3) as title, i (title.id)}
			<SwipeCard
				{title}
				top={i === 0}
				depth={i}
				onSwipe={i === 0 ? (dir: SwipeDirection) => handleSwipe(dir, title.id) : undefined}
			/>
		{/each}
		{#if deck.length === 0}
			<div class="empty">
				<p>Fim da pilha por enquanto.</p>
				<button onclick={() => onNeedMore?.()}>Carregar mais títulos</button>
			</div>
		{/if}
	</div>

	<div class="secondary">
		<button
			class="chip"
			onclick={() => deck[0] && onInfo?.(deck[0])}
			disabled={!deck.length || !onInfo}
		>
			ⓘ Detalhes
		</button>
		<button
			class="chip"
			onclick={() => deck[0] && handleWatched(deck[0].id)}
			disabled={!deck.length || !onWatched}
		>
			✓ Já vi
		</button>
		<button class="chip" onclick={() => onUndo?.()} disabled={!canUndo}>
			↩ Desfazer
		</button>
	</div>

	<div class="actions">
		<button
			class="nope"
			onclick={() => deck[0] && handleSwipe('left', deck[0].id)}
			aria-label="Passo"
			disabled={!deck.length}
		>
			✕
		</button>
		<button
			class="super"
			onclick={() => deck[0] && handleSwipe('up', deck[0].id)}
			aria-label="Amo"
			disabled={!deck.length}
		>
			★
		</button>
		<button
			class="like"
			onclick={() => deck[0] && handleSwipe('right', deck[0].id)}
			aria-label="Quero"
			disabled={!deck.length}
		>
			♥
		</button>
	</div>
</div>

<style>
	.deck-wrap {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1rem;
	}
	.deck {
		position: relative;
		width: min(90vw, 22rem);
		aspect-ratio: 2 / 3;
	}
	.empty {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		gap: var(--space-4);
		text-align: center;
		border: 2px dashed var(--border);
		border-radius: var(--radius-lg);
		color: var(--text-muted);
	}
	.secondary {
		display: flex;
		gap: var(--space-2);
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		padding: var(--space-2) var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-full);
		background: var(--surface);
		color: var(--text-muted);
		font-size: var(--text-xs);
		cursor: pointer;
		min-height: 36px;
		transition:
			border-color 0.15s,
			color 0.15s;
	}
	.chip:hover:not(:disabled) {
		border-color: var(--border-strong);
		color: var(--text);
	}
	.chip:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.actions {
		display: flex;
		align-items: center;
		gap: var(--space-5);
		padding-bottom: var(--safe-bottom);
	}
	.actions button {
		width: 4rem;
		height: 4rem;
		border-radius: var(--radius-full);
		border: 2px solid var(--border-strong);
		background: var(--surface-2);
		color: var(--text);
		font-size: 1.6rem;
		cursor: pointer;
		transition:
			transform 0.1s,
			border-color 0.15s;
	}
	.actions button:active:not(:disabled) {
		transform: scale(0.92);
	}
	.actions button:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.actions .nope {
		color: var(--danger);
		border-color: var(--danger);
	}
	.actions .like {
		color: var(--success);
		border-color: var(--success);
	}
	.actions .super {
		color: var(--super);
		border-color: var(--super);
		width: 3rem;
		height: 3rem;
		font-size: 1.2rem;
	}
	.empty button {
		padding: 0.6rem 1.2rem;
		border-radius: var(--radius-md);
		border: none;
		background: var(--accent);
		color: #fff;
		cursor: pointer;
		min-height: 44px;
	}
</style>
