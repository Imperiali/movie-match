<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';

	let {
		label = '',
		error = '',
		value = $bindable(''),
		id,
		...rest
	}: {
		label?: string;
		error?: string;
		value?: string;
		id?: string;
	} & HTMLInputAttributes = $props();

	const inputId = $derived(id ?? `input-${Math.random().toString(36).slice(2, 9)}`);
</script>

<div class="field">
	{#if label}
		<label for={inputId}>{label}</label>
	{/if}
	<input id={inputId} class:error={!!error} bind:value {...rest} />
	{#if error}
		<p class="error-msg" role="alert">{error}</p>
	{/if}
</div>

<style>
	.field {
		margin-bottom: var(--space-4);
	}
	label {
		display: block;
		font-size: var(--text-sm);
		color: var(--text-muted);
		margin-bottom: var(--space-1);
	}
	input {
		display: block;
		width: 100%;
		padding: 0.7rem 0.8rem;
		border-radius: var(--radius-md);
		border: 1px solid var(--border-strong);
		background: var(--surface-2);
		color: var(--text);
		font-size: var(--text-base);
		min-height: 44px;
		transition: border-color 0.15s;
	}
	input::placeholder {
		color: var(--text-faint);
	}
	input:focus {
		outline: none;
		border-color: var(--accent);
	}
	input.error {
		border-color: var(--danger);
	}
	.error-msg {
		margin: var(--space-1) 0 0;
		font-size: var(--text-xs);
		color: var(--danger);
	}
</style>
