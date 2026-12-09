<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { HTMLButtonAttributes } from 'svelte/elements';

	let {
		variant = 'primary',
		size = 'md',
		full = false,
		children,
		...rest
	}: {
		variant?: 'primary' | 'ghost' | 'danger' | 'icon';
		size?: 'sm' | 'md' | 'lg';
		full?: boolean;
		children?: Snippet;
	} & HTMLButtonAttributes = $props();
</script>

<button class={['btn', variant, size]} class:full {...rest}>
	{@render children?.()}
</button>

<style>
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-2);
		border: 1px solid transparent;
		border-radius: var(--radius-md);
		font-weight: 600;
		cursor: pointer;
		transition:
			background 0.15s,
			border-color 0.15s,
			opacity 0.15s,
			transform 0.1s;
	}
	.btn:active:not(:disabled) {
		transform: scale(0.97);
	}
	.btn:disabled {
		opacity: 0.45;
		cursor: default;
	}
	.full {
		width: 100%;
	}

	.md {
		padding: 0.7rem 1.1rem;
		font-size: var(--text-base);
		min-height: 44px;
	}
	.sm {
		padding: 0.35rem 0.7rem;
		font-size: var(--text-sm);
		min-height: 36px;
	}
	.lg {
		padding: 0.85rem 1.4rem;
		font-size: var(--text-lg);
		min-height: 48px;
	}

	.primary {
		background: var(--accent);
		color: #fff;
	}
	.primary:hover:not(:disabled) {
		background: var(--accent-hover);
	}

	.ghost {
		background: transparent;
		border-color: var(--border-strong);
		color: var(--text);
	}
	.ghost:hover:not(:disabled) {
		border-color: var(--text-muted);
		background: var(--surface-2);
	}

	.danger {
		background: transparent;
		border-color: var(--accent);
		color: var(--accent);
	}
	.danger:hover:not(:disabled) {
		background: var(--accent-soft);
	}

	.icon {
		background: var(--surface-2);
		border-color: var(--border-strong);
		color: var(--text);
		padding: 0;
		border-radius: var(--radius-full);
	}
	.icon.md {
		width: 44px;
		height: 44px;
		font-size: 1.15rem;
	}
	.icon.sm {
		width: 36px;
		height: 36px;
		font-size: 1rem;
	}
	.icon.lg {
		width: 56px;
		height: 56px;
		font-size: 1.5rem;
	}
	.icon:hover:not(:disabled) {
		background: var(--surface-3);
	}
</style>
