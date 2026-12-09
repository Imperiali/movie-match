<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		variant = 'accent',
		children
	}: {
		variant?: 'accent' | 'muted' | 'success' | 'danger';
		children?: Snippet;
	} = $props();
</script>

<span class={['badge', variant]}>{@render children?.()}</span>

<style>
	.badge {
		display: inline-flex;
		align-items: center;
		gap: var(--space-1);
		font-size: var(--text-xs);
		font-weight: 700;
		border-radius: var(--radius-full);
		padding: 0.15rem 0.5rem;
		white-space: nowrap;
	}
	.accent {
		background: var(--accent);
		color: #fff;
	}
	.muted {
		border: 1px solid var(--border-strong);
		color: var(--text-muted);
	}
	.success {
		background: rgba(74, 222, 128, 0.15);
		color: var(--success);
	}
	.danger {
		background: rgba(248, 113, 113, 0.15);
		color: var(--danger);
	}
</style>
