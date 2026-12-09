<script lang="ts">
	import { resolve } from '$app/paths';
	import { logout, user } from '#lib/firebase/auth';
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
	import Avatar from '#lib/components/ui/Avatar.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import Button from '#lib/components/ui/Button.svelte';
	import Input from '#lib/components/ui/Input.svelte';
	import Sheet from '#lib/components/ui/Sheet.svelte';
	import Skeleton from '#lib/components/ui/Skeleton.svelte';
	import type { UserProfile, Visibility } from '#lib/types';

	let profile = $state<UserProfile | null>(null);
	let tab = $state<'library' | 'watched' | 'connections'>('library');
	let showEditName = $state(false);
	let nameInput = $state('');
	let handleInput = $state('');
	let feedback = $state('');
	let busy = $state(false);
	let showSettings = $state(false);
	let shared = $state(false);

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

	const isAccount = $derived(!!$user && !$user.isAnonymous);
	const needsHandle = $derived(isAccount && profile && !profile.handle);

	async function saveName() {
		const name = nameInput.trim();
		if (name && name !== profile?.displayName) await updateProfile({ displayName: name });
		showEditName = false;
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

	async function shareProfile() {
		if (!profile?.handle) return;
		const url = `${location.origin}/u/${profile.handle}`;
		if (navigator.share) {
			await navigator.share({ title: 'Movie Match', url }).catch(() => {});
		} else {
			await navigator.clipboard.writeText(url);
			shared = true;
			setTimeout(() => (shared = false), 2000);
		}
	}

	async function handleLogout() {
		await logout();
		void goto(resolve('/'));
	}
</script>

<svelte:head>
	<title>Meu perfil — Movie Match</title>
</svelte:head>

<main>
	{#if !$user}
		<div class="hero loading" aria-label="Carregando">
			<Skeleton width="88px" circle />
			<div class="hero-id">
				<Skeleton width="9rem" height="1.4rem" />
				<Skeleton width="5rem" height="0.9rem" />
			</div>
		</div>
	{:else if profile}
		<header class="hero">
			<Avatar src={profile.photoURL} name={profile.displayName} size="lg" />
			<div class="hero-id">
				<h1>{profile.displayName || 'Sem nome'}</h1>
				{#if profile.handle}
					<p class="handle">@{profile.handle}</p>
				{/if}
			</div>
			<div class="hero-actions">
				{#if profile.handle}
					<Button variant="icon" size="sm" onclick={() => void shareProfile()} aria-label="Compartilhar perfil">
						{shared ? '✓' : '⤴'}
					</Button>
				{/if}
				{#if isAccount}
					<Button
						variant="icon"
						size="sm"
						onclick={() => (showEditName = true)}
						aria-label="Editar nome"
					>
						✎
					</Button>
				{/if}
			</div>
		</header>

		<div class="stats">
			<div class="stat"><strong>{profile.stats.likes}</strong><span>curtidas</span></div>
			<div class="stat"><strong>{profile.stats.superLikes}</strong><span>super-likes</span></div>
			<div class="stat"><strong>{profile.stats.matches}</strong><span>matches</span></div>
			<div class="stat"><strong>{profile.stats.watched}</strong><span>assistidos</span></div>
		</div>

		{#if !isAccount}
			<div class="cta">
				<p>Seu perfil é anônimo e pode se perder ao limpar o navegador.</p>
				<Button full onclick={() => void goto(resolve('/login?next=/me'))}>
					Entre ou crie uma conta para não perder seu perfil
				</Button>
			</div>
		{:else if needsHandle}
			<div class="cta">
				<h2>Escolha seu @</h2>
				<p>
					É como as pessoas vão te encontrar. Letras minúsculas, números e _ — 3 a 20 caracteres.
				</p>
				<div class="row">
					<Input
						bind:value={handleInput}
						oninput={() => (handleInput = normalizeHandle(handleInput))}
						placeholder="ex.: igor_1990"
						maxlength={20}
					/>
					<Button onclick={saveHandle} disabled={busy || !isValidHandle(handleInput)}>
						Reservar
					</Button>
				</div>
			</div>
		{/if}

		{#if feedback}
			<p class="feedback">{feedback}</p>
		{/if}

		<TasteCard uid={$user.uid} />

		<div class="tabs" role="tablist">
			<button
				role="tab"
				aria-selected={tab === 'library'}
				class:active={tab === 'library'}
				onclick={() => (tab = 'library')}
			>
				Curtidos
			</button>
			<button
				role="tab"
				aria-selected={tab === 'watched'}
				class:active={tab === 'watched'}
				onclick={() => (tab = 'watched')}
			>
				Assistidos
			</button>
			<button
				role="tab"
				aria-selected={tab === 'connections'}
				class:active={tab === 'connections'}
				onclick={() => (tab = 'connections')}
			>
				Conexões
				{#if crewInvites.length}<Badge>{crewInvites.length}</Badge>{/if}
			</button>
		</div>

		{#if tab === 'library'}
			<LibraryGrid uid={$user.uid} canRemove />
		{:else if tab === 'watched'}
			<WatchedGrid uid={$user.uid} />
		{:else}
			<div class="row">
				<Input
					bind:value={searchInput}
					placeholder="Buscar por @handle"
					onkeydown={(e) => e.key === 'Enter' && void searchHandle()}
				/>
				<Button variant="ghost" onclick={() => void searchHandle()}>Buscar</Button>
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
								<Button size="sm" onclick={() => void answerCrewInvite(invite.roomId, true)}>
									Aceitar
								</Button>
								<Button
									size="sm"
									variant="danger"
									onclick={() => void answerCrewInvite(invite.roomId, false)}
								>
									Recusar
								</Button>
							</span>
						</li>
					{/each}
				</ul>
			{/if}

			{#if mutualSet.size >= 2}
				{#if showCreateCrew}
					<div class="crew-form">
						<Input bind:value={crewName} placeholder="Nome do grupo" maxlength={40} />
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
						<Button
							onclick={() => void submitCrew()}
							disabled={crewBusy || !crewName.trim() || crewPicked.size < 2}
						>
							{crewBusy ? 'Criando…' : `Criar grupo (${crewPicked.size + 1} pessoas)`}
						</Button>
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
				<div class="empty-state">
					<span aria-hidden="true">👥</span>
					<p>Sem conexões ainda</p>
					<p class="muted">Compartilhe seu @ ou busque alguém pelo handle.</p>
				</div>
			{/if}
		{/if}

		{#if isAccount}
			<button class="settings-link" onclick={() => (showSettings = true)}>
				⚙ Configurações e privacidade
			</button>
		{/if}
	{:else}
		<p class="muted">Entrando…</p>
	{/if}
</main>

<Sheet open={showEditName} title="Editar nome" onclose={() => (showEditName = false)}>
	<Input label="Nome de exibição" bind:value={nameInput} maxlength={50} />
	<Button full onclick={saveName}>Salvar</Button>
</Sheet>

{#if profile}
	<Sheet open={showSettings} title="Configurações" onclose={() => (showSettings = false)}>
		<a class="menu-item" href={resolve('/import')}>⇪ Importar histórico (Letterboxd / IMDb)</a>

		<h3 class="sheet-section">Privacidade</h3>
		<label class="setting">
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
		<label class="setting">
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
		<label class="setting row">
			<input
				type="checkbox"
				checked={profile.settings.shareLikesWithDuos}
				onchange={() => void toggleShare()}
			/>
			Usar minhas curtidas para encontrar matches com minhas duplas
		</label>

		<Button full variant="danger" onclick={() => void handleLogout()}>Sair da conta</Button>
	</Sheet>
{/if}

<style>
	main {
		max-width: var(--content-max);
		margin: 0 auto;
		padding: var(--space-4);
		color: var(--text);
		display: flex;
		flex-direction: column;
		gap: var(--space-5);
	}
	.hero {
		display: flex;
		align-items: center;
		gap: var(--space-4);
		padding: var(--space-5) var(--space-4);
		background:
			radial-gradient(120% 160% at 0% 0%, var(--accent-soft), transparent 55%),
			var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
	}
	.hero.loading {
		min-height: 8rem;
	}
	.hero-id {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-1);
	}
	.hero-id h1 {
		font-size: var(--text-xl);
		margin: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.handle {
		color: var(--accent);
		margin: 0;
		font-size: var(--text-sm);
	}
	.hero-actions {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
	}
	.stats {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--space-2);
	}
	.stat {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: var(--space-3) var(--space-1);
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
	}
	.stat strong {
		font-size: var(--text-lg);
	}
	.stat span {
		font-size: var(--text-xs);
		color: var(--text-muted);
		text-align: center;
	}
	.cta {
		background: linear-gradient(135deg, var(--accent-soft), transparent 60%);
		border: 1px solid #3a2023;
		border-radius: var(--radius-lg);
		padding: var(--space-4);
	}
	.cta h2 {
		margin: 0 0 var(--space-2);
		font-size: var(--text-base);
	}
	.cta p {
		color: var(--text-muted);
		font-size: var(--text-sm);
		margin: 0 0 var(--space-3);
	}
	.row {
		display: flex;
		gap: var(--space-2);
		align-items: flex-start;
	}
	.row :global(.field) {
		flex: 1;
		margin-bottom: 0;
	}
	.tabs {
		display: flex;
		gap: var(--space-1);
		background: var(--surface-2);
		border-radius: var(--radius-md);
		padding: var(--space-1);
	}
	.tabs button {
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: var(--space-1);
		padding: var(--space-2);
		border: none;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--text-muted);
		cursor: pointer;
		font-size: var(--text-sm);
		font-weight: 600;
		min-height: 40px;
	}
	.tabs button.active {
		background: var(--surface-3);
		color: var(--text);
	}
	.muted {
		color: var(--text-faint);
		font-size: var(--text-sm);
	}
	.settings-link {
		display: block;
		text-align: center;
		padding: var(--space-3);
		border: 1px dashed var(--border-strong);
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--text-muted);
		font-size: var(--text-sm);
		cursor: pointer;
		min-height: 44px;
	}
	.settings-link:hover {
		border-color: var(--accent);
		color: var(--text);
	}
	.section {
		font-size: var(--text-base);
		margin: var(--space-2) 0 0;
	}
	.people {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		font-size: var(--text-sm);
	}
	.people a {
		color: var(--text);
	}
	.mutual {
		margin-left: var(--space-2);
		font-size: var(--text-xs);
		color: var(--success);
	}
	.invite-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-2);
		flex-wrap: wrap;
	}
	.invite-actions {
		display: flex;
		gap: var(--space-2);
	}
	.crew-toggle {
		border: 1px dashed var(--border-strong);
		border-radius: var(--radius-md);
		background: transparent;
		color: var(--text-muted);
		padding: var(--space-3);
		width: 100%;
		cursor: pointer;
		font-size: var(--text-sm);
		min-height: 44px;
	}
	.crew-toggle:hover {
		border-color: var(--accent);
		color: var(--text);
	}
	.crew-form {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		border: 1px solid var(--border);
		border-radius: var(--radius-lg);
		padding: var(--space-3);
	}
	.crew-pick {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		font-size: var(--text-sm);
		color: var(--text-muted);
		min-height: 36px;
	}
	.crew-form .muted {
		font-size: var(--text-xs);
		margin: 0;
	}
	.feedback {
		color: var(--success);
		font-size: var(--text-sm);
		margin: 0;
	}
	.empty-state {
		text-align: center;
		padding: var(--space-6) var(--space-4);
		border: 1px dashed var(--border);
		border-radius: var(--radius-lg);
		color: var(--text-muted);
	}
	.empty-state span {
		font-size: 2rem;
	}
	.empty-state p {
		margin: var(--space-2) 0 0;
	}
	.empty-state .muted {
		font-size: var(--text-xs);
	}
	.menu-item {
		display: block;
		padding: var(--space-3);
		border: 1px solid var(--border);
		border-radius: var(--radius-md);
		color: var(--text);
		text-decoration: none;
		font-size: var(--text-sm);
		margin-bottom: var(--space-4);
	}
	.menu-item:hover {
		border-color: var(--accent);
	}
	.sheet-section {
		font-size: var(--text-sm);
		color: var(--text-muted);
		text-transform: uppercase;
		letter-spacing: 0.08em;
		margin: 0 0 var(--space-3);
	}
	.setting {
		display: block;
		margin-bottom: var(--space-3);
		font-size: var(--text-sm);
	}
	.setting.row {
		display: flex;
		align-items: center;
		gap: var(--space-2);
	}
	.setting select {
		display: block;
		width: 100%;
		margin-top: var(--space-1);
		background: var(--surface-2);
		color: var(--text);
		border: 1px solid var(--border-strong);
		border-radius: var(--radius-sm);
		padding: var(--space-2);
		min-height: 44px;
	}
</style>
