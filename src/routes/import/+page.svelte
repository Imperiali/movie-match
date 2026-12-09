<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import { user } from '#lib/firebase/auth';
	import { goto } from '$app/navigation';
	import {
		applyImport,
		clearCheckpoint,
		finishImportRecord,
		loadCheckpoint,
		matchItems,
		saveCheckpoint,
		startImportRecord,
		undoImport,
		IMPORT_CAP,
		type MatchedItem
	} from '#lib/firebase/imports';
	import { parseImdb, parseLetterboxd, readImportFile, type ImportedItem } from '#lib/import/parse';
	import { posterUrl, titleYear } from '#lib/tmdb/client';
	import type { TmdbTitle } from '#lib/tmdb/types';

	type Step = 'source' | 'file' | 'matching' | 'review' | 'options' | 'applying' | 'done';
	type Source = 'letterboxd' | 'imdb';

	let step = $state<Step>('source');
	let source = $state<Source>('letterboxd');
	let items = $state<ImportedItem[]>([]);
	let matched = $state<MatchedItem[]>([]);
	let progress = $state({ done: 0, total: 0 });
	let importRatings = $state(true);
	let importReviews = $state(true);
	let importWatchlist = $state(false);
	let importId = $state('');
	let summary = $state<{ watched: number; watchlist: number } | null>(null);
	let checkpoint = $state<{ pendingKeys: string[] } | null>(null);
	let error = $state('');
	let lastMatched = $state<MatchedItem[]>([]);
	let undoing = $state(false);

	const isGoogle = $derived(!!$user && !$user.isAnonymous);
	const needsReview = $derived(matched.filter((m) => m.status === 'review'));
	const auto = $derived(matched.filter((m) => m.status === 'auto'));
	const unmatched = $derived(matched.filter((m) => m.status === 'unmatched'));

	onMount(async () => {
		const cp = await loadCheckpoint().catch(() => null);
		if (cp) checkpoint = cp;
	});

	function pickSource(s: Source) {
		source = s;
		step = 'file';
	}

	async function onFile(e: Event) {
		const file = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!file) return;
		error = '';
		try {
			if (source === 'letterboxd') {
				const files = await readImportFile(file);
				items = parseLetterboxd(files);
			} else {
				items = parseImdb(await file.text(), file.name.toLowerCase().includes('watchlist'));
			}
			if (!items.length) {
				error = 'Nenhum título encontrado no arquivo. Confira se é o CSV/ZIP certo.';
				return;
			}
			step = 'matching';
			matched = await matchItems(items, (done, total) => (progress = { done, total }));
			step = needsReview.length ? 'review' : 'options';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Falha ao ler o arquivo';
		}
	}

	function chooseCandidate(m: MatchedItem, candidate: TmdbTitle | null) {
		m.tmdb = candidate ?? undefined;
		m.status = candidate ? 'auto' : 'unmatched';
		matched = [...matched];
	}

	async function runImport() {
		step = 'applying';
		error = '';
		try {
			importId = await startImportRecord(source, matched.length);
			saveCheckpoint({
				importId,
				source,
				pendingKeys: matched.map((m) => m.item.key)
			});
			const counts = await applyImport(
				matched,
				{ importRatings, importReviews, importWatchlist, source, importId },
				(done, total) => (progress = { done, total })
			);
			await finishImportRecord(importId, counts);
			await clearCheckpoint();
			summary = counts;
			lastMatched = matched;
			step = 'done';
		} catch (err) {
			error = err instanceof Error ? err.message : 'Falha ao gravar a importação';
			step = 'options';
		}
	}

	async function undo() {
		if (undoing || !importId) return;
		undoing = true;
		await undoImport(importId, lastMatched, importRatings);
		summary = null;
		step = 'source';
	}
</script>

<svelte:head>
	<title>Importar histórico — Movie Match</title>
</svelte:head>

