import type { Timestamp } from 'firebase/firestore';

export type MediaType = 'movie' | 'tv';
export type RoomMode = 'single_session' | 'continuous';
export type SwipeDirection = 'right' | 'left' | 'up';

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
}
