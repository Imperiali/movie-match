<script lang="ts">
	import { resolve } from '$app/paths';
	import { user } from '#lib/firebase/auth';
	import {
		claimHandle,
		ensureProfile,
		findUidByHandle,
		getProfiles,
		isValidHandle,
		normalizeHandle,
		subscribeProfile,
		updateProfile,
		updateSettings
	} from '#lib/firebase/profile';
	import {
		getMutuals,
		getRoommates,
		subscribeFollowers,
		subscribeFollowing
	} from '#lib/firebase/follows';
	import {
		acceptCrew,
		createCrew,
		crewRoomId,
		declineCrew,
		myCrewInvites
	} from '#lib/firebase/crews';
	import { goto } from '$app/navigation';
	import TasteCard from '#lib/components/TasteCard.svelte';
	import LibraryGrid from '#lib/components/LibraryGrid.svelte';
	import WatchedGrid from '#lib/components/WatchedGrid.svelte';
	import type { UserProfile, Visibility } from '#lib/types';

	let profile = $state<UserProfile | null>(null);
	let tab = $state<'library' | 'watched' | 'connections'>('library');
	let editingName = $state(false);
	let nameInput = $state('');
	let handleInput = $state('');
	let feedback = $state('');
	let busy = $state(false);

	// Conexões
	let following = $state<string[]>([]);
	let followers = $state<string[]>([]);
	let connectionProfiles = $state<Map<string, UserProfile>>(new Map());
	let searchInput = $state('');
	let searchResult = $state<'idle' | 'found' | 'empty'>('idle');
	let suggestions = $state<{ uid: string; profile: UserProfile }[]>([]);

	// Grupos fixos (crew): convites recebidos e criação com conexões mútuas
	let crewInvites = $state<{ roomId: string; name: string; inviterName: string }[]>([]);
	let showCreateCrew = $state(false);
	let crewName = $state('');
	let crewPicked = $state<Set<string>>(new Set());
	let crewBusy = $state(false);

	$effect(() => {
		if (tab !== 'connections' || !$user) return;
		const unsubFollowing = subscribeFollowing((uids) => {
			following = uids;
			void getProfiles(uids).then((p) => (connectionProfiles = p));
		});
		const unsubFollowers = subscribeFollowers((uids) => {
			followers = uids;
			void getProfiles(uids).then((p) => {
				connectionProfiles = new Map([...connectionProfiles, ...p]);
			});
		});
		// Sugestões: colegas de sala com handle que ainda não são mútuos.
		void (async () => {
			const [roommates, mutuals] = await Promise.all([getRoommates(), getMutuals()]);
			const mutualSet = new Set([...mutuals, ...following]);
			const candidates = roommates.filter((r) => !mutualSet.has(r));
			const profiles = await getProfiles(candidates);
			suggestions = [...profiles.entries()]
				.filter(([, p]) => p.handle)
				.map(([uid, profile]) => ({ uid, profile }))
				.slice(0, 8);
		})();
		// Convites de grupos pendentes.
		void myCrewInvites()
			.then(async (invites) => {
				const inviters = await getProfiles(invites.map((i) => i.room.createdBy));
				crewInvites = invites.map((i) => ({
					roomId: i.roomId,
					name: i.room.name || 'Grupo sem nome',
					inviterName:
						inviters.get(i.room.createdBy)?.displayName ??
						inviters.get(i.room.createdBy)?.handle ??
						'Alguém'
				}));
			})
			.catch(() => {});
		return () => {
			unsubFollowing();
			unsubFollowers();
		};
	});

	async function searchHandle() {
		const handle = searchInput.trim();
		if (!handle) return;
		searchResult = (await findUidByHandle(handle)) ? 'found' : 'empty';
	}

	const mutualSet = $derived(new Set(following.filter((u) => followers.includes(u))));

	function personName(uid: string): string {
		const p = connectionProfiles.get(uid);
		return p?.displayName || p?.handle || uid.slice(0, 8);
	}
	function personHandle(uid: string): string {
		return connectionProfiles.get(uid)?.handle ?? '';
	}

	$effect(() => {
		const u = $user;
		if (!u) {
			profile = null;
			return;
		}
		void ensureProfile(u);
		return subscribeProfile(u.uid, (p) => {
			profile = p;
			if (p) nameInput = p.displayName;
		});
	});

	const isGoogle = $derived(!!$user && !$user.isAnonymous);
	const needsHandle = $derived(isGoogle && profile && !profile.handle);

	async function saveName() {
		const name = nameInput.trim();
		if (!name || name === profile?.displayName) {
			editingName = false;
			return;
		}
		await updateProfile({ displayName: name });
		editingName = false;
	}

	async function saveHandle() {
		busy = true;
		feedback = '';
		try {
			const handle = await claimHandle(handleInput);
			feedback = `Pronto! Seu perfil é /@${handle}`;
		} catch (e) {
			feedback = e instanceof Error ? e.message : 'Não foi possível reservar esse @';
		} finally {
			busy = false;
		}
	}

	async function setVisibility(key: 'libraryVisibility' | 'reviewVisibility', value: string) {
		await updateSettings({ [key]: value as Visibility });
	}

	async function toggleShare() {
		if (!profile) return;
		await updateSettings({ shareLikesWithDuos: !profile.settings.shareLikesWithDuos });
	}

	async function answerCrewInvite(roomId: string, accept: boolean) {
		crewInvites = crewInvites.filter((i) => i.roomId !== roomId);
		if (accept) {
			await acceptCrew(roomId);
			void goto(resolve('/room/[roomId]', { roomId }));
		} else {
			await declineCrew(roomId);
		}
	}

	async function submitCrew() {
		if (!crewName.trim() || crewPicked.size < 2 || crewPicked.size > 7 || crewBusy) return;
		crewBusy = true;
		try {
			const crewId = await createCrew(crewName.trim(), [...crewPicked]);
			void goto(resolve('/room/[roomId]', { roomId: crewRoomId(crewId, 'movie') }));
		} catch (e) {
			feedback = e instanceof Error ? e.message : 'Não foi possível criar o grupo';
			crewBusy = false;
		}
	}
