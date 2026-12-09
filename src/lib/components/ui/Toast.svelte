<script lang="ts">
	import { flip } from 'svelte/animate';
	import { fade, fly } from 'svelte/transition';
	import { dismiss, toasts } from '#lib/toast';
</script>

<div class="toasts" role="status" aria-live="polite">
	{#each $toasts as t (t.id)}
		<div
			class={['toast', t.variant]}
			animate:flip={{ duration: 150 }}
			in:fly={{ y: 16, duration: 200 }}
			out:fade={{ duration: 150 }}
		>
			{t.message}
			{#if t.action}
				<button
					class="action"
					onclick={() => {
						t.action!.onClick();
						dismiss(t.id);
					}}
				>
					{t.action.label}
				</button>
			{/if}
			<button class="dismiss" onclick={() => dismiss(t.id)} aria-label="Fechar">✕</button>
		</div>
	{/each}
</div>

<style>
	.toasts {
		position: fixed;
		left: 50%;
		transform: translateX(-50%);
		bottom: calc(var(--nav-height) + var(--safe-bottom) + var(--space-3));
		z-index: var(--z-toast);
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--space-2);
		width: min(92vw, 24rem);
		pointer-events: none;
	}
	.toast {
		position: relative;
		width: 100%;
		text-align: center;
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-md);
		background: var(--surface-3);
		border: 1px solid var(--border-strong);
		color: var(--text);
		font-size: var(--text-sm);
		box-shadow: var(--shadow-card);
	}
	.toast.success {
		border-color: var(--success);
	}
	.toast.error {
		border-color: var(--danger);
	}
	.toast .action {
		display: block;
		margin: var(--space-2) auto 0;
		padding: var(--space-1) var(--space-4);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-md);
		background: var(--surface-4, rgba(255, 255, 255, 0.08));
		color: var(--text);
		font-size: var(--text-sm);
		font-weight: 600;
		cursor: pointer;
		pointer-events: auto;
	}
	.toast .action:hover {
		background: rgba(255, 255, 255, 0.16);
	}
	.toast .dismiss {
		position: absolute;
		top: 0.3rem;
		right: 0.4rem;
		border: none;
		background: none;
		padding: 0.2rem;
		color: var(--text-muted, #999);
		font-size: 0.7rem;
		line-height: 1;
		cursor: pointer;
		pointer-events: auto;
	}
	.toast .dismiss:hover {
		color: var(--text);
	}
	@media (min-width: 48rem) {
		.toasts {
			bottom: var(--space-5);
		}
	}
</style>
