// Gera os ícones PWA do app: fundo escuro arredondado + coração vermelho.
// Uso: node scripts/gen-icons.mjs
import zlib from 'node:zlib';
import fs from 'node:fs';

const BG = [15, 15, 15];
const RED = [229, 9, 20];

function crc32(buf) {
	const t =
		crc32.t ??
		(crc32.t = (() => {
			const a = [];
			for (let n = 0; n < 256; n++) {
				let c = n;
				for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
				a[n] = c >>> 0;
			}
			return a;
		})());
	let c = ~0;
	for (const b of buf) c = t[(c ^ b) & 255] ^ (c >>> 8);
	return ~c >>> 0;
}

function chunk(type, data) {
	const len = Buffer.alloc(4);
	len.writeUInt32BE(data.length);
	const td = Buffer.concat([Buffer.from(type), data]);
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(td));
	return Buffer.concat([len, td, crc]);
}

// Equação implícita do coração: (x²+y²-1)³ - x²y³ < 0
function inHeart(nx, ny) {
	const a = nx * nx + ny * ny - 1;
	return a * a * a - nx * nx * ny * ny * ny < 0;
}

function png(size, { maskable = false } = {}) {
	const radius = maskable ? 0 : size * 0.18; // maskable: quadrado cheio
	const heartScale = maskable ? 0.62 : 0.75; // maskable: mais margem p/ o safe-zone
	const rows = [];
	for (let py = 0; py < size; py++) {
		const row = Buffer.alloc(1 + size * 4);
		for (let px = 0; px < size; px++) {
			const o = 1 + px * 4;
			// cantos arredondados (exceto maskable)
			let inside = true;
			if (!maskable) {
				const cx = Math.max(radius - px, px - (size - 1 - radius), 0);
				const cy = Math.max(radius - py, py - (size - 1 - radius), 0);
				inside = cx * cx + cy * cy <= radius * radius;
			}
			// coração centralizado, levemente acima do centro
			const nx = ((px / size - 0.5) / heartScale) * 2.6;
			const ny = ((0.52 - py / size) / heartScale) * 2.6;
			const [r, g, b, a] = !inside ? [0, 0, 0, 0] : inHeart(nx, ny) ? [...RED, 255] : [...BG, 255];
			row[o] = r;
			row[o + 1] = g;
			row[o + 2] = b;
			row[o + 3] = a;
		}
		rows.push(row);
	}
	const ih = Buffer.alloc(13);
	ih.writeUInt32BE(size, 0);
	ih.writeUInt32BE(size, 4);
	ih[8] = 8;
	ih[9] = 6; // RGBA
	const idat = zlib.deflateSync(Buffer.concat(rows), { level: 9 });
	return Buffer.concat([
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
		chunk('IHDR', ih),
		chunk('IDAT', idat),
		chunk('IEND', Buffer.alloc(0))
	]);
}

fs.mkdirSync('static/icons', { recursive: true });
fs.writeFileSync('static/icons/icon-192.png', png(192));
fs.writeFileSync('static/icons/icon-512.png', png(512));
fs.writeFileSync('static/icons/maskable-512.png', png(512, { maskable: true }));
console.log('ícones gerados em static/icons/');
