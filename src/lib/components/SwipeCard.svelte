<script lang="ts">
	import { posterUrl } from '#lib/tmdb/client';
	import type { TmdbTitle } from '#lib/tmdb/types';
	import type { SwipeDirection } from '#lib/types';

	let {
		title,
		top = false,
		depth = 0,
		onSwipe
	}: {
		title: TmdbTitle;
		top?: boolean;
		depth?: number;
		onSwipe?: (direction: SwipeDirection) => void;
	} = $props();

	let x = $state(0);
	let y = $state(0);
	let dragging = $state(false);
	let leaving = $state<SwipeDirection | null>(null);

	const rotation = $derived(x / 18);
	const THRESHOLD = 120;
	const VELOCITY_THRESHOLD = 0.5;

	let startX = 0;
	let startY = 0;
	let lastX = 0;
	let lastTime = 0;

	function displayTitle(t: TmdbTitle): string {
		return t.title ?? t.name ?? '';
	}

	function year(t: TmdbTitle): string {
		return (t.release_date ?? t.first_air_date ?? '').slice(0, 4);
	}

	function onPointerDown(e: PointerEvent) {
		if (!top || leaving) return;
		dragging = true;
		startX = e.clientX - x;
		startY = e.clientY - y;
		lastX = e.clientX;
		lastTime = e.timeStamp;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
	}

	function onPointerMove(e: PointerEvent) {
		if (!dragging) return;
		x = e.clientX - startX;
		y = e.clientY - startY;
		lastX = e.clientX;
		lastTime = e.timeStamp;
	}

	function onPointerUp(e: PointerEvent) {
		if (!dragging) return;
		dragging = false;
		const velocity = (e.clientX - lastX) / Math.max(e.timeStamp - lastTime, 1);
		if (y < -THRESHOLD && Math.abs(y) > Math.abs(x) * 1.2) fly('up');
		else if (x > THRESHOLD || velocity > VELOCITY_THRESHOLD) fly('right');
		else if (x < -THRESHOLD || velocity < -VELOCITY_THRESHOLD) fly('left');
		else {
			x = 0;
			y = 0;
		}
	}

	function fly(direction: SwipeDirection) {
		leaving = direction;
		if (direction === 'up') {
			y = -window.innerHeight * 1.2;
		} else {
			x = direction === 'right' ? window.innerWidth * 1.2 : -window.innerWidth * 1.2;
		}
		setTimeout(() => onSwipe?.(direction), 220);
	}
</script>

<div
	class="card"
	class:top
	class:dragging
	class:leaving={!!leaving}
	style="z-index: {10 - depth}; transform: {top
		? `translate(${x}px, ${y}px) rotate(${rotation}deg)`
		: 'scale(0.96) translateY(10px)'}"
	onpointerdown={onPointerDown}
	onpointermove={onPointerMove}
	onpointerup={onPointerUp}
	onpointercancel={onPointerUp}
	role={top ? 'button' : 'img'}
	aria-label={displayTitle(title)}
>
	{#if title.poster_path}
		<img src={posterUrl(title.poster_path, 'w500')} alt="" draggable="false" />
	{:else}
		<div class="no-poster">Sem pôster</div>
	{/if}

	<div class="overlay">
		<h2>{displayTitle(title)}</h2>
		<p class="meta">
			{year(title)}
			{#if title.vote_average}
				· ★ {title.vote_average.toFixed(1)}
			{/if}
		</p>
		{#if title.overview}
			<p class="overview">{title.overview}</p>
		{/if}
	</div>

	{#if top}
		<div class="stamp like" style="opacity: {Math.min(Math.max(x / THRESHOLD, 0), 1)}">QUERO</div>
		<div class="stamp nope" style="opacity: {Math.min(Math.max(-x / THRESHOLD, 0), 1)}">PASSO</div>
		<div
			class="stamp super"
			style="opacity: {Math.min(
				Math.max(-y / THRESHOLD, 0) * (Math.abs(y) > Math.abs(x) ? 1 : 0),
				1
			)}"
		>
			AMO
		</div>
	{/if}
</div>

<style>
	.card {
		position: absolute;
		inset: 0;
		border-radius: var(--radius-lg);
		overflow: hidden;
		background: var(--surface-2);
		box-shadow: var(--shadow-card);
		touch-action: none;
		user-select: none;
		transition: transform 0.22s ease-out;
	}
	.card.dragging {
		transition: none;
	}
	.card img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		pointer-events: none;
	}
	.no-poster {
		width: 100%;
		height: 100%;
		display: grid;
		place-items: center;
		color: var(--text-faint);
	}
	.overlay {
		position: absolute;
		inset: auto 0 0 0;
		padding: var(--space-4);
		background: linear-gradient(transparent, rgba(0, 0, 0, 0.92) 45%);
	}
	h2 {
		margin: 0;
		font-size: var(--text-xl);
	}
	.meta {
		margin: 0.15rem 0 0.4rem;
		color: #ccc;
		font-size: var(--text-sm);
	}
	.overview {
		margin: 0;
		font-size: var(--text-xs);
		color: #bbb;
		display: -webkit-box;
		line-clamp: 3;
		-webkit-line-clamp: 3;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.stamp {
		position: absolute;
		top: 1.5rem;
		padding: 0.3rem 0.8rem;
		border: 4px solid;
		border-radius: 0.5rem;
		font-size: 1.8rem;
		font-weight: 800;
		pointer-events: none;
	}
	.stamp.like {
		left: 1.2rem;
		color: var(--success);
		border-color: var(--success);
		transform: rotate(-15deg);
	}
	.stamp.nope {
		right: 1.2rem;
		color: var(--danger);
		border-color: var(--danger);
		transform: rotate(15deg);
	}
	.stamp.super {
		left: 50%;
		transform: translateX(-50%);
		color: var(--super);
		border-color: var(--super);
	}
</style>
