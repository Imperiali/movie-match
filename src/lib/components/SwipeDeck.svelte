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

	function handleSwipe(direction: SwipeDirection, id: number) {
		const idx = deck.findIndex((t) => t.id === id);
		if (idx === -1) return; // card já saiu da pilha (ex.: botão clicado durante a animação)
		const [top] = deck.splice(idx, 1);
		deck = [...deck];
		onSwipe(top, direction);
		if (deck.length < 5) onNeedMore?.();
	}

	function handleWatched(id: number) {
		const idx = deck.findIndex((t) => t.id === id);
		if (idx === -1) return;
		const [top] = deck.splice(idx, 1);
		deck = [...deck];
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

	<div class="actions">
		<button
			class="nope"
			onclick={() => deck[0] && handleSwipe('left', deck[0].id)}
			aria-label="Passo"
			disabled={!deck.length}
		>
			✕
		</button>
		<button class="undo" onclick={() => onUndo?.()} aria-label="Desfazer" disabled={!canUndo}>
			↩
		</button>
		<button
			class="info"
			onclick={() => deck[0] && onInfo?.(deck[0])}
			aria-label="Detalhes"
			disabled={!deck.length || !onInfo}
		>
			ⓘ
		</button>
		<button
			class="seen"
			onclick={() => deck[0] && handleWatched(deck[0].id)}
			aria-label="Já vi"
			disabled={!deck.length || !onWatched}
			title="Já vi"
		>
			✓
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
		gap: 1rem;
		text-align: center;
		border: 2px dashed #333;
		border-radius: 1rem;
		color: #888;
	}
	.actions {
		display: flex;
		gap: 1.5rem;
	}
	.actions button {
		width: 3.5rem;
		height: 3.5rem;
		border-radius: 50%;
		border: 2px solid #444;
		background: #1c1c1c;
		color: #eee;
		font-size: 1.4rem;
		cursor: pointer;
	}
	.actions button:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.actions .nope {
		color: #f87171;
		border-color: #f87171;
	}
	.actions .like {
		color: #4ade80;
		border-color: #4ade80;
	}
	.actions .info {
		color: #9ca3af;
		border-color: #9ca3af;
		width: 2.8rem;
		height: 2.8rem;
		font-size: 1.1rem;
	}
	.actions .super {
		color: #60a5fa;
		border-color: #60a5fa;
		width: 2.8rem;
		height: 2.8rem;
		font-size: 1.1rem;
	}
	.actions .seen {
		color: #f9a8d4;
		border-color: #f9a8d4;
		width: 2.8rem;
		height: 2.8rem;
		font-size: 1.1rem;
	}
	.empty button {
		padding: 0.6rem 1.2rem;
		border-radius: 0.5rem;
		border: none;
		background: #e50914;
		color: #fff;
		cursor: pointer;
	}
</style>
