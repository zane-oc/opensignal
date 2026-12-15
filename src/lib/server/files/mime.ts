export type FileKind = 'image' | 'video' | 'document';

export interface DetectedMime {
	mime: string;
	extension: string;
	kind: FileKind;
	evidenceType: 'photo' | 'video' | 'document';
}

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
	if (bytes.length < offset + signature.length) return false;
	for (let i = 0; i < signature.length; i += 1) {
		if (bytes[offset + i] !== signature[i]) return false;
	}
	return true;
}

function ascii(bytes: Uint8Array, offset: number, length: number): string {
	if (bytes.length < offset + length) return '';
	return String.fromCharCode(...bytes.slice(offset, offset + length));
}

/**
 * 仅信任文件魔数判断真实 MIME，不信任扩展名或浏览器声明的 Content-Type。
 * 只允许安全的图片、MP4/WebM 视频和 PDF 文档。
 */
export function detectMime(bytes: Uint8Array): DetectedMime | null {
	if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
		return { mime: 'image/jpeg', extension: 'jpg', kind: 'image', evidenceType: 'photo' };
	}
	if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
		return { mime: 'image/png', extension: 'png', kind: 'image', evidenceType: 'photo' };
	}
	if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
		return { mime: 'image/webp', extension: 'webp', kind: 'image', evidenceType: 'photo' };
	}
	if (ascii(bytes, 0, 5) === '%PDF-') {
		return {
			mime: 'application/pdf',
			extension: 'pdf',
			kind: 'document',
			evidenceType: 'document'
		};
	}
	if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
		const brand = ascii(bytes, 8, 4);
		const allowedBrands = new Set([
			'isom',
			'iso2',
			'mp41',
			'mp42',
			'avc1',
			'M4V ',
			'M4VH',
			'dash',
			'msnv',
			'f4v ',
			'qt  '
		]);
		if (allowedBrands.has(brand)) {
			return { mime: 'video/mp4', extension: 'mp4', kind: 'video', evidenceType: 'video' };
		}
	}
	if (startsWith(bytes, [0x1a, 0x45, 0xdf, 0xa3])) {
		return { mime: 'video/webm', extension: 'webm', kind: 'video', evidenceType: 'video' };
	}
	return null;
}
