<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import {
		getRoomCards,
		isExpired,
		joinRoomByCode,
		reopenAsContinuous,
		removeMember,
		setUserRoomFlags,
		updateRoomSettings,
		finishRoom,
		type RoomCard
	} from '#lib/firebase/rooms';
	import { leaveRoom } from '#lib/firebase/votes';
	import { ensureCrewRoom } from '#lib/firebase/crews';
	import { getLocalRooms } from '#lib/localRooms';
	import { user } from '#lib/firebase/auth';
	import CreateRoomModal from '#lib/components/CreateRoomModal.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Input from '#lib/components/ui/Input.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import Skeleton from '#lib/components/ui/Skeleton.svelte';
	import { onMount } from 'svelte';
	import { SvelteMap } from 'svelte/reactivity';

	let nickname = $state('');
	let joinCode = $state('');
	let busy = $state(false);
	let error = $state('');
	let showCreate = $state(false);

	let roomCards = $state<RoomCard[]>([]);
	let roomsLoaded = $state(false);
	let roomsTab = $state<'active' | 'archived'>('active');
	let expandedRoom = $state('');
	let renamingRoom = $state('');
	let renameValue = $state('');

	// Apelido vem da conta quando logado — o campo continua editável.
	$effect(() => {
		let name = ($user?.displayName ?? '').trim();
		if (!name) name = ($user?.email ?? '').split('@')[0] ?? '';
		if (name && !nickname) nickname = name;
	});

	// Histórico local aparece imediatamente enquanto o Firestore carrega.
	let localRooms = $state<{ roomId: string; code: string; mediaType: string }[]>([]);

	onMount(() => {
		localRooms = getLocalRooms().map((r) => ({
			roomId: r.roomId,
			code: r.code,
			mediaType: r.mediaType
		}));
	});

	$effect(() => {
		if (!$user) {
			roomCards = [];
			roomsLoaded = false;
			return;
		}
		void getRoomCards().then((cards) => {
			roomCards = cards;
			roomsLoaded = true;
		});
	});

	// Landing só para visitante novo: sem conta e sem histórico de salas.
	const hasHistory = $derived(localRooms.length > 0 || roomCards.length > 0);
	const showLanding = $derived(!($user && !$user.isAnonymous) && !hasHistory);

	function scrollToStart() {
		document.getElementById('comecar')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
	}

	const duoCards = $derived(
		roomCards.filter((c) => (c.userRoom.kind ?? c.room?.kind) === 'duo' && !c.userRoom.archived)
	);
	// Grupos fixos: um card por crewId com abas Filmes/Séries (séries nasce ao abrir).
	const crewGroups = $derived.by(() => {
		const groups = new SvelteMap<
			string,
			{ crewId: string; name: string; cards: RoomCard[]; newMatches: number }
		>();
		for (const card of roomCards) {
			const kind = card.userRoom.kind ?? card.room?.kind;
			const crewId = card.userRoom.crewId ?? card.room?.crewId;
			if (kind !== 'crew' || !crewId || card.userRoom.archived) continue;
			const g = groups.get(crewId) ?? {
				crewId,
				name: card.userRoom.name ?? card.room?.name ?? 'Grupo',
				cards: [],
				newMatches: 0
			};
			g.cards.push(card);
			g.newMatches += card.newMatches;
			groups.set(crewId, g);
		}
		return [...groups.values()];
	});
	const groupCards = $derived(
		roomCards
			.filter((c) => {
				const kind = c.userRoom.kind ?? c.room?.kind;
				return roomsTab === 'archived'
					? c.userRoom.archived
					: !c.userRoom.archived && kind !== 'duo' && kind !== 'crew';
			})
			.sort((a, b) => {
				if (!!a.userRoom.pinned !== !!b.userRoom.pinned) return a.userRoom.pinned ? -1 : 1;
				return (b.userRoom.joinedAt?.toMillis?.() ?? 0) - (a.userRoom.joinedAt?.toMillis?.() ?? 0);
			})
	);

	function roomStatus(card: RoomCard): string {
		if (!card.room) return '';
		if (card.room.status === 'finished') return 'encerrada';
		if (isExpired(card.room)) return 'expirada';
		return '';
	}

	async function handleJoin() {
		if (!nickname.trim()) {
			error = 'Informe um apelido';
			return;
		}
		if (joinCode.trim().length < 4) {
			error = 'Informe o código da sala';
			return;
		}
		busy = true;
		error = '';
		try {
			const { roomId } = await joinRoomByCode(joinCode.trim(), nickname.trim());
			void goto(resolve('/room/[roomId]', { roomId }));
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao entrar na sala';
		} finally {
			busy = false;
		}
	}

	
	async function toggleFlag(card: RoomCard, key: 'pinned' | 'archived') {
		const value = !card.userRoom[key];
		card.userRoom[key] = value;
		await setUserRoomFlags(card.userRoom.roomId, { [key]: value });
	}

	async function handleLeave(card: RoomCard) {
		await leaveRoom(card.userRoom.roomId);
		card.userRoom.archived = true; // sai da lista principal
		await setUserRoomFlags(card.userRoom.roomId, { archived: true });
		if (roomsTab === 'active') roomCards = roomCards.filter((c) => c !== card);
	}

	async function handleFinish(card: RoomCard) {
		await finishRoom(card.userRoom.roomId);
		if (card.room) card.room.status = 'finished';
	}

	async function handleRename(card: RoomCard) {
		const name = renameValue.trim();
		renamingRoom = '';
		if (name === (card.room?.name ?? '')) return;
		await updateRoomSettings(card.userRoom.roomId, {
			filters: card.room?.filters ?? { genres: [] },
			recycleAfterDays: card.room?.recycleAfterDays ?? 30,
			name
		});
		if (card.room) card.room.name = name || undefined;
	}

	async function handleReopen(card: RoomCard) {
		const { roomId } = await reopenAsContinuous(
			card.userRoom.roomId,
			card.members.find((m) => m.uid === $user?.uid)?.nickname || nickname.trim() || 'Membro'
		);
		void goto(resolve('/room/[roomId]', { roomId }));
	}
