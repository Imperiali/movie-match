import { writable } from 'svelte/store';

export interface ToastAction {
	label: string;
	onClick: () => void;
}

export interface Toast {
	id: number;
	message: string;
	variant: 'info' | 'success' | 'error';
	action?: ToastAction;
}

export const toasts = writable<Toast[]>([]);

let nextId = 0;

export function dismiss(id: number) {
	toasts.update((t) => t.filter((x) => x.id !== id));
}

export function toast(
	message: string,
	variant: Toast['variant'] = 'info',
	ms = 3500,
	action?: ToastAction
) {
	const id = ++nextId;
	toasts.update((t) => [...t, { id, message, variant, action }].slice(-3));
	setTimeout(() => dismiss(id), ms);
}
