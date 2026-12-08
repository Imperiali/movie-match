import { browser } from '$app/env';

export interface LocalRoom {
	roomId: string;
	code: string;
	mediaType: 'movie' | 'tv';
	nickname?: string;
	joinedAtMillis: number;
}

const KEY = 'movie-match:rooms';
const MAX = 20;

export function rememberRoom(room: Omit<LocalRoom, 'joinedAtMillis'>): void {
	if (!browser) return;
	const rooms = getLocalRooms().filter((r) => r.roomId !== room.roomId);
	rooms.unshift({ ...room, joinedAtMillis: Date.now() });
	localStorage.setItem(KEY, JSON.stringify(rooms.slice(0, MAX)));
}

export function getLocalRooms(): LocalRoom[] {
	if (!browser) return [];
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '[]') as LocalRoom[];
	} catch {
		return [];
	}
}