</script>

<svelte:head>
	<title>Movie Match</title>
</svelte:head>

<main>
	{#if showLanding}
		<section class="landing">
			<div class="deck-demo" aria-hidden="true">
				<div class="demo-card c1">🎬</div>
				<div class="demo-card c2">🍿</div>
				<div class="demo-card c3">❤️</div>
			</div>

			<h1 class="landing-title">
				O que vamos <span class="accent">assistir</span> hoje?
			</h1>
			<p class="landing-sub">
				Crie uma sala, convide todo mundo e decidam juntos — cada um dá swipe nos
				filmes e séries e o match aparece quando os gostos batem.
			</p>

			<ol class="steps">
				<li>
					<span class="step-num">1</span>
					<div>
						<strong>Crie uma sala</strong>
						<p>Filmes ou séries, sessão única ou grupo recorrente.</p>
					</div>
				</li>
				<li>
					<span class="step-num">2</span>
					<div>
						<strong>Mande o link</strong>
						<p>Amigos entram com um código — sem cadastro obrigatório.</p>
					</div>
				</li>
				<li>
					<span class="step-num">3</span>
					<div>
						<strong>Swipe até o match</strong>
						<p>Quando os gostos cruzam, o título é match do grupo.</p>
					</div>
				</li>
			</ol>

			<div class="landing-cta">
				<Button full size="lg" onclick={() => (showCreate = true)}>
					Criar minha sala
				</Button>
				<Button full variant="ghost" onclick={scrollToStart}>
					Tenho um código de sala
				</Button>
			</div>
		</section>
	{:else}
		<p class="tagline">Decidam juntos o que assistir. Swipe até dar match.</p>
	{/if}

	{#if !showLanding && (roomCards.length || !roomsLoaded)}
		<section class="my-rooms-section">
			<h2>Minhas salas</h2>

			{#if duoCards.length}
				<ul class="my-rooms">
					{#each duoCards as card (card.userRoom.roomId)}
						{@render roomItem(card)}
					{/each}
				</ul>
				<p class="duo-label">Duplas</p>
			{/if}

			{#if crewGroups.length}
				<ul class="my-rooms">
					{#each crewGroups as g (g.crewId)}
						<li>
							<div class="crew-card">
								<span class="crew-name">
									👥 {g.name}
									{#if g.newMatches}<Badge>{g.newMatches}</Badge>{/if}
								</span>
								<span class="crew-tabs">
									{#each ['movie', 'tv'] as const as media (media)}
										<button
											onclick={() =>
												void ensureCrewRoom(g.crewId, media).then((roomId) =>
													goto(resolve('/room/[roomId]', { roomId }))
												)}
										>
											{media === 'movie' ? '🎬 Filmes' : '📺 Séries'}
										</button>
									{/each}
								</span>
							</div>
						</li>
					{/each}
				</ul>
				<p class="duo-label">Grupos</p>
			{/if}

			<nav class="tabs">
				<button class:active={roomsTab === 'active'} onclick={() => (roomsTab = 'active')}>
					Ativas
				</button>
				<button class:active={roomsTab === 'archived'} onclick={() => (roomsTab = 'archived')}>
					Arquivadas
				</button>
			</nav>

			<ul class="my-rooms">
				{#each groupCards as card (card.userRoom.roomId)}
					{@render roomItem(card)}
				{:else}
					{#if roomsLoaded}
						<li class="empty">Nenhuma sala {roomsTab === 'active' ? 'ativa' : 'arquivada'}.</li>
					{:else}
						{#each [0, 1, 2] as i (i)}
							<li><Skeleton height="2.75rem" radius="var(--radius-md)" /></li>
						{/each}
					{/if}
				{/each}
			</ul>
		</section>
	{:else if localRooms.length}
		<section class="my-rooms-section">
			<h2>Minhas salas</h2>
			<ul class="my-rooms">
				{#each localRooms as r (r.roomId)}
					<li>
						<a href={resolve('/room/[roomId]', { roomId: r.roomId })}>
							<span class="icon">{r.mediaType === 'movie' ? '🎬' : '📺'}</span>
							<span class="room-code">{r.code}</span>
							<span class="arrow">→</span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="start-card" id="comecar">
		<h2>Começar</h2>
		<div class="nick-row">
			<Input
				label="Seu apelido"
				bind:value={nickname}
				placeholder="Ex.: Igor"
				maxlength={30}
			/>
		</div>
		<Button full onclick={() => (showCreate = true)}>Criar sala</Button>

		<div class="divider"><span>ou entre com um código</span></div>

		<div class="join-row">
			<Input
				bind:value={joinCode}
				placeholder="Código da sala"
				maxlength={6}
				style="text-transform: uppercase"
				onkeydown={(e) => e.key === 'Enter' && void handleJoin()}
			/>
			<Button onclick={handleJoin} disabled={busy}>Entrar</Button>
		</div>

		{#if error}
			<p class="error" role="alert">{error}</p>
		{/if}
	</section>

	<footer>
		{#if $user && !$user.isAnonymous}
			<p class="signed-in">Conectado como {$user.displayName ?? $user.email}</p>
		{:else}
			<Button full variant="ghost" onclick={() => void goto(resolve('/login'))}>
				Entrar na sua conta
			</Button>
			<p class="hint">Sem login, você entra de forma anônima — só o apelido é necessário.</p>
		{/if}
	</footer>
</main>

{#if showCreate}
	<CreateRoomModal bind:nickname onclose={() => (showCreate = false)} />
{/if}

{#snippet roomItem(card: RoomCard)}
	{@const status = roomStatus(card)}
	{@const isCreator = card.room?.createdBy === $user?.uid}
	<li class:finished={!!status}>
		<div class="room-row">
			{#if card.userRoom.pinned}
				<span class="pin" title="Fixada">📌</span>
			{/if}
			<a class="room-link" href={resolve('/room/[roomId]', { roomId: card.userRoom.roomId })}>
				<span class="icon">
					{(card.room?.mediaType ?? card.userRoom.mediaType) === 'movie' ? '🎬' : '📺'}
				</span>
				<span class="room-code">
					{card.room?.name || card.userRoom.code || card.userRoom.roomId.slice(0, 6)}
					{#if card.room?.name}<small class="code">{card.userRoom.code}</small>{/if}
				</span>
				{#if status}
					<span class="status">{status}</span>
				{/if}
				{#if card.newMatches}
					<Badge>{card.newMatches} novo{card.newMatches > 1 ? 's' : ''}</Badge>
				{/if}
				<span class="members">{card.memberCount}👤</span>
				<span class="arrow">→</span>
			</a>
			<Button
				variant="ghost"
				size="sm"
				onclick={() =>
					(expandedRoom = expandedRoom === card.userRoom.roomId ? '' : card.userRoom.roomId)}
				aria-label="Ações da sala"
			>
				⋯
			</Button>
		</div>

		{#if expandedRoom === card.userRoom.roomId}
			<div class="room-actions">
				<Button variant="ghost" size="sm" onclick={() => void toggleFlag(card, 'pinned')}>
					{card.userRoom.pinned ? 'Desafixar' : 'Fixar'}
				</Button>
				<Button variant="ghost" size="sm" onclick={() => void toggleFlag(card, 'archived')}>
					{card.userRoom.archived ? 'Desarquivar' : 'Arquivar'}
				</Button>
				<Button variant="ghost" size="sm" onclick={() => void handleLeave(card)}>Sair</Button>
				{#if isCreator}
					<Button
						variant="ghost"
						size="sm"
						onclick={() => {
							renamingRoom = card.userRoom.roomId;
							renameValue = card.room?.name ?? '';
						}}
					>
						Renomear
					</Button>
					{#if !status}
						<Button variant="danger" size="sm" onclick={() => void handleFinish(card)}>
							Encerrar
						</Button>
					{:else if card.room?.mode === 'single_session'}
						<Button variant="ghost" size="sm" onclick={() => void handleReopen(card)}>
							Reabrir como contínua
						</Button>
					{/if}
				{/if}
			</div>

			{#if renamingRoom === card.userRoom.roomId}
				<div class="rename-row">
					<input bind:value={renameValue} placeholder="Nome da sala" maxlength="40" />
					<Button variant="ghost" size="sm" onclick={() => void handleRename(card)}>OK</Button>
				</div>
			{/if}

			{#if isCreator && card.members.length > 1}
				<ul class="member-list">
					{#each card.members.filter((m) => m.uid !== $user?.uid) as m (m.uid)}
						<li>
							{m.nickname}
							<Button
								variant="danger"
								size="sm"
								onclick={() =>
									void removeMember(card.userRoom.roomId, m.uid).then(() => {
										card.members = card.members.filter((x) => x.uid !== m.uid);
									})}
							>
								remover
							</Button>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</li>
{/snippet}

<style>
	main {
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-6) var(--space-4);
		color: var(--text);
	}
	.tagline {
		color: var(--text-muted);
		margin-bottom: var(--space-6);
	}
	.landing {
		display: flex;
		flex-direction: column;
		align-items: center;
		text-align: center;
		padding-top: var(--space-4);
	}
	.deck-demo {
		position: relative;
		width: 11rem;
		height: 15rem;
		margin-bottom: var(--space-5);
	}
	.demo-card {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font-size: 3rem;
		border-radius: var(--radius-lg);
		border: 1px solid var(--border);
		background:
			linear-gradient(160deg, var(--surface-3), var(--surface) 70%);
		box-shadow: var(--shadow-card);
	}
	.c1 {
		transform: rotate(-9deg) translate(-0.9rem, 0.4rem);
		opacity: 0.55;
	}
	.c2 {
		transform: rotate(6deg) translate(0.9rem, 0.2rem);
		opacity: 0.8;
	}
	.c3 {
		animation: demo-swipe 3.2s ease-in-out infinite;
	}
	@keyframes demo-swipe {
		0%,
		55% {
			transform: translateX(0) rotate(0);
		}
		75% {
			transform: translateX(9rem) rotate(14deg);
			opacity: 1;
		}
		76% {
			transform: translateX(0);
			opacity: 0;
		}
		85% {
			opacity: 0;
		}
		100% {
			transform: translateX(0);
			opacity: 1;
		}
	}
	.landing-title {
		font-size: var(--text-2xl);
		font-weight: 800;
		line-height: 1.15;
		margin: 0 0 var(--space-3);
	}
	.accent {
		color: var(--accent);
	}
	.landing-sub {
		color: var(--text-muted);
		font-size: var(--text-sm);
		line-height: 1.55;
		max-width: 24rem;
		margin: 0 0 var(--space-6);
	}
	.steps {
		list-style: none;
		margin: 0 0 var(--space-6);
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		width: 100%;
		text-align: left;
	}
	.steps li {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		padding: var(--space-3);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
	}
	.step-num {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 2rem;
		height: 2rem;
		border-radius: var(--radius-full);
		background: var(--accent-soft);
		color: var(--accent);
		font-weight: 800;
		font-size: var(--text-sm);
	}
	.steps strong {
		font-size: var(--text-sm);
	}
	.steps p {
		margin: 2px 0 0;
		font-size: var(--text-xs);
		color: var(--text-muted);
	}
	.landing-cta {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		width: 100%;
	}
	section {
		margin-bottom: var(--space-5);
	}
	h2 {
		font-size: var(--text-lg);
		margin-bottom: var(--space-3);
	}
	.start-card {
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: var(--space-4);
	}
	.start-card h2 {
		font-size: var(--text-lg);
		margin: 0 0 var(--space-3);
	}
	.nick-row :global(.field) {
		margin-bottom: var(--space-4);
	}
	.join-row {
		display: flex;
		gap: var(--space-2);
		align-items: flex-start;
	}
	.join-row :global(.field) {
		flex: 1;
		margin-bottom: 0;
	}
	.divider {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		color: var(--text-faint);
		font-size: var(--text-xs);
		margin: var(--space-4) 0;
	}
	.divider::before,
	.divider::after {
		content: '';
		flex: 1;
		height: 1px;
		background: var(--border);
	}
	.error {
		color: var(--danger);
	}
	footer {
		margin-top: var(--space-6);
		text-align: center;
	}
	.signed-in {
		color: var(--text-muted);
	}
	.hint {
		color: var(--text-faint);
		font-size: var(--text-sm);
		margin-top: var(--space-2);
	}
	.my-rooms-section {
		background: linear-gradient(135deg, var(--accent-soft), transparent 60%);
		border: 1px solid #3a2023;
		border-radius: var(--radius-lg);
		padding: var(--space-4);
		margin-bottom: var(--space-5);
	}
	.tabs {
		display: flex;
		gap: var(--space-1);
		background: var(--surface-2);
		border-radius: var(--radius-md);
		padding: var(--space-1);
		margin-bottom: var(--space-3);
	}
	.tabs button {
		flex: 1;
		padding: var(--space-2);
		border: none;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-muted);
		font-size: var(--text-xs);
		font-weight: 600;
		cursor: pointer;
		min-height: 36px;
	}
	.tabs button.active {
		background: var(--surface-3);
		color: var(--text);
	}
	.duo-label {
		font-size: var(--text-xs);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: #f5b7b1;
		margin: var(--space-3) 0 var(--space-2);
	}
	.crew-card {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		padding: 0.65rem 0.8rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
	}
	.crew-name {
		flex: 1;
		font-weight: 700;
		font-size: var(--text-sm);
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.crew-tabs {
		display: flex;
		gap: var(--space-2);
	}
	.crew-tabs button {
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-muted);
		font-size: var(--text-xs);
		padding: 0.3rem 0.6rem;
		cursor: pointer;
		min-height: 36px;
	}
	.crew-tabs button:hover {
		border-color: var(--accent);
		color: var(--text);
	}
	.my-rooms {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.my-rooms li {
		margin-bottom: var(--space-2);
	}
	.room-row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.pin {
		font-size: var(--text-xs);
	}
	.room-link {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		flex: 1;
		padding: 0.65rem 0.8rem;
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		background: var(--surface);
		color: var(--text);
		text-decoration: none;
		transition: border-color 0.15s;
		min-width: 0;
		min-height: 44px;
	}
	.my-rooms li.finished .room-link {
		opacity: 0.55;
	}
	.room-link:hover {
		border-color: var(--accent);
	}
	.icon {
		font-size: 1.1rem;
	}
	.room-code {
		font-weight: 700;
		letter-spacing: 0.06em;
		flex: 1;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.room-code .code {
		font-weight: 400;
		color: var(--text-faint);
		font-size: var(--text-xs);
		margin-left: var(--space-2);
	}
	.status {
		font-size: var(--text-xs);
		color: var(--text-muted);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		padding: 0.1rem 0.35rem;
	}
	.members {
		font-size: var(--text-xs);
		color: var(--text-muted);
	}
	.arrow {
		color: var(--accent);
		font-weight: 700;
	}
	.empty {
		color: var(--text-faint);
		font-size: var(--text-sm);
		padding: var(--space-2);
	}
	.room-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		padding: var(--space-2) 0 var(--space-1);
	}
	.rename-row {
		display: flex;
		gap: var(--space-2);
		padding: var(--space-2) 0;
	}
	.rename-row input {
		flex: 1;
		padding: var(--space-2);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		background: var(--surface-2);
		color: var(--text);
		min-height: 36px;
	}
	.member-list {
		list-style: none;
		padding: var(--space-1) 0;
		margin: 0;
		font-size: var(--text-sm);
		color: var(--text-muted);
	}
	.member-list li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: var(--space-1) 0;
	}
</style>