</script>

<svelte:head>
	<title>Meu perfil — Movie Match</title>
</svelte:head>

<main>
	{#if !$user}
		<p class="muted">Carregando…</p>
	{:else if profile}
		<header class="card">
			{#if profile.photoURL}
				<img class="avatar" src={profile.photoURL} alt="" />
			{:else}
				<span class="avatar placeholder">
					{(profile.displayName || '?').charAt(0).toUpperCase()}
				</span>
			{/if}
			<div class="identity">
				{#if editingName}
					<div class="name-edit">
						<input bind:value={nameInput} maxlength="50" />
						<button onclick={saveName}>Salvar</button>
					</div>
				{:else}
					<h1>
						{profile.displayName || 'Sem nome'}
						{#if isGoogle}
							<button class="tiny" onclick={() => (editingName = true)}>✎</button>
						{/if}
					</h1>
				{/if}
				{#if profile.handle}
					<p class="handle">@{profile.handle}</p>
				{/if}
			</div>
		</header>

		{#if !isGoogle}
			<div class="cta">
				<p>Seu perfil é anônimo e pode se perder ao limpar o navegador.</p>
				<button onclick={() => void goto(resolve(`/login?next=${'/me'}`))}>
					Entre ou crie uma conta para não perder seu perfil
				</button>
			</div>
		{:else if needsHandle}
			<div class="cta">
				<h2>Escolha seu @</h2>
				<p>
					É como as pessoas vão te encontrar. Letras minúsculas, números e _ — 3 a 20 caracteres.
				</p>
				<div class="name-edit">
					<input
						bind:value={handleInput}
						oninput={() => (handleInput = normalizeHandle(handleInput))}
						placeholder="ex.: igor_1990"
						maxlength="20"
					/>
					<button onclick={saveHandle} disabled={busy || !isValidHandle(handleInput)}>
						Reservar
					</button>
				</div>
			</div>
		{/if}

		{#if feedback}
			<p class="feedback">{feedback}</p>
		{/if}

		<div class="stats">
			<span><strong>{profile.stats.likes}</strong> curtidas</span>
			<span><strong>{profile.stats.superLikes}</strong> super-likes</span>
			<span><strong>{profile.stats.matches}</strong> matches</span>
			<span><strong>{profile.stats.watched}</strong> assistidos</span>
		</div>

		<TasteCard uid={$user.uid} />

		<nav class="tabs">
			<button class:active={tab === 'library'} onclick={() => (tab = 'library')}>Curtidos</button>
			<button class:active={tab === 'watched'} onclick={() => (tab = 'watched')}>
				Assistidos
			</button>
			<button class:active={tab === 'connections'} onclick={() => (tab = 'connections')}>
				Conexões
			</button>
		</nav>

		{#if tab === 'library'}
			<LibraryGrid uid={$user.uid} canRemove />
		{:else if tab === 'watched'}
			<WatchedGrid uid={$user.uid} />
		{:else}
			<div class="name-edit">
				<input
					bind:value={searchInput}
					placeholder="Buscar por @handle"
					onkeydown={(e) => e.key === 'Enter' && void searchHandle()}
				/>
				<button onclick={() => void searchHandle()}>Buscar</button>
			</div>
			{#if searchResult === 'found'}
				<p>
					Encontrado:
					<a href={resolve('/u/[handle]', { handle: normalizeHandle(searchInput) })}>
						@{normalizeHandle(searchInput)}
					</a>
				</p>
			{:else if searchResult === 'empty'}
				<p class="muted">Ninguém com @{normalizeHandle(searchInput)} por aqui ainda.</p>
			{/if}

			{#snippet personLink(uid: string, extra: string)}
				<li>
					{#if personHandle(uid)}
						<a href={resolve('/u/[handle]', { handle: personHandle(uid) })}>
							{personName(uid)}
						</a>
					{:else}
						{personName(uid)}
					{/if}
					{#if extra}<span class="mutual">{extra}</span>{/if}
				</li>
			{/snippet}

			{#if crewInvites.length}
				<h2 class="section">Convites de grupos</h2>
				<ul class="people">
					{#each crewInvites as invite (invite.roomId)}
						<li class="invite-row">
							<span><strong>{invite.name}</strong> — convite de {invite.inviterName}</span>
							<span class="invite-actions">
								<button onclick={() => void answerCrewInvite(invite.roomId, true)}>
									Aceitar
								</button>
								<button class="decline" onclick={() => void answerCrewInvite(invite.roomId, false)}>
									Recusar
								</button>
							</span>
						</li>
					{/each}
				</ul>
			{/if}

			{#if mutualSet.size >= 2}
				{#if showCreateCrew}
					<div class="crew-form">
						<input bind:value={crewName} placeholder="Nome do grupo" maxlength="40" />
						{#each [...mutualSet] as uid (uid)}
							<label class="crew-pick">
								<input
									type="checkbox"
									checked={crewPicked.has(uid)}
									onchange={() => {
										const next = new Set(crewPicked);
										if (next.has(uid)) next.delete(uid);
										else next.add(uid);
										crewPicked = next;
									}}
								/>
								{personName(uid)}
							</label>
						{/each}
						<button
							onclick={() => void submitCrew()}
							disabled={crewBusy || !crewName.trim() || crewPicked.size < 2}
						>
							{crewBusy ? 'Criando…' : `Criar grupo (${crewPicked.size + 1} pessoas)`}
						</button>
						<p class="muted">De 3 a 8 pessoas; cada convidado precisa aceitar.</p>
					</div>
				{:else}
					<button class="crew-toggle" onclick={() => (showCreateCrew = true)}>
						+ Criar grupo
					</button>
				{/if}
			{/if}

			{#if mutualSet.size}
				<h2 class="section">Duplas</h2>
				<ul class="people">
					{#each [...mutualSet] as uid (uid)}
						{@render personLink(uid, '')}
					{/each}
				</ul>
			{/if}

			{#if following.length}
				<h2 class="section">Seguindo</h2>
				<ul class="people">
					{#each following as uid (uid)}
						{@render personLink(uid, followers.includes(uid) ? 'mútuo' : '')}
					{/each}
				</ul>
			{/if}

			{#if followers.length}
				<h2 class="section">Seguidores</h2>
				<ul class="people">
					{#each followers as uid (uid)}
						{@render personLink(uid, !following.includes(uid) ? 'seguir de volta' : '')}
					{/each}
				</ul>
			{/if}

			{#if suggestions.length}
				<h2 class="section">Pessoas das suas salas</h2>
				<ul class="people">
					{#each suggestions as s (s.uid)}
						<li>
							<a href={resolve('/u/[handle]', { handle: s.profile.handle ?? '' })}>
								{s.profile.displayName || s.profile.handle}
							</a>
						</li>
					{/each}
				</ul>
			{/if}

			{#if !following.length && !followers.length && !suggestions.length}
				<p class="muted">Sem conexões ainda — compartilhe seu @ ou busque alguém pelo handle.</p>
			{/if}
		{/if}

		{#if isGoogle}
			<a class="import-link" href={resolve('/import')}>⇪ Importar histórico (Letterboxd / IMDb)</a>
			<details class="settings">
				<summary>Privacidade</summary>
				<label>
					Biblioteca
					<select
						value={profile.settings.libraryVisibility}
						onchange={(e) => void setVisibility('libraryVisibility', e.currentTarget.value)}
					>
						<option value="private">Privada</option>
						<option value="mutuals">Só conexões mútuas</option>
						<option value="public">Pública</option>
					</select>
				</label>
				<label class="row">
					<input
						type="checkbox"
						checked={profile.settings.shareLikesWithDuos}
						onchange={() => void toggleShare()}
					/>
					Usar minhas curtidas para encontrar matches com minhas duplas
				</label>
				<label>
					Reviews
					<select
						value={profile.settings.reviewVisibility}
						onchange={(e) => void setVisibility('reviewVisibility', e.currentTarget.value)}
					>
						<option value="private">Privadas</option>
						<option value="mutuals">Só conexões mútuas</option>
						<option value="public">Públicas</option>
					</select>
				</label>
			</details>
		{/if}
	{:else}
		<p class="muted">Entrando…</p>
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
		gap: 1.25rem;
	}
	.card {
		display: flex;
		align-items: center;
		gap: 1rem;
	}
	.avatar {
		width: 4rem;
		height: 4rem;
		border-radius: 50%;
		object-fit: cover;
	}
	.avatar.placeholder {
		display: flex;
		align-items: center;
		justify-content: center;
		background: #333;
		font-size: 1.6rem;
		font-weight: 700;
	}
	h1 {
		font-size: 1.4rem;
		margin: 0;
	}
	.handle {
		color: #e50914;
		margin: 0.15rem 0 0;
		font-size: 0.9rem;
	}
	.tiny {
		border: none;
		background: none;
		color: #888;
		cursor: pointer;
		font-size: 0.8rem;
	}
	.name-edit {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.5rem;
	}
	.name-edit input {
		flex: 1;
		padding: 0.5rem;
		border: 1px solid #444;
		border-radius: 0.5rem;
		background: #1c1c1c;
		color: #eee;
	}
	.name-edit button {
		padding: 0.5rem 0.9rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
	}
	.name-edit button:disabled {
		opacity: 0.5;
	}
	.cta {
		background: linear-gradient(135deg, rgba(229, 9, 20, 0.12), transparent 60%);
		border: 1px solid #3a2023;
		border-radius: 0.75rem;
		padding: 1rem;
	}
	.cta h2 {
		margin: 0 0 0.4rem;
		font-size: 1rem;
	}
	.cta p {
		color: #aaa;
		font-size: 0.85rem;
		margin: 0 0 0.75rem;
	}
	.cta > button {
		width: 100%;
		padding: 0.7rem;
		border: none;
		border-radius: 0.5rem;
		background: #fff;
		color: #333;
		font-weight: 600;
		cursor: pointer;
	}
	.stats {
		display: flex;
		gap: 1rem;
		flex-wrap: wrap;
		color: #999;
		font-size: 0.8rem;
	}
	.stats strong {
		color: #eee;
	}
	.tabs {
		display: flex;
		gap: 0.5rem;
	}
	.tabs button {
		flex: 1;
		padding: 0.5rem;
		border: 1px solid #333;
		border-radius: 0.5rem;
		background: transparent;
		color: #999;
		cursor: pointer;
		font-size: 0.85rem;
	}
	.tabs button.active {
		border-color: #e50914;
		color: #eee;
		background: rgba(229, 9, 20, 0.1);
	}
	.settings {
		font-size: 0.85rem;
		color: #aaa;
	}
	.settings summary {
		cursor: pointer;
		color: #bbb;
		margin-bottom: 0.5rem;
	}
	.settings label {
		display: block;
		margin-top: 0.75rem;
		font-size: 0.8rem;
	}
	.settings label.row {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.settings select {
		display: block;
		margin-top: 0.3rem;
		background: #1c1c1c;
		color: #eee;
		border: 1px solid #444;
		border-radius: 0.4rem;
		padding: 0.4rem;
	}
	.muted {
		color: #777;
		font-size: 0.9rem;
	}
	.import-link {
		display: block;
		text-align: center;
		padding: 0.6rem;
		border: 1px dashed #444;
		border-radius: 0.5rem;
		color: #ccc;
		text-decoration: none;
		font-size: 0.85rem;
	}
	.import-link:hover {
		border-color: #e50914;
		color: #eee;
	}
	.section {
		font-size: 0.95rem;
		margin: 0.5rem 0 0;
	}
	.people {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
		font-size: 0.9rem;
	}
	.people a {
		color: #eee;
	}
	.mutual {
		margin-left: 0.5rem;
		font-size: 0.75rem;
		color: #4ade80;
	}
	.invite-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.5rem;
	}
	.invite-actions {
		display: flex;
		gap: 0.4rem;
	}
	.invite-actions button {
		border: 1px solid #555;
		border-radius: 0.4rem;
		background: transparent;
		color: #ccc;
		font-size: 0.75rem;
		padding: 0.3rem 0.6rem;
		cursor: pointer;
	}
	.invite-actions .decline {
		border-color: #e50914;
		color: #e50914;
	}
	.crew-toggle {
		border: 1px dashed #444;
		border-radius: 0.5rem;
		background: transparent;
		color: #ccc;
		padding: 0.6rem;
		width: 100%;
		cursor: pointer;
		font-size: 0.85rem;
	}
	.crew-form {
		display: flex;
		flex-direction: column;
		gap: 0.5rem;
		border: 1px solid #333;
		border-radius: 0.75rem;
		padding: 0.75rem;
	}
	.crew-form > input {
		padding: 0.5rem;
		border: 1px solid #444;
		border-radius: 0.5rem;
		background: #1c1c1c;
		color: #eee;
	}
	.crew-pick {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.85rem;
		color: #ccc;
	}
	.crew-form > button {
		padding: 0.6rem;
		border: none;
		border-radius: 0.5rem;
		background: #e50914;
		color: #fff;
		font-weight: 600;
		cursor: pointer;
	}
	.crew-form > button:disabled {
		opacity: 0.5;
	}
	.crew-form .muted {
		font-size: 0.75rem;
		margin: 0;
	}
	.feedback {
		color: #4ade80;
		font-size: 0.85rem;
		margin: 0;
	}
</style>
