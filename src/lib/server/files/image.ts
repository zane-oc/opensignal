import { AppError } from '../errors';

function concat(parts: Uint8Array[]): Uint8Array {
	const total = parts.reduce((sum, part) => sum + part.length, 0);
	const result = new Uint8Array(total);
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.length;
	}
	return result;
}

function u16be(bytes: Uint8Array, offset: number): number {
	return (bytes[offset] << 8) | bytes[offset + 1];
}

function u32be(bytes: Uint8Array, offset: number): number {
	return (
		((bytes[offset] << 24) |
			(bytes[offset + 1] << 16) |
			(bytes[offset + 2] << 8) |
			bytes[offset + 3]) >>>
		0
	);
}

function u32le(bytes: Uint8Array, offset: number): number {
	return (
		(bytes[offset] |
			(bytes[offset + 1] << 8) |
			(bytes[offset + 2] << 16) |
			(bytes[offset + 3] << 24)) >>>
		0
	);
}

function unsafe(message = '图片文件结构不安全或已损坏，已拒绝上传'): never {
	throw new AppError('UNSAFE_IMAGE', message, 400);
}

const JPEG_SOF_MARKERS = new Set([
	0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf
]);

/**
 * 移除 JPEG 中所有 APP1（EXIF/XMP）、APP13（IPTC）和注释段。
 * 扫描数据保持原样，不重新编码；结构异常时拒绝，而不是静默保存原始文件。
 */
export function sanitizeJpeg(input: Uint8Array): { data: Uint8Array; width: number; height: number } {
	if (input.length < 4 || input[0] !== 0xff || input[1] !== 0xd8) unsafe();
	const out: Uint8Array[] = [input.slice(0, 2)];
	let pos = 2;
	let width = 0;
	let height = 0;
	let sawSos = false;
	while (pos < input.length) {
		if (input[pos] !== 0xff) unsafe();
		const markerStart = pos;
		while (pos < input.length && input[pos] === 0xff) pos += 1;
		if (pos >= input.length) unsafe();
		const marker = input[pos];
		pos += 1;
		if (marker === 0xd9) {
			out.push(Uint8Array.of(0xff, 0xd9));
			pos = input.length;
			break;
		}
		if (marker === 0xda) {
			if (pos + 2 > input.length) unsafe();
			const segmentLength = u16be(input, pos);
			if (segmentLength < 2 || pos + segmentLength > input.length) unsafe();
			const rest = input.slice(markerStart);
			let eoi = -1;
			for (let i = rest.length - 2; i >= 0; i -= 1) {
				if (rest[i] === 0xff && rest[i + 1] === 0xd9) {
					eoi = i + 2;
					break;
				}
			}
			if (eoi < 0) unsafe();
			out.push(rest.slice(0, eoi));
			sawSos = true;
			pos = input.length;
			break;
		}
		if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
			out.push(Uint8Array.of(0xff, marker));
			continue;
		}
		if (marker === 0x00) unsafe();
		if (pos + 2 > input.length) unsafe();
		const segmentLength = u16be(input, pos);
		if (segmentLength < 2 || pos + segmentLength > input.length) unsafe();
		const segmentEnd = pos + segmentLength;
		if (marker === 0xe1 || marker === 0xed || marker === 0xfe) {
			// 丢弃 EXIF/XMP/IPTC/注释
			pos = segmentEnd;
			continue;
		}
		if (JPEG_SOF_MARKERS.has(marker)) {
			if (segmentLength < 7) unsafe();
			height = u16be(input, pos + 3);
			width = u16be(input, pos + 5);
		}
		out.push(Uint8Array.of(0xff, marker));
		out.push(input.slice(pos, segmentEnd));
		pos = segmentEnd;
	}
	if (!sawSos || width <= 0 || height <= 0) unsafe();
	return { data: concat(out), width, height };
}

const PNG_KEEP_TYPES = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS']);
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * 只保留 PNG 显示所必需的块，移除 eXIf、tEXt、zTXt、iTXt 等所有附加元数据块。
 */
export function sanitizePng(input: Uint8Array): { data: Uint8Array; width: number; height: number } {
	if (input.length < 33) unsafe();
	for (let i = 0; i < PNG_SIGNATURE.length; i += 1) {
		if (input[i] !== PNG_SIGNATURE[i]) unsafe();
	}
	let pos = 8;
	let width = 0;
	let height = 0;
	let first = true;
	let sawIend = false;
	let sawIdat = false;
	const out: Uint8Array[] = [input.slice(0, 8)];
	while (pos + 12 <= input.length) {
		const chunkStart = pos;
		const length = u32be(input, pos);
		const type = String.fromCharCode(input[pos + 4], input[pos + 5], input[pos + 6], input[pos + 7]);
		const dataStart = pos + 8;
		const chunkEnd = dataStart + length + 4;
		if (length > 100 * 1024 * 1024 || chunkEnd > input.length) unsafe();
		if (first) {
			if (type !== 'IHDR' || length !== 13) unsafe();
			width = u32be(input, dataStart);
			height = u32be(input, dataStart + 4);
			first = false;
		}
		if (type === 'IDAT') sawIdat = true;
		if (PNG_KEEP_TYPES.has(type)) out.push(input.slice(chunkStart, chunkEnd));
		pos = chunkEnd;
		if (type === 'IEND') {
			sawIend = true;
			break;
		}
	}
	if (!sawIend || !sawIdat || width <= 0 || height <= 0) unsafe();
	return { data: concat(out), width, height };
}

