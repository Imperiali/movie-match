<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import { onMount } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';
	import {
		finishRoom,
		getRoom,
		isExpired,
		subscribeRoom,
		touchLastSeenMatches
	} from '#lib/firebase/rooms';
	import {
		getMySwipes,
		leaveRoom,
		recordSwipe,
		createOverlapMatch,
		subscribeMatches,
		subscribeMembers,
		subscribeSuperLikes,
		touchMember,
		undoSwipe
	} from '#lib/firebase/votes';
	import { auth, db } from '#lib/firebase/app';
	import { syncDuoLike } from '#lib/firebase/duos';
	import { inviteToCrew, leaveCrew, seedCrewMatches, syncCrewLike } from '#lib/firebase/crews';
	import { getMutuals } from '#lib/firebase/follows';
	import { getProfiles } from '#lib/firebase/profile';
	import { markWatchedTitle, removeWatched } from '#lib/firebase/watched';
	import { duoSuggestions, getTaste, votedInRoom, type DuoSuggestion } from '#lib/duo-suggest';
	import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
	import { goto } from '$app/navigation';
	import { details, discover, genres, posterUrl, titleYear } from '#lib/tmdb/client';
	import { meanAffinity } from '#lib/taste';
	import type { TmdbTitle } from '#lib/tmdb/types';
	import type { Member, Room, RoomMatch, Swipe, SwipeDirection, TasteProfile } from '#lib/types';
	import SwipeDeck from '#lib/components/SwipeDeck.svelte';
	import MatchList from '#lib/components/MatchList.svelte';
	import RoomSettings from '#lib/components/RoomSettings.svelte';
	import TitleModal from '#lib/components/TitleModal.svelte';
	import { toast } from '#lib/toast';

	const roomId = page.params.roomId ?? '';

	let room = $state<Room | null>(null);
	let members = $state<(Member & { uid: string })[]>([]);
	let matches = $state<RoomMatch[]>([]);
	let superLikes = $state<(Swipe & { swipeId: string })[]>([]);
	let deck = $state<TmdbTitle[]>([]);
	let loading = $state(true);
	let loadingMore = $state(false);
	let notFound = $state(false);

	let lastSwipe = $state<{ movieId: number; direction: SwipeDirection; title: TmdbTitle } | null>(
		null
	);
	// Último "Já vi" desfazível: volta à pilha e a entrada sai do diário.
	let lastWatched = $state<{ title: TmdbTitle; wasKnown: boolean } | null>(null);

	let nextPage = 1;
	let nextReleasePage = 1;
	// Incrementa a cada reset da pilha para descartar buscas em andamento com filtros antigos
	let deckGeneration = 0;
	const swiped = new SvelteMap<number, { direction: SwipeDirection; createdAtMillis: number }>();
	// Traços dos membros (ordenam o deck) e assistidos do usuário (saem do deck).
	const memberTastes = new SvelteMap<string, TasteProfile | null>();
	const watchedIds = new SvelteMap<number, boolean>();
	// Sala duo: títulos na biblioteca de qualquer um sobem no deck sem
	// revelar quem curtiu (minha biblioteca + tally da sala = sinais públicos).
	const duoBoostIds = new SvelteMap<number, boolean>();

	function isEligible(id: number): boolean {
		if (watchedIds.has(id)) return false;
		const swipe = swiped.get(id);
		if (!swipe) return true;
		if (room?.mode === 'continuous' && swipe.direction === 'left') {
			const cutoff = Date.now() - (room.recycleAfterDays ?? 30) * 86_400_000;
			return swipe.createdAtMillis < cutoff; // reciclável: volta à pilha
		}
		return false;
	}

	/** Gêneros que vão para a busca: marcar todos equivale a não filtrar. */
	async function effectiveGenres(r: Room): Promise<number[]> {
		const selected = r.filters.genres ?? [];
		if (!selected.length) return [];
		const all = await genres(r.mediaType)
			.then((g) => g.genres)
			.catch(() => []);
		return all.length && all.every((g) => selected.includes(g.id)) ? [] : selected;
	}

	// A busca é OU entre gêneros; aqui quem cobre mais gêneros escolhidos sobe.
	function genreMatchBonus(title: TmdbTitle, selected: Set<number>): number {
		if (!selected.size) return 0;
		const hits = (title.genre_ids ?? []).filter((g) => selected.has(g)).length;
		return 0.5 * Math.min(1, hits / Math.min(selected.size, 3));
	}

	function sortForDeck(titles: TmdbTitle[], selectedGenres: number[]): TmdbTitle[] {
		if (room?.deckOrder === 'discovery') return titles;
		const tastes = [...memberTastes.values()];
		const selected = new Set(selectedGenres);
		const score = (t: TmdbTitle) =>
			meanAffinity(tastes, {
				genreIds: t.genre_ids,
				year: titleYear(t),
				originalLanguage: t.original_language
			}) +
			genreMatchBonus(t, selected) +
			(duoBoostIds.has(t.id) ? 10 : 0);
		return titles
			.map((t) => ({ t, s: score(t) }))
			.sort((a, b) => b.s - a.s)
			.map(({ t }) => t);
	}

	async function loadMore() {
		if (!room || loadingMore) return;
		loadingMore = true;
		const generation = deckGeneration;
		try {
			const found: TmdbTitle[] = [];
			const searchGenres = await effectiveGenres(room);
			// Busca até encher a pilha ou esgotar páginas razoáveis
			const base = {
				genres: searchGenres,
				minYear: room.filters.minYear,
				minRating: room.filters.minRating,
				providers: room.filters.providers
			};
			while (found.length < 15 && nextPage <= 10) {
				const result = await discover(room.mediaType, { ...base, page: nextPage++ });
				found.push(...result.results.filter((t) => isEligible(t.id)));
				if (nextPage > result.total_pages) break;
			}
			// Salas contínuas: intercala lançamentos recentes no feed
			if (room.mode === 'continuous' && nextReleasePage <= 5) {
				const releaseSort =
					room.mediaType === 'movie' ? 'primary_release_date.desc' : 'first_air_date.desc';
				const recent = await discover(room.mediaType, {
					...base,
					page: nextReleasePage++,
					sortBy: releaseSort
				});
				const inDeck = new Set(deck.map((t) => t.id));
				for (const t of recent.results) {
					if (found.length >= 20) break;
					if (!inDeck.has(t.id) && !found.some((f) => f.id === t.id) && isEligible(t.id)) {
						found.push(t);
					}
				}
			}
			if (generation !== deckGeneration) return;
			deck = [...deck, ...sortForDeck(found, searchGenres)];
		} finally {
			if (generation === deckGeneration) loadingMore = false;
		}
	}

	async function handleSwipe(title: TmdbTitle, direction: SwipeDirection) {
		const previousDirection = swiped.get(title.id)?.direction ?? null;
		swiped.set(title.id, { direction, createdAtMillis: Date.now() });
		lastSwipe = direction === 'left' ? { movieId: title.id, direction, title } : null;
		lastWatched = null;
		try {
			await recordSwipe(
				roomId,
				title.id,
				direction,
				{
					title: title.title ?? title.name ?? '',
					posterPath: title.poster_path ?? '',
					mediaType: room?.mediaType ?? 'movie',
					genreIds: title.genre_ids ?? [],
					year: titleYear(title),
					originalLanguage: title.original_language,
					voteAverage: title.vote_average
				},
				previousDirection
			);
			if (direction !== 'left') {
				// Sincronização contínua: se a dupla/grupo já curtiu, vira match lá.
				const entry = {
					tmdbId: title.id,
					title: title.title ?? title.name ?? '',
					posterPath: title.poster_path ?? '',
					mediaType: room?.mediaType ?? 'movie'
				};
				void syncDuoLike(entry.mediaType, entry).catch(() => {});
				void syncCrewLike(entry.mediaType, entry).catch(() => {});
			}
			// Toast do match chega pela assinatura em tempo real — o swipe não
			// espera o round-trip para celebrar.
		} catch (e) {
			console.error('Falha ao registrar swipe', e);
			toast('Não foi possível registrar o voto', 'error');
		}
	}

	/** Assistido pelo modal de detalhes: some do deck como qualquer já visto. */
	function removeWatchedFromDeck(id: number) {
		watchedIds.set(id, true);
		if (!deck.some((t) => t.id === id)) return;
		deck = deck.filter((t) => t.id !== id);
		if (deck.length < 5) void loadMore();
	}

	/** "Já vi" no deck: sai da pilha sem like/dislike. Otimista — a avaliação
	 *  fica para depois (toast com ação, modal de detalhes ou perfil). */
	function handleWatched(title: TmdbTitle) {
		lastWatched = { title, wasKnown: watchedIds.has(title.id) };
		lastSwipe = null;
		watchedIds.set(title.id, true);
		toast('Marcado como assistido — avalie quando quiser', 'success', 8000, {
			label: 'Avaliar ★',
			onClick: () => (detailTitle = title)
		});
		const meta = {
			title: title.title ?? title.name ?? '',
			posterPath: title.poster_path ?? '',
			mediaType: room?.mediaType ?? 'movie',
			genreIds: title.genre_ids ?? [],
			year: titleYear(title),
			originalLanguage: title.original_language,
			voteAverage: title.vote_average
		};
		// Amei de outro membro + meu "já vi" → match (o caminho inverso — meu
		// amei contra o diário dos outros — fica dentro de recordSwipe).
		const lovers = superLikes
			.filter((s) => s.movieId === title.id && s.uid !== auth.currentUser?.uid)
			.map((s) => s.uid);
		if (lovers.length) {
			void createOverlapMatch(roomId, title.id, meta, lovers).catch(() => {});
		}
		void markWatchedTitle({
			tmdbId: title.id,
			...meta
		}).catch(() => {
			watchedIds.delete(title.id);
			toast('Não foi possível marcar como assistido', 'error');
		});
	}

	async function handleUndo() {
		if (lastWatched) {
			const { title, wasKnown } = lastWatched;
			lastWatched = null;
			deck = [title, ...deck];
			if (wasKnown) {
				watchedIds.set(title.id, true);
				return;
			}
			watchedIds.delete(title.id);
			await removeWatched(room?.mediaType ?? 'movie', title.id).catch(() =>
				toast('Não foi possível desfazer o assistido', 'error')
			);
			return;
		}
		if (!lastSwipe) return;
		const { movieId, direction, title } = lastSwipe;
		lastSwipe = null;
		await undoSwipe(roomId, movieId, direction);
		swiped.delete(movieId);
		deck = [title, ...deck];
	}

	let copied = $state<'code' | 'link' | null>(null);
	let canNativeShare = $state(false);
	let showShare = $state(false);

	function inviteLink(): string {
		return `${location.origin}/join/${room?.code}`;
	}

	function inviteText(): string {
		const name = room?.name || (room?.mediaType === 'movie' ? 'Filmes' : 'Séries');
		return `Vem pro Movie Match! Entre na sala "${name}" com o código ${room?.code}:`;
	}

	function flashCopied(kind: 'code' | 'link') {
		copied = kind;
		setTimeout(() => (copied = null), 2000);
	}

	async function copyCode() {
		if (!room) return;
		await navigator.clipboard.writeText(room.code);
		toast('Código da sala copiado', 'success');
		flashCopied('code');
	}

	async function copyLink() {
		if (!room) return;
		await navigator.clipboard.writeText(inviteLink());
		toast('Link de convite copiado', 'success');
		flashCopied('link');
	}

	function shareWhatsApp() {
		const text = `${inviteText()} ${inviteLink()}`;
		showShare = false;
		window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
	}

	function shareTelegram() {
		const url = `https://t.me/share/url?url=${encodeURIComponent(inviteLink())}&text=${encodeURIComponent(inviteText())}`;
		showShare = false;
		window.open(url, '_blank');
	}

	async function shareNative() {
		if (!room) return;
		showShare = false;
		if (navigator.share) {
			await navigator
				.share({ title: 'Movie Match', text: inviteText(), url: inviteLink() })
				.catch(() => {});
		} else {
			await copyLink();
		}
	}

	const ONLINE_WINDOW_MS = 3 * 60 * 1000;
	function isOnline(m: Member): boolean {
		const seen = m.lastSeenAt?.toMillis?.();
		return m.isActive && !!seen && Date.now() - seen < ONLINE_WINDOW_MS;
	}

	const finished = $derived(room !== null && (room.status === 'finished' || isExpired(room)));
	const isDuo = $derived(room?.kind === 'duo');
	const isCrew = $derived(room?.kind === 'crew');
	const isPersistent = $derived(isDuo || isCrew);

	// Sugestões "Para assistir juntos" (dupla e grupo: média das afinidades)
	let suggestions = $state<DuoSuggestion[]>([]);
	let suggestionsLoaded = $state(false);
	async function loadSuggestions() {
		if (!isPersistent || suggestionsLoaded || !room) return;
		suggestionsLoaded = true;
		const memberUids = members.filter((m) => m.isActive).map((m) => m.uid);
		if (memberUids.length < 2) return;
		const [excluded, ...tastes] = await Promise.all([
			votedInRoom(roomId),
			...memberUids.map((uid) => getTaste(uid, room!.mediaType))
		]);
		suggestions = await duoSuggestions(roomId, room.mediaType, tastes, excluded);
	}

	// Convite a novas conexões (criador do grupo; lotes de até 4 nas rules)
	let inviteable = $state<{ uid: string; name: string }[]>([]);
	let invitePicked = $state<Set<string>>(new Set());
	let showInvite = $state(false);
	async function loadInviteable() {
		if (!isCrew || !room) return;
		const taken = new Set([...(room.participants ?? []), ...(room.invited ?? [])]);
		const mutuals = (await getMutuals()).filter((u) => !taken.has(u));
		const profiles = await getProfiles(mutuals.slice(0, 7));
		inviteable = [...profiles.entries()].map(([uid, p]) => ({
			uid,
			name: p.displayName || p.handle || uid.slice(0, 8)
		}));
	}
	async function sendInvites() {
		const picked = [...invitePicked];
		if (!picked.length || !room) return;
		try {
			for (let i = 0; i < picked.length; i += 4) {
				await inviteToCrew(roomId, picked.slice(i, i + 4));
			}
			toast(
				`${picked.length} convite${picked.length > 1 ? 's' : ''} enviado${picked.length > 1 ? 's' : ''}`,
				'success'
			);
			invitePicked = new Set();
			showInvite = false;
			void loadInviteable();
		} catch {
			toast('Não foi possível enviar os convites', 'error');
		}
	}

	async function likeSuggestion(suggestion: DuoSuggestion) {
		suggestions = suggestions.filter((s) => s.title.id !== suggestion.title.id);
		await handleSwipe(suggestion.title, 'right');
	}
	const visibleSuperLikes = $derived(
		superLikes.filter((s) => !matches.some((m) => m.movieId === s.movieId))
	);
	const isCreator = $derived(room?.createdBy === auth.currentUser?.uid);

	function onMembers(list: (Member & { uid: string })[]) {
		members = list;
		void loadSuggestions();
		// Carrega o traço de cada membro ativo uma vez (ordenação do deck).
		for (const m of list) {
			if (m.isActive && !memberTastes.has(m.uid)) {
				memberTastes.set(m.uid, null);
				void getDoc(doc(db, 'users', m.uid, 'taste', room?.mediaType ?? 'movie')).then((t) =>
					memberTastes.set(m.uid, t.exists() ? (t.data() as TasteProfile) : null)
				);
			}
		}
		// Sala de sessão única sem membros ativos → encerra (o que vier primeiro)
		if (room?.mode === 'single_session' && room.status === 'open') {
			if (list.length && list.every((m) => !m.isActive)) {
				void finishRoom(roomId).then(() => {
					if (room) room.status = 'finished';
				});
			}
		}
	}

	async function handleLeave() {
		if (room?.kind === 'crew') await leaveCrew(roomId);
		else await leaveRoom(roomId);
		void goto(resolve('/'));
	}

	async function handleFinish() {
		await finishRoom(roomId);
		if (room) room.status = 'finished';
	}

	let showSettings = $state(false);
	let detailTitle = $state<TmdbTitle | null>(null);

	// Pré-aquece os detalhes do card do topo: o modal abre instantâneo.
	$effect(() => {
		const top = deck[0];
		if (top && room) void details(room.mediaType, top.id).catch(() => {});
	});

	function resetDeck() {
		deckGeneration++;
		deck = [];
		nextPage = 1;
		nextReleasePage = 1;
		loadingMore = false;
		void loadMore();
	}

	function onRoomUpdate(next: Room | null) {
		if (!next || !room) return;
		const settingsChanged =
			JSON.stringify(next.filters) !== JSON.stringify(room.filters) ||
			next.recycleAfterDays !== room.recycleAfterDays;
		room = next;
		if (settingsChanged) {
			// Recarrega a pilha com os novos filtros/reciclagem definidos pelo host
			resetDeck();
			if (!isCreator) {
				toast('O host atualizou as configurações da sala');
			}
		}
	}

	onMount(() => {
		let unsubMatches: (() => void) | undefined;
		let unsubMembers: (() => void) | undefined;
		let unsubSuper: (() => void) | undefined;
		let unsubRoom: (() => void) | undefined;
		// Presença: heartbeat a cada 60s; o indicador usa lastSeenAt < 3min
		const heartbeat = setInterval(() => void touchMember(roomId, true), 60_000);
		canNativeShare = !!navigator.share;
		void (async () => {
			room = await getRoom(roomId);
			if (!room) {
				notFound = true;
				loading = false;
				return;
			}
			if (isExpired(room)) {
				await finishRoom(roomId);
				room.status = 'finished';
			}
			for (const s of await getMySwipes(roomId)) {
				swiped.set(s.movieId, {
					direction: s.direction,
					createdAtMillis: s.createdAtMillis
				});
			}
			// Assistidos do usuário já contam como like e saem do deck. Aguarda a
			// carga antes da primeira página para nenhum deles escapar para a pilha.
			const myUid = auth.currentUser?.uid;
			if (myUid) {
				const snap = await getDocs(
					query(collection(db, 'users', myUid, 'watched'), where('mediaType', '==', room.mediaType))
				).catch(() => null);
				for (const d of snap?.docs ?? []) {
					const tmdbId = d.data().tmdbId as number | undefined;
					if (tmdbId !== undefined) watchedIds.set(tmdbId, true);
				}
			}
			// Sala duo/crew: boost no deck (minha biblioteca + tally) e
			// semeadura incremental para grupos (deduplicação pelo tally).
			if (room.kind === 'duo' || room.kind === 'crew') {
				if (room.kind === 'crew') void seedCrewMatches(roomId).catch(() => {});
				const myUid = auth.currentUser?.uid;
				if (myUid) {
					void getDocs(
						query(
							collection(db, 'users', myUid, 'library'),
							where('mediaType', '==', room.mediaType)
						)
					).then((snap) => {
						for (const d of snap.docs) {
							const tmdbId = d.data().tmdbId as number;
							if (tmdbId !== undefined) duoBoostIds.set(tmdbId, true);
						}
					});
					void getDocs(collection(db, 'rooms', roomId, 'tally')).then((snap) => {
						for (const d of snap.docs) duoBoostIds.set(Number(d.id), true);
					});
				}
			}
			void touchLastSeenMatches(roomId);
			unsubMatches = subscribeMatches(roomId, (m) => {
				// Vibra e celebra quando um match novo chega em tempo real (não na carga inicial).
				if (loading === false && m.length > matches.length) {
					navigator.vibrate?.([40, 60, 40]);
					const newest = [...m].sort(
						(a, b) => (b.matchedAt?.toMillis?.() ?? 0) - (a.matchedAt?.toMillis?.() ?? 0)
					)[0];
					if (newest) {
						toast(`🎉 Match: ${newest.title}!`, 'success', 5000);
					}
				}
				matches = m;
			});
			unsubMembers = subscribeMembers(roomId, onMembers);
			unsubSuper = subscribeSuperLikes(roomId, (l) => (superLikes = l));
			unsubRoom = subscribeRoom(roomId, onRoomUpdate);
			await touchMember(roomId, true);
			loading = false;
			await loadMore();
		})();
		return () => {
			clearInterval(heartbeat);
			unsubMatches?.();
			unsubMembers?.();
			unsubSuper?.();
			unsubRoom?.();
		};
	});
