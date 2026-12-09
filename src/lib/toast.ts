import { writable } from 'svelte/store';

export interface Toast {
	id: number;
	message: string;
	variant: 'info' | 'success' | 'error';
}

export const toasts = writable<Toast[]>([]);

let nextId = 0;

export function toast(message: string, variant: Toast['variant'] = 'info', ms = 3500) {
	const id = ++nextId;
	toasts.update((t) => [...t, { id, message, variant }]);
	setTimeout(() => toasts.update((t) => t.filter((x) => x.id !== id)), ms);
}