function webpDimensions(fourcc: string, data: Uint8Array): { width: number; height: number } | null {
	if (fourcc === 'VP8X') {
		if (data.length < 10) unsafe();
		const width = 1 + (data[4] | (data[5] << 8) | (data[6] << 16));
		const height = 1 + (data[7] | (data[8] << 8) | (data[9] << 16));
		return { width, height };
	}
	if (fourcc === 'VP8 ') {
		if (data.length < 10 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) unsafe();
		return {
			width: (data[6] | (data[7] << 8)) & 0x3fff,
			height: (data[8] | (data[9] << 8)) & 0x3fff
		};
	}
	if (fourcc === 'VP8L') {
		if (data.length < 5 || data[0] !== 0x2f) unsafe();
		const bits = u32le(data, 1);
		return {
			width: (bits & 0x3fff) + 1,
			height: ((bits >>> 14) & 0x3fff) + 1
		};
	}
	return null;
}

/**
 * 移除 WebP 顶层 EXIF/XMP 块并清除 VP8X 扩展头中的对应标志位。
 */
export function sanitizeWebp(input: Uint8Array): { data: Uint8Array; width: number; height: number } {
	if (input.length < 20) unsafe();
	const riff = String.fromCharCode(...input.slice(0, 4));
	const webp = String.fromCharCode(...input.slice(8, 12));
	if (riff !== 'RIFF' || webp !== 'WEBP') unsafe();
	const declared = u32le(input, 4) + 8;
	const end = Math.min(input.length, declared);
	if (end < 20) unsafe();
	let pos = 12;
	let width = 0;
	let height = 0;
	let sawImage = false;
	let sawVp8x = false;
	const chunks: { fourcc: Uint8Array; data: Uint8Array; pad: number }[] = [];
	while (pos + 8 <= end) {
		const fourccBytes = input.slice(pos, pos + 4);
		const fourcc = String.fromCharCode(...fourccBytes);
		const size = u32le(input, pos + 4);
		const dataStart = pos + 8;
		const dataEnd = dataStart + size;
		const paddedEnd = dataEnd + (size & 1);
		if (dataEnd > end || paddedEnd > end) unsafe();
		let data = input.slice(dataStart, dataEnd);
		pos = paddedEnd;
		if (fourcc === 'EXIF' || fourcc === 'XMP ') {
			continue;
		}
		if (fourcc === 'VP8X') {
			if (data.length < 10) unsafe();
			const cleaned = data.slice();
			cleaned[0] = cleaned[0] & ~0x0c; // 清除 EXIF(0x08) 与 XMP(0x04)
			data = cleaned;
			sawVp8x = true;
			const dimensions = webpDimensions(fourcc, data);
			if (dimensions) {
				width = dimensions.width;
				height = dimensions.height;
			}
		} else if (fourcc === 'VP8 ' || fourcc === 'VP8L') {
			sawImage = true;
			const dimensions = webpDimensions(fourcc, data);
			if (dimensions) {
				width = dimensions.width;
				height = dimensions.height;
			}
		}
		chunks.push({
			fourcc: fourccBytes,
			data,
			pad: size & 1
		});
	}
	if (!sawVp8x && !sawImage) unsafe();
	if (width <= 0 || height <= 0) unsafe();

	const bodyParts: Uint8Array[] = [];
	for (const chunk of chunks) {
		const header = new Uint8Array(8);
		header.set(chunk.fourcc, 0);
		const size = chunk.data.length;
		header[4] = size & 0xff;
		header[5] = (size >>> 8) & 0xff;
		header[6] = (size >>> 16) & 0xff;
		header[7] = (size >>> 24) & 0xff;
		bodyParts.push(header, chunk.data);
		if (chunk.pad) bodyParts.push(new Uint8Array(1));
	}
	const body = concat(bodyParts);
	const header = new Uint8Array(12);
	header.set(Buffer.from('RIFF'), 0);
	const riffSize = body.length + 4;
	header[4] = riffSize & 0xff;
	header[5] = (riffSize >>> 8) & 0xff;
	header[6] = (riffSize >>> 16) & 0xff;
	header[7] = (riffSize >>> 24) & 0xff;
	header.set(Buffer.from('WEBP'), 8);
	return { data: concat([header, body]), width, height };
}