<main>
	<h1>Importar histórico</h1>

	{#if !$user}
		<p class="muted">Carregando…</p>
	{:else if !isGoogle}
		<div class="cta">
			<p>
				A importação exige uma conta permanente (o volume de escrita é alto e contas anônimas
				podem se perder).
			</p>
			<button onclick={() => void goto(resolve('/login?next=/import'))}>Entrar</button>
		</div>
	{:else}
		{#if checkpoint && step === 'source'}
			<div class="cta">
				<p>Há uma importação interrompida ({checkpoint.pendingKeys.length} títulos pendentes).</p>
				<button onclick={() => (checkpoint = null)}>Entendi</button>
			</div>
		{/if}

		{#if step === 'source'}
			<p class="muted">Escolha a fonte do seu histórico.</p>
			<div class="sources">
				<button class="source" onclick={() => pickSource('letterboxd')}>
					<strong>Letterboxd</strong>
					<span>ZIP exportado em Settings → Import &amp; Export. Só filmes.</span>
				</button>
				<button class="source" onclick={() => pickSource('imdb')}>
					<strong>IMDb</strong>
					<span>CSV de "Your ratings" ou watchlist. Filmes e séries, ID exato.</span>
				</button>
			</div>
		{:else if step === 'file'}
			<p class="muted">
				{source === 'letterboxd'
					? 'Envie o ZIP exportado do Letterboxd (ou um .csv dele).'
					: 'Envie o CSV exportado do IMDb (ratings ou watchlist).'}
			</p>
			<input
				type="file"
				accept={source === 'letterboxd' ? '.zip,.csv' : '.csv'}
				onchange={onFile}
			/>
			<button class="link" onclick={() => (step = 'source')}>← voltar</button>
		{:else if step === 'matching'}
			<p class="muted">Casando títulos com o TMDB…</p>
			<progress value={progress.done} max={progress.total || 1}></progress>
			<p class="muted">{progress.done} / {progress.total}</p>
		{:else if step === 'review'}
			<p class="muted">
				{auto.length} encontrados · {needsReview.length} precisam de confirmação ·
				{unmatched.length} não encontrados
			</p>
			<ul class="review">
				{#each needsReview as m (m.item.key)}
					<li>
						<strong>{m.item.title}</strong>
						{#if m.item.year}<span class="muted">({m.item.year})</span>{/if}
						<div class="cands">
							{#each m.candidates ?? [] as c (c.id)}
								<button class="cand" onclick={() => chooseCandidate(m, c)}>
									{#if c.poster_path}<img loading="lazy" decoding="async" src={posterUrl(c.poster_path, 'w185')} alt="" />{/if}
									<span>{c.title ?? c.name} ({titleYear(c) ?? '?'})</span>
								</button>
							{/each}
							<button class="cand skip" onclick={() => chooseCandidate(m, null)}>Pular</button>
						</div>
					</li>
				{/each}
			</ul>
			<button class="go" onclick={() => (step = 'options')}>Continuar</button>
		{:else if step === 'options'}
			<p class="muted">
				{auto.length} títulos prontos para importar{matched.length > IMPORT_CAP
					? ` (teto de ${IMPORT_CAP} por dia)`
					: ''}.
			</p>
			<label class="opt">
				<input type="checkbox" bind:checked={importRatings} /> Importar notas
			</label>
			<label class="opt">
				<input type="checkbox" bind:checked={importReviews} />
				Importar reviews (sempre como privadas)
			</label>
			<label class="opt">
				<input type="checkbox" bind:checked={importWatchlist} />
				Importar watchlist para "Quero ver" (entra na interseção das duplas)
			</label>
			{#if error}<p class="error">{error}</p>{/if}
			<button class="go" onclick={() => void runImport()}>Importar {auto.length} títulos</button>
		{:else if step === 'applying'}
			<p class="muted">Gravando no seu diário…</p>
			<progress value={progress.done} max={progress.total || 1}></progress>
			<p class="muted">{progress.done} / {progress.total}</p>
		{:else if step === 'done' && summary}
			<h2>Pronto!</h2>
			<p class="muted">
				{summary.watched} assistidos importados{summary.watchlist
					? `, ${summary.watchlist} na watchlist`
					: ''}.
			</p>
			<div class="actions">
				<a class="go" href={resolve('/me')}>Ver meu perfil</a>
				<button class="link" onclick={() => void undo()} disabled={undoing}>
					{undoing ? 'Desfazendo…' : 'Desfazer importação'}
				</button>
			</div>
		{/if}
	{/if}
</main>

<style>
	main {
		max-width: 30rem;
		margin: 0 auto;
		padding: 1rem;
		font-family: system-ui, sans-serif;
		color: #eee;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	h1 {
		font-size: 1.3rem;
	}
	h2 {
		font-size: 1.1rem;
		margin: 0;
	}
	.muted {
		color: #777;
		font-size: 0.85rem;
	}
	.sources {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}
	.source {
		text-align: left;
		padding: 1rem;
		border: 1px solid #333;
		border-radius: 0.75rem;
		background: #1c1c1c;
		color: #eee;
		cursor: pointer;
		display: flex;
		flex-direction: column;
		gap: 0.3rem;
	}
	.source span {
		font-size: 0.8rem;
		color: #888;
	}
	.source:hover {
		border-color: #e50914;
	}
	input[type='file'] {
		color: #ccc;
	}
	progress {
		width: 100%;
		height: 0.6rem;
	}
	.review {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 1rem;
	}
	.cands {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.cand {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 0.25rem;
		width: 5.5rem;
		border: 1px solid #333;
		border-radius: 0.5rem;
		background: #1c1c1c;
		color: #ccc;
		font-size: 0.65rem;
		cursor: pointer;
		padding: 0.3rem;
	}
	.cand img {
		width: 100%;
		border-radius: 0.3rem;
	}
	.cand.skip {
		justify-content: center;
		color: #888;
	}
	.opt {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
		color: #ccc;
	}
	.go {
		padding: 0.7rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
		text-align: center;
		text-decoration: none;
	}
	.link {
		border: none;
		background: none;
		color: #999;
		cursor: pointer;
		font-size: 0.85rem;
	}
	.cta {
		background: linear-gradient(135deg, rgba(229, 9, 20, 0.12), transparent 60%);
		border: 1px solid #3a2023;
		border-radius: 0.75rem;
		padding: 1rem;
	}
	.cta p {
		color: #aaa;
		font-size: 0.85rem;
		margin: 0 0 0.75rem;
	}
	.cta button {
		padding: 0.6rem;
		border: none;
		border-radius: 0.5rem;
		background: #fff;
		color: #333;
		font-weight: 600;
		cursor: pointer;
	}
	.actions {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.error {
		color: #f87171;
		font-size: 0.85rem;
		margin: 0;
	}
</style>