</script>

<svelte:head>
	<title>Sala {room?.code ?? ''} — Movie Match</title>
</svelte:head>

<main>
	{#if loading}
		<div class="skeleton-card" aria-label="Carregando"></div>
		<div class="skeleton-actions" aria-hidden="true">
			<span></span><span></span><span></span>
		</div>
	{:else if notFound}
		<h1>Sala não encontrada</h1>
		<a href={resolve('/')}>Voltar para o início</a>
	{:else if finished}
		<div class="finished">
			<h1>Sala encerrada</h1>
			<p>Essa sessão expirou ou foi encerrada.</p>
			<MatchList {matches} {members} {roomId} mediaType={room?.mediaType ?? 'movie'} />
			<a href={resolve('/')}>Voltar para o início</a>
		</div>
	{:else if room}
		<header>
			<div>
				<h1>
					{room.name || (room.mediaType === 'movie' ? 'Filmes' : 'Séries')}
					{#if isCrew && room.crewId}
						<small class="kind">{room.mediaType === 'movie' ? '🎬' : '📺'}</small>
					{/if}
				</h1>
				{#if room.code}
					<div class="invite-share">
						<button class="code" onclick={copyCode} title="Copiar código da sala">
							{room.code}
							{copied === 'code' ? '✓' : '⧉'}
						</button>
						<div class="share-menu-wrap">
							<button
								class="share-btn"
								onclick={() => (showShare = !showShare)}
								aria-expanded={showShare}
							>
								⤴ Compartilhar
							</button>
							{#if showShare}
								<div class="share-menu">
									<button class="share-item" onclick={() => void copyLink()}>
										{copied === 'link' ? '✓ Link copiado' : '⧉ Copiar link'}
									</button>
									<button class="share-item" onclick={shareWhatsApp}>WhatsApp</button>
									<button class="share-item" onclick={shareTelegram}>Telegram</button>
									{#if canNativeShare}
										<button class="share-item" onclick={() => void shareNative()}>
											Compartilhar…
										</button>
									{/if}
								</div>
							{/if}
						</div>
					</div>
				{/if}
			</div>
			<p class="members">
				{#each members.filter((m) => m.isActive) as m (m.uid)}
					<span class="member" class:online={isOnline(m)}>{m.nickname}</span>
				{/each}
			</p>
		</header>

		{#if visibleSuperLikes.length}
			<ul class="super-likes">
				{#each visibleSuperLikes as s (s.swipeId)}
					<li>
						★
						<strong>{members.find((m) => m.uid === s.uid)?.nickname ?? 'Alguém'}</strong>
						amou
						{#if s.title}
							<em>{s.title}</em>
						{:else}
							esse título
						{/if}
					</li>
				{/each}
			</ul>
		{/if}

		<SwipeDeck
			bind:deck
			onSwipe={handleSwipe}
			onUndo={handleUndo}
			canUndo={lastSwipe !== null || lastWatched !== null}
			onNeedMore={loadMore}
			onInfo={(t: TmdbTitle) => (detailTitle = t)}
			onWatched={handleWatched}
		/>

		{#if isPersistent && matches.length}
			<p class="duo-count">
				{isDuo ? 'Vocês já têm' : 'O grupo já tem'}
				{matches.length} matches!
			</p>
		{/if}

		<MatchList {matches} {members} {roomId} mediaType={room.mediaType} />

		{#if isPersistent && suggestions.length}
			<section class="suggest">
				<h2>Para assistir juntos</h2>
				<div class="suggest-row">
					{#each suggestions as s (s.title.id)}
						<article>
							<button class="poster" onclick={() => (detailTitle = s.title)}>
								{#if s.title.poster_path}
									<img src={posterUrl(s.title.poster_path, 'w185')} alt="" />
								{/if}
							</button>
							<p class="reason">{s.reason}</p>
							<button class="heart" onclick={() => void likeSuggestion(s)}>♥</button>
						</article>
					{/each}
				</div>
			</section>
		{/if}

		<footer>
			<button class="ghost" onclick={handleLeave}>
				{isCrew ? 'Sair do grupo' : 'Sair da sala'}
			</button>
			{#if isCrew && isCreator}
				<button
					class="ghost"
					onclick={() => {
						showInvite = !showInvite;
						if (showInvite) void loadInviteable();
					}}
				>
					Convidar
				</button>
			{/if}
			{#if isCreator && !isCrew}
				<button class="ghost" onclick={() => (showSettings = true)}>Configurar sala</button>
			{/if}
			{#if isCreator}
				<button class="ghost danger" onclick={handleFinish}>
					{isCrew ? 'Encerrar grupo' : 'Encerrar sala'}
				</button>
			{/if}
		</footer>

		{#if showInvite && isCrew}
			<div class="invite">
				{#each inviteable as p (p.uid)}
					<label class="invite-row">
						<input
							type="checkbox"
							checked={invitePicked.has(p.uid)}
							onchange={() => {
								const next = new Set(invitePicked);
								if (next.has(p.uid)) next.delete(p.uid);
								else next.add(p.uid);
								invitePicked = next;
							}}
						/>
						{p.name}
					</label>
				{:else}
					<p class="hint">Todas as suas conexões já estão no grupo (ou convidadas).</p>
				{/each}
				{#if inviteable.length}
					<button class="ghost" onclick={() => void sendInvites()} disabled={!invitePicked.size}>
						Enviar {invitePicked.size || ''} convite{invitePicked.size === 1 ? '' : 's'}
					</button>
				{/if}
			</div>
		{/if}
	{/if}

	{#if showSettings && room}
		<RoomSettings {room} {roomId} onsaved={() => (showSettings = false)} />
	{/if}

	{#if detailTitle && room}
		<TitleModal
			mediaType={room.mediaType}
			movieId={detailTitle.id}
			title={detailTitle.title ?? detailTitle.name ?? ''}
			posterPath={detailTitle.poster_path ?? ''}
			genreIds={detailTitle.genre_ids ?? []}
			year={titleYear(detailTitle)}
			onclose={() => (detailTitle = null)}
			onwatched={() => detailTitle && removeWatchedFromDeck(detailTitle.id)}
		/>
	{/if}
</main>

<style>
	main {
		max-width: 28rem;
		margin: 0 auto;
		padding: 1rem;
		font-family: system-ui, sans-serif;
		color: #eee;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 1.25rem;
	}
	header {
		text-align: center;
	}
	header h1 {
		display: inline;
		font-size: 1.2rem;
		margin-right: 0.5rem;
	}
	.code {
		border: 1px dashed #555;
		border-radius: 0.4rem;
		background: transparent;
		color: #eee;
		padding: 0.2rem 0.6rem;
		font-size: 0.9rem;
		letter-spacing: 0.1em;
		cursor: pointer;
	}
	.invite-share {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.share-menu-wrap {
		position: relative;
	}
	.share-btn {
		border: 1px solid #444;
		border-radius: 999px;
		background: transparent;
		color: #bbb;
		padding: 0.25rem 0.7rem;
		font-size: 0.75rem;
		cursor: pointer;
	}
	.share-btn:hover {
		border-color: #777;
		color: #eee;
	}
	.share-menu {
		position: absolute;
		top: calc(100% + 0.35rem);
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		flex-direction: column;
		min-width: 9.5rem;
		background: #1c1c1c;
		border: 1px solid #333;
		border-radius: 0.6rem;
		overflow: hidden;
		z-index: 10;
	}
	.share-item {
		border: none;
		background: transparent;
		color: #ccc;
		padding: 0.55rem 0.9rem;
		font-size: 0.8rem;
		text-align: left;
		cursor: pointer;
	}
	.share-item:hover {
		background: #262626;
		color: #eee;
	}
	.members {
		color: #888;
		font-size: 0.85rem;
		margin: 0.4rem 0 0;
		display: flex;
		gap: 0.75rem;
		justify-content: center;
		flex-wrap: wrap;
	}
	.member::before {
		content: '●';
		color: #555;
		margin-right: 0.25rem;
		font-size: 0.7rem;
		vertical-align: middle;
	}
	.member.online::before {
		color: #4ade80;
	}
	.super-likes {
		list-style: none;
		padding: 0.6rem 1rem;
		margin: 0;
		width: 100%;
		background: rgba(96, 165, 250, 0.08);
		border: 1px solid rgba(96, 165, 250, 0.3);
		border-radius: 0.75rem;
		color: #93c5fd;
		font-size: 0.85rem;
	}
	.super-likes li + li {
		margin-top: 0.25rem;
	}
	.super-likes em {
		color: #eee;
		font-style: normal;
		font-weight: 600;
	}

	a {
		color: #e50914;
	}
	.finished {
		text-align: center;
		margin-top: 2rem;
	}
	footer {
		display: flex;
		gap: 1rem;
		justify-content: center;
	}
	.duo-count {
		margin: 0;
		color: #f9a8d4;
		font-size: 0.9rem;
		font-weight: 600;
	}
	.suggest {
		width: 100%;
	}
	.suggest h2 {
		font-size: 0.95rem;
		margin: 0 0 0.5rem;
	}
	.suggest-row {
		display: flex;
		gap: 0.6rem;
		overflow-x: auto;
		padding-bottom: 0.5rem;
	}
	.suggest-row article {
		position: relative;
		flex: 0 0 6.5rem;
	}
	.suggest-row .poster {
		display: block;
		width: 6.5rem;
		aspect-ratio: 2 / 3;
		border: none;
		border-radius: 0.5rem;
		overflow: hidden;
		background: #1c1c1c;
		cursor: pointer;
		padding: 0;
	}
	.suggest-row .poster img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.reason {
		font-size: 0.65rem;
		color: #888;
		margin: 0.3rem 0;
		display: -webkit-box;
		line-clamp: 2;
		-webkit-line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}
	.heart {
		position: absolute;
		top: 0.3rem;
		right: 0.3rem;
		width: 1.8rem;
		height: 1.8rem;
		border: none;
		border-radius: 50%;
		background: rgba(0, 0, 0, 0.7);
		color: #f9a8d4;
		font-size: 0.9rem;
		cursor: pointer;
	}
	.ghost {
		padding: 0.5rem 1rem;
		border: 1px solid #555;
		border-radius: 0.5rem;
		background: transparent;
		color: #ccc;
		cursor: pointer;
	}
	.ghost.danger {
		border-color: #e50914;
		color: #e50914;
	}
	.kind {
		font-size: 0.9rem;
		margin-left: 0.25rem;
	}
	.invite {
		width: 100%;
		border: 1px solid #333;
		border-radius: 0.75rem;
		padding: 0.75rem;
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
	}
	.invite-row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
		color: #ccc;
	}
	.invite .hint {
		color: #777;
		font-size: 0.8rem;
		margin: 0;
	}
	.invite .ghost {
		align-self: flex-end;
	}
	.skeleton-card {
		width: min(90vw, 22rem);
		aspect-ratio: 2 / 3;
		border-radius: 1rem;
		background: linear-gradient(100deg, #1c1c1c 40%, #262626 50%, #1c1c1c 60%);
		background-size: 200% 100%;
		animation: shimmer 1.4s infinite;
	}
	.skeleton-actions {
		display: flex;
		align-items: center;
		gap: var(--space-5);
	}
	.skeleton-actions span {
		width: 4rem;
		height: 4rem;
		border-radius: var(--radius-full);
		background: var(--surface-2);
		animation: shimmer 1.4s infinite;
	}
	.skeleton-actions span:nth-child(2) {
		width: 3rem;
		height: 3rem;
	}
	@keyframes shimmer {
		to {
			background-position: -200% 0;
		}
	}
</style>
