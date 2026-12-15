import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { access, mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { randomBytes } from 'node:crypto';
import { uploadDir } from '../config';
import { AppError } from '../errors';
import { MAX_EVIDENCE_BYTES } from '../db/schema';
import { detectMime } from './mime';
import { sanitizeJpeg, sanitizePng, sanitizeWebp } from './image';

/** 未来可切换到对象存储；第一版仅实现本地受控存储。 */
export interface StorageAdapter {
	put(key: string, data: Uint8Array): Promise<void>;
	get(key: string): Promise<Uint8Array>;
	delete(key: string): Promise<void>;
	exists(key: string): Promise<boolean>;
}

const SAFE_KEY = /^[a-zA-Z0-9_-]{16,96}$/;

function assertSafeKey(key: string): void {
	if (!SAFE_KEY.test(key)) throw new AppError('NOT_FOUND', '文件不存在', 404);
}

export class LocalStorageAdapter implements StorageAdapter {
	private readonly root: string;

	constructor(root: string) {
		this.root = resolve(root);
	}

	private pathFor(key: string): string {
		assertSafeKey(key);
		const target = resolve(join(this.root, key));
		if (target !== this.root && !target.startsWith(this.root + sep)) {
			throw new AppError('NOT_FOUND', '文件不存在', 404);
		}
		return target;
	}

	async put(key: string, data: Uint8Array): Promise<void> {
		const target = this.pathFor(key);
		await mkdir(this.root, { recursive: true });
		await writeFile(target, data, { flag: 'wx', mode: 0o600 });
	}

	async get(key: string): Promise<Uint8Array> {
		try {
			return new Uint8Array(await readFile(this.pathFor(key)));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
				throw new AppError('NOT_FOUND', '文件不存在', 404);
			}
			throw error;
		}
	}

	async delete(key: string): Promise<void> {
		try {
			await unlink(this.pathFor(key));
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
		}
	}

	async exists(key: string): Promise<boolean> {
		try {
			await access(this.pathFor(key), constants.F_OK);
			return true;
		} catch {
			return false;
		}
	}
}

export function getStorageAdapter(root = uploadDir()): StorageAdapter {
	return new LocalStorageAdapter(root);
}

export function newStorageKey(): string {
	return randomBytes(24).toString('hex');
}

export interface PreparedFile {
	data: Uint8Array;
	mimeType: string;
	extension: string;
	kind: 'image' | 'video' | 'document';
	evidenceType: 'photo' | 'video' | 'document';
	byteSize: number;
	width: number | null;
	height: number | null;
	checksumSha256: string;
	sanitized: boolean;
}

/**
 * 在任何文件写入之前完成：大小检查、真实 MIME 检查、图片元数据清除、校验和计算。
 * 上传图片若不支持或结构异常会被直接拒绝，绝不把带 EXIF GPS 的原图落盘。
 */
export function prepareUploadFile(input: Uint8Array): PreparedFile {
	if (input.length === 0) throw new AppError('INVALID_FILE', '文件内容为空', 400);
	if (input.length > MAX_EVIDENCE_BYTES) {
		throw new AppError('FILE_TOO_LARGE', '单个文件不能超过 20MB', 413, {
			maxBytes: MAX_EVIDENCE_BYTES
		});
	}
	const detected = detectMime(input);
	if (!detected) {
		throw new AppError(
			'INVALID_FILE_TYPE',
			'不支持的文件类型。仅允许 JPEG/PNG/WebP 图片、MP4/WebM 视频和 PDF 文档',
			415
		);
	}
	let data = input;
	let width: number | null = null;
	let height: number | null = null;
	let sanitized = false;
	if (detected.kind === 'image') {
		const result =
			detected.mime === 'image/jpeg'
				? sanitizeJpeg(input)
				: detected.mime === 'image/png'
					? sanitizePng(input)
					: sanitizeWebp(input);
		data = result.data;
		width = result.width;
		height = result.height;
		sanitized = true;
	}
	if (data.length > MAX_EVIDENCE_BYTES) {
		throw new AppError('FILE_TOO_LARGE', '单个文件不能超过 20MB', 413);
	}
	return {
		data,
		mimeType: detected.mime,
		extension: detected.extension,
		kind: detected.kind,
		evidenceType: detected.evidenceType,
		byteSize: data.length,
		width,
		height,
		checksumSha256: createHash('sha256').update(data).digest('hex'),
		sanitized
	};
}
