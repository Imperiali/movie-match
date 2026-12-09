import type { Timestamp } from 'firebase/firestore';

export type MediaType = 'movie' | 'tv';
export type RoomMode = 'single_session' | 'continuous';
export type SwipeDirection = 'right' | 'left' | 'up';
export type RoomKind = 'group' | 'duo' | 'crew';
export type DeckOrder = 'personalized' | 'discovery';
export type Visibility = 'private' | 'mutuals' | 'public';
export type WatchedSource = 'app' | 'letterboxd' | 'imdb' | 'trakt';

export interface RoomFilters {
	genres: number[];
	minYear?: number;
	minRating?: number;
	providers?: number[];
	language?: string;
}

export interface Room {
	code: string;
	createdBy: string;
	createdAt: Timestamp;
	lastActivityAt: Timestamp;
	status: 'open' | 'finished';
	mode: RoomMode;
	mediaType: MediaType;
	matchRule: 'two';
	recycleAfterDays: number;
	filters: RoomFilters;
	kind?: RoomKind; // ausente = 'group' (salas antigas)
	name?: string;
	participants?: string[]; // duo: [uidMenor, uidMaior]; crew: 3–8 uids
	invited?: string[]; // só em crew — convites pendentes
	crewId?: string; // só em crew — agrupa as salas de filmes e séries
	deckOrder?: DeckOrder; // ausente = 'personalized'
	includeWatched?: boolean; // deck inclui títulos já assistidos
}

export interface Member {
	nickname: string;
	joinedAt: Timestamp;
	isActive: boolean;
	lastSeenAt?: Timestamp;
}

export interface Swipe {
	uid: string;
	movieId: number;
	direction: SwipeDirection;
	createdAt: Timestamp;
	title?: string; // denormalizado p/ exibir super-likes
	posterPath?: string;
}

export interface WatchProvider {
	providerId: number;
	name: string;
	logoPath: string;
}

export interface RoomMatch {
	movieId: number;
	title: string;
	posterPath: string;
	voterIds: string[];
	providers: WatchProvider[];
	matchedAt: Timestamp;
	watched: boolean;
	watchedAt?: Timestamp;
	origin?: 'swipe' | 'library' | 'watched'; // ausente = 'swipe' (matches antigos)
	watchedBy?: string[];
	ratedBy?: string[]; // quem já avaliou — revela notas quando ⊇ watchedBy
	ratingsRevealed?: boolean;
	queuedAt?: Timestamp;
	dismissedBy?: string[];
}

export interface UserProfile {
	displayName: string;
	photoURL?: string;
	handle?: string; // só contas reais (não anônimas); reservado em handles/{handle}
	isAnonymous: boolean;
	createdAt: Timestamp;
	settings: {
		libraryVisibility: Visibility;
		shareLikesWithDuos: boolean;
		reviewVisibility: Visibility;
	};
	stats: { likes: number; superLikes: number; matches: number; watched: number };
	backfilledAt?: Timestamp;
}

export interface UserRoom {
	code: string;
	mediaType: MediaType;
	joinedAt: Timestamp;
	kind?: RoomKind;
	crewId?: string; // só em crew — agrupa as salas no painel
	name?: string; // só em crew — nome do grupo
	pinned?: boolean;
	archived?: boolean;
	lastSeenMatchesAt?: Timestamp;
}

export interface LibraryEntry {
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	posterPath: string;
	genreIds: number[];
	year?: number;
	voteAverage?: number;
	superLiked: boolean;
	likeCount: number;
	sourceRoomIds: string[];
	firstLikedAt: Timestamp;
	lastLikedAt: Timestamp;
}

export interface WatchedEntry {
	tmdbId: number;
	mediaType: MediaType;
	title: string;
	posterPath: string;
	watchedAt: Timestamp;
	dateUnknown?: boolean; // importado sem data (ex.: letterboxd watched.csv)
	withUids?: string[]; // com quem assistiu (membros da sala de origem)
	providerId?: number;
	rewatchCount?: number;
	rating?: number; // 0,5–5
	comment?: string; // até 1.000 chars
	spoiler?: boolean;
	visibility: Visibility; // da review (nota + comentário)
	source: WatchedSource;
	roomIds?: string[]; // salas onde o match virou assistido
	importId?: string;
	updatedAt?: Timestamp;
}

export interface MatchRating {
	rating: number; // 0,5–5
	ratedAt: Timestamp;
}

export interface MatchComment {
	uid: string;
	text: string; // até 500 chars
	spoiler: boolean;
	replyToId?: string;
	nickname?: string;
	createdAt: Timestamp;
	editedAt?: Timestamp;
}

export interface TasteProfile {
	swipes: number;
	likes: number;
	superLikes: number;
	dislikes: number;
	genreScores: Record<string, number>;
	decadeScores: Record<string, number>;
	languageScores: Record<string, number>;
	providerScores: Record<string, number>;
	ratingSum: number; // soma da nota TMDB dos curtidos (média = ratingSum / likes)
	updatedAt: Timestamp;
}
