<script lang="ts">
	let {
		width = '100%',
		height = '1rem',
		circle = false,
		radius = ''
	}: {
		width?: string;
		height?: string;
		circle?: boolean;
		radius?: string;
	} = $props();
</script>

<div
	class="skeleton"
	style:width
	style:height={circle ? width : height}
	style:border-radius={circle ? 'var(--radius-full)' : radius || 'var(--radius-sm)'}
	aria-hidden="true"
></div>

<style>
	.skeleton {
		background: linear-gradient(100deg, var(--surface-2) 40%, var(--surface-3) 50%, var(--surface-2) 60%);
		background-size: 200% 100%;
		animation: shimmer 1.4s infinite linear;
	}
	@keyframes shimmer {
		to {
			background-position: -200% 0;
		}
	}
</style>
