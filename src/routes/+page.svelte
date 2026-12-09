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
	import { signInWithGoogle, user } from '#lib/firebase/auth';
	import CreateRoomModal from '#lib/components/CreateRoomModal.svelte';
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

	async function handleGoogle() {
		busy = true;
		error = '';
		try {
			await signInWithGoogle();
		} catch (e) {
			error = e instanceof Error ? e.message : 'Erro ao entrar com Google';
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
	<p class="tagline">Decidam juntos o que assistir. Swipe até dar match.</p>

	{#if roomCards.length || !roomsLoaded}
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
									{#if g.newMatches}<span class="badge">{g.newMatches}</span>{/if}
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

	<label>
		Seu apelido
		<input bind:value={nickname} placeholder="Ex.: Igor" maxlength="30" />
	</label>

	<section>
		<button onclick={() => (showCreate = true)}>Criar sala</button>
	</section>

	<div class="divider">ou</div>

	<section>
		<h2>Entrar numa sala</h2>
		<label>
			Código da sala
			<input
				bind:value={joinCode}
				placeholder="Ex.: AB12CD"
				maxlength="6"
				style="text-transform: uppercase"
			/>
		</label>
		<button onclick={handleJoin} disabled={busy}>Entrar</button>
	</section>

	{#if error}
		<p class="error">{error}</p>
	{/if}

	<footer>
		{#if $user && !$user.isAnonymous}
			<p class="signed-in">Conectado como {$user.displayName ?? $user.email}</p>
		{:else}
			<button class="google" onclick={handleGoogle} disabled={busy}>
				Entrar com Google (opcional)
			</button>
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
					<span class="badge">{card.newMatches} novo{card.newMatches > 1 ? 's' : ''}</span>
				{/if}
				<span class="members">{card.memberCount}👤</span>
				<span class="arrow">→</span>
			</a>
			<button
				class="actions-toggle"
				onclick={() =>
					(expandedRoom = expandedRoom === card.userRoom.roomId ? '' : card.userRoom.roomId)}
				aria-label="Ações da sala"
			>
				⋯
			</button>
		</div>

		{#if expandedRoom === card.userRoom.roomId}
			<div class="room-actions">
				<button onclick={() => void toggleFlag(card, 'pinned')}>
					{card.userRoom.pinned ? 'Desafixar' : 'Fixar'}
				</button>
				<button onclick={() => void toggleFlag(card, 'archived')}>
					{card.userRoom.archived ? 'Desarquivar' : 'Arquivar'}
				</button>
				<button onclick={() => void handleLeave(card)}>Sair</button>
				{#if isCreator}
					<button
						onclick={() => {
							renamingRoom = card.userRoom.roomId;
							renameValue = card.room?.name ?? '';
						}}
					>
						Renomear
					</button>
					{#if !status}
						<button class="danger" onclick={() => void handleFinish(card)}>Encerrar</button>
					{:else if card.room?.mode === 'single_session'}
						<button onclick={() => void handleReopen(card)}>Reabrir como contínua</button>
					{/if}
				{/if}
			</div>

			{#if renamingRoom === card.userRoom.roomId}
				<div class="rename-row">
					<input bind:value={renameValue} placeholder="Nome da sala" maxlength="40" />
					<button onclick={() => void handleRename(card)}>OK</button>
				</div>
			{/if}

			{#if isCreator && card.members.length > 1}
				<ul class="member-list">
					{#each card.members.filter((m) => m.uid !== $user?.uid) as m (m.uid)}
						<li>
							{m.nickname}
							<button
								class="danger"
								onclick={() =>
									void removeMember(card.userRoom.roomId, m.uid).then(() => {
										card.members = card.members.filter((x) => x.uid !== m.uid);
									})}
							>
								remover
							</button>
						</li>
					{/each}
				</ul>
			{/if}
		{/if}
	</li>
{/snippet}

<style>
	main {
		max-width: 28rem;
		margin: 0 auto;
		padding: 2rem 1rem;
		font-family: system-ui, sans-serif;
		color: #eee;
	}
	.tagline {
		color: #aaa;
		margin-bottom: 2rem;
	}
	label {
		display: block;
		margin-bottom: 1rem;
		font-size: 0.9rem;
	}
	input:not([type]) {
		display: block;
		width: 100%;
		margin-top: 0.25rem;
		padding: 0.6rem;
		border-radius: 0.5rem;
		border: 1px solid #444;
		background: #1c1c1c;
		color: #eee;
		font-size: 1rem;
	}
	section {
		margin-bottom: 1.5rem;
	}
	h2 {
		font-size: 1.1rem;
		margin-bottom: 0.75rem;
	}
	main > section > button,
	footer .google {
		width: 100%;
		padding: 0.75rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-size: 1rem;
		font-weight: 600;
		cursor: pointer;
	}
	button:disabled {
		opacity: 0.5;
	}
	.divider {
		text-align: center;
		color: #666;
		margin: 0.5rem 0 1.25rem;
	}
	.error {
		color: #ff6b6b;
	}
	footer {
		margin-top: 2rem;
		text-align: center;
	}
	.google {
		background: #fff;
		color: #333;
	}
	.signed-in {
		color: #aaa;
	}
	.hint {
		color: #666;
		font-size: 0.85rem;
		margin-top: 0.5rem;
	}
	.my-rooms-section {
		background: linear-gradient(135deg, rgba(229, 9, 20, 0.12), transparent 60%);
		border: 1px solid #3a2023;
		border-radius: 0.75rem;
		padding: 1rem;
		margin-bottom: 1.5rem;
	}
	.tabs {
		display: flex;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
	}
	.tabs button {
		flex: 1;
		padding: 0.35rem;
		border: 1px solid #333;
		border-radius: 0.4rem;
		background: transparent;
		color: #999;
		font-size: 0.8rem;
		cursor: pointer;
	}
	.tabs button.active {
		border-color: #e50914;
		color: #eee;
	}
	.duo-label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		color: #f5b7b1;
		margin: 0.75rem 0 0.4rem;
	}
	.crew-card {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.65rem 0.8rem;
		border: 1px solid #333;
		border-radius: 0.5rem;
		background: #161616;
	}
	.crew-name {
		flex: 1;
		font-weight: 700;
		font-size: 0.9rem;
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.crew-tabs {
		display: flex;
		gap: 0.4rem;
	}
	.crew-tabs button {
		border: 1px solid #444;
		border-radius: 0.4rem;
		background: transparent;
		color: #ccc;
		font-size: 0.75rem;
		padding: 0.3rem 0.6rem;
		cursor: pointer;
	}
	.crew-tabs button:hover {
		border-color: #e50914;
		color: #eee;
	}
	.my-rooms {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.my-rooms li {
		margin-bottom: 0.4rem;
	}
	.room-row {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.pin {
		font-size: 0.75rem;
	}
	.room-link {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		flex: 1;
		padding: 0.65rem 0.8rem;
		border: 1px solid #333;
		border-radius: 0.5rem;
		background: #161616;
		color: #eee;
		text-decoration: none;
		transition: border-color 0.15s;
		min-width: 0;
	}
	.my-rooms li.finished .room-link {
		opacity: 0.55;
	}
	.room-link:hover {
		border-color: #e50914;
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
		color: #777;
		font-size: 0.75rem;
		margin-left: 0.4rem;
	}
	.status {
		font-size: 0.7rem;
		color: #999;
		border: 1px solid #444;
		border-radius: 0.3rem;
		padding: 0.1rem 0.35rem;
	}
	.badge {
		background: #e50914;
		color: #fff;
		font-size: 0.7rem;
		font-weight: 700;
		border-radius: 1rem;
		padding: 0.15rem 0.5rem;
	}
	.members {
		font-size: 0.75rem;
		color: #888;
	}
	.arrow {
		color: #e50914;
		font-weight: 700;
	}
	.empty {
		color: #777;
		font-size: 0.85rem;
		padding: 0.5rem;
	}
	.actions-toggle {
		border: 1px solid #333;
		border-radius: 0.5rem;
		background: transparent;
		color: #aaa;
		padding: 0.5rem 0.7rem;
		cursor: pointer;
	}
	.room-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		padding: 0.5rem 0 0.25rem;
	}
	.room-actions button,
	.rename-row button,
	.member-list button {
		border: 1px solid #555;
		border-radius: 0.4rem;
		background: transparent;
		color: #ccc;
		font-size: 0.75rem;
		padding: 0.3rem 0.6rem;
		cursor: pointer;
	}
	.room-actions .danger,
	.member-list .danger {
		border-color: #e50914;
		color: #e50914;
	}
	.rename-row {
		display: flex;
		gap: 0.4rem;
		padding: 0.4rem 0;
	}
	.rename-row input {
		flex: 1;
		padding: 0.4rem;
		border: 1px solid #444;
		border-radius: 0.4rem;
		background: #1c1c1c;
		color: #eee;
	}
	.member-list {
		list-style: none;
		padding: 0.25rem 0;
		margin: 0;
		font-size: 0.8rem;
		color: #aaa;
	}
	.member-list li {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 0.2rem 0;
	}
</style>
