<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		open = false,
		title = '',
		onclose,
		children
	}: {
		open?: boolean;
		title?: string;
		onclose?: () => void;
		children?: Snippet;
	} = $props();

	function onKeydown(e: KeyboardEvent) {
		if (e.key === 'Escape') onclose?.();
	}
</script>

<svelte:window onkeydown={open ? onKeydown : undefined} />

{#if open}
	<button class="backdrop" aria-label="Fechar" onclick={() => onclose?.()}></button>
	<div class="sheet" role="dialog" aria-modal="true" aria-label={title || undefined}>
		<div class="handle" aria-hidden="true"></div>
		{#if title}
			<header>
				<h2>{title}</h2>
				<button class="close" onclick={() => onclose?.()} aria-label="Fechar">✕</button>
			</header>
		{/if}
		<div class="content">
			{@render children?.()}
		</div>
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		inset: 0;
		z-index: var(--z-sheet);
		background: rgba(0, 0, 0, 0.6);
		border: none;
		cursor: default;
		animation: fade 0.15s ease-out;
	}
	.sheet {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: calc(var(--z-sheet) + 1);
		max-width: var(--content-max);
		margin: 0 auto;
		max-height: 85dvh;
		overflow-y: auto;
		background: var(--surface);
		border: 1px solid var(--border);
		border-bottom: none;
		border-radius: var(--radius-lg) var(--radius-lg) 0 0;
		padding: var(--space-2) var(--space-4) calc(var(--space-5) + var(--safe-bottom));
		box-shadow: var(--shadow-sheet);
		animation: slide-up 0.2s ease-out;
	}
	.handle {
		width: 2.5rem;
		height: 4px;
		border-radius: var(--radius-full);
		background: var(--border-strong);
		margin: var(--space-2) auto;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-bottom: var(--space-3);
	}
	h2 {
		margin: 0;
		font-size: var(--text-lg);
	}
	.close {
		border: none;
		background: var(--surface-2);
		color: var(--text-muted);
		width: 32px;
		height: 32px;
		border-radius: var(--radius-full);
		cursor: pointer;
	}
	.close:hover {
		color: var(--text);
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
	@keyframes slide-up {
		from {
			transform: translateY(30%);
			opacity: 0;
		}
	}
</style>
