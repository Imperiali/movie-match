import type { MediaType, WatchedSource } from '#lib/types';

export interface ImportedItem {
	/** Chave do casamento: imdb id exato ou nome+ano para busca. */
	key: string;
	title: string;
	year?: number;
	imdbId?: string;
	mediaType?: MediaType; // IMDb informa o tipo; Letterboxd é sempre filme
	watchedAt?: Date;
	dateUnknown?: boolean;
	rating?: number; // 0,5–5 já convertido
	review?: string;
	rewatchCount?: number;
	isWatchlist?: boolean;
}

export type ImportSource = Extract<WatchedSource, 'letterboxd' | 'imdb'>;

/** Parser CSV mínimo com suporte a campos entre aspas e quebras de linha. */
export function parseCsv(text: string): Record<string, string>[] {
	const rows: string[][] = [];
	let field = '';
	let row: string[] = [];
	let inQuotes = false;
	for (let i = 0; i < text.length; i++) {
		const c = text[i];
		if (inQuotes) {
			if (c === '"') {
				if (text[i + 1] === '"') {
					field += '"';
					i++;
				} else inQuotes = false;
			} else field += c;
		} else if (c === '"') {
			inQuotes = true;
		} else if (c === ',') {
			row.push(field);
			field = '';
		} else if (c === '\n' || c === '\r') {
			if (c === '\r' && text[i + 1] === '\n') i++;
			row.push(field);
			field = '';
			if (row.length > 1 || row[0] !== '') rows.push(row);
			row = [];
		} else field += c;
	}
	row.push(field);
	if (row.length > 1 || row[0] !== '') rows.push(row);
	const [header, ...data] = rows;
	if (!header) return [];
	const cols = header.map((h) => h.trim());
	return data.map((r) => Object.fromEntries(cols.map((col, i) => [col, r[i] ?? ''])));
}

function toDate(value: string | undefined): Date | undefined {
	if (!value) return undefined;
	const d = new Date(value);
	return Number.isNaN(d.getTime()) ? undefined : d;
}

function toRating(value: string | undefined, scale: '5' | '10'): number | undefined {
	const n = Number(value);
	if (!Number.isFinite(n) || n <= 0) return undefined;
	const stars = scale === '10' ? n / 2 : n;
	if (stars < 0.5 || stars > 5) return undefined;
	return Math.round(stars * 2) / 2;
}

const YEAR_RE = /\b(19|20)\d{2}\b/;

function yearOf(value: string | undefined): number | undefined {
	const match = value?.match(YEAR_RE);
	return match ? Number(match[0]) : undefined;
}

/**
 * Extrai os itens dos CSVs do ZIP do Letterboxd. watched.csv marca sem data;
 * diary.csv tem data/nota/rewatch; ratings.csv e reviews.csv complementam;
 * watchlist.csv vai para "Quero ver" se o usuário ligar a opção.
 */
export function parseLetterboxd(files: Map<string, string>): ImportedItem[] {
	const byTitle = new Map<string, ImportedItem>();

	const keyFor = (row: Record<string, string>): string =>
		`${(row.Name ?? row.Film ?? '').trim()}|${row.Year ?? ''}`;

	const upsert = (row: Record<string, string>, patch: Partial<ImportedItem>) => {
		const key = keyFor(row);
		const title = (row.Name ?? row.Film ?? '').trim();
		if (!title) return;
		const item = byTitle.get(key) ?? {
			key,
			title,
			year: yearOf(row.Year),
			mediaType: 'movie' as const
		};
		byTitle.set(key, { ...item, ...patch });
	};

	for (const row of parseCsv(files.get('watched.csv') ?? '')) {
		upsert(row, { dateUnknown: true });
	}
	for (const row of parseCsv(files.get('diary.csv') ?? '')) {
		const rating = toRating(row.Rating, '5');
		upsert(row, {
			watchedAt: toDate(row['Watched Date'] ?? row.Date),
			dateUnknown: false,
			...(rating ? { rating } : {}),
			rewatchCount: row.Rewatch?.toLowerCase() === 'yes' ? 1 : 0
		});
	}
	for (const row of parseCsv(files.get('ratings.csv') ?? '')) {
		const rating = toRating(row.Rating, '5');
		if (rating) {
			// ratings.csv sem diary: também conta como assistido sem data
			upsert(row, { rating, dateUnknown: true });
		}
	}
	for (const row of parseCsv(files.get('reviews.csv') ?? '')) {
		const review = (row.Review ?? '').trim();
		if (review) upsert(row, { review });
	}
	for (const row of parseCsv(files.get('watchlist.csv') ?? '')) {
		const key = keyFor(row);
		if (!byTitle.has(key)) {
			const title = (row.Name ?? row.Film ?? '').trim();
			if (title) {
				byTitle.set(key, {
					key,
					title,
					year: yearOf(row.Year),
					mediaType: 'movie',
					isWatchlist: true
				});
			}
		}
	}
	// rewatch: nº de entradas no diary − 1 (proposta 03 §7)
	const diaryCounts = new Map<string, number>();
	for (const row of parseCsv(files.get('diary.csv') ?? '')) {
		const key = keyFor(row);
		diaryCounts.set(key, (diaryCounts.get(key) ?? 0) + 1);
	}
	for (const [key, count] of diaryCounts) {
		const item = byTitle.get(key);
		if (item && count > 1) item.rewatchCount = count - 1;
	}
	return [...byTitle.values()];
}

/** CSVs do IMDb: "Your ratings" e watchlist, com imdb id exato na coluna Const. */
export function parseImdb(text: string, isWatchlist: boolean): ImportedItem[] {
	const items: ImportedItem[] = [];
	for (const row of parseCsv(text)) {
		const imdbId = row.Const?.trim();
		const title = (row.Title ?? '').trim();
		if (!imdbId || !title) continue;
		const type = (row['Title Type'] ?? '').toLowerCase();
		const mediaType: MediaType =
			type.includes('tv') || type.includes('series') || type.includes('mini') ? 'tv' : 'movie';
		items.push({
			key: imdbId,
			imdbId,
			title,
			year: yearOf(row.Year),
			mediaType,
			watchedAt: toDate(row['Date Rated'] ?? row.Created),
			rating: toRating(row['Your Rating'], '10'),
			isWatchlist
		});
	}
	return items;
}

/** Lê o arquivo enviado: ZIP do Letterboxd ou CSV direto (fflate só no ZIP). */
export async function readImportFile(file: File): Promise<Map<string, string>> {
	if (!file.name.endsWith('.zip')) {
		return new Map([[file.name, await file.text()]]);
	}
	const { unzipSync, strFromU8 } = await import('fflate');
	const bytes = new Uint8Array(await file.arrayBuffer());
	const entries = unzipSync(bytes);
	const files = new Map<string, string>();
	for (const [name, data] of Object.entries(entries)) {
		const base = name.split('/').pop() ?? name;
		if (base.endsWith('.csv')) files.set(base, strFromU8(data));
	}
	return files;
}
