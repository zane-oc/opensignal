import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { getEvidenceFileAccess } from '#lib/server/services/evidence';
import { getStorageAdapter } from '#lib/server/files/storage';
import { apiError } from '#lib/server/http';
import { AppError, isAppError } from '#lib/server/errors';

const EXTENSIONS: Record<string, string> = {
	'image/jpeg': 'jpg',
	'image/png': 'png',
	'image/webp': 'webp',
	'video/mp4': 'mp4',
	'video/webm': 'webm',
	'application/pdf': 'pdf'
};

export const GET: RequestHandler = async ({ params, locals }) => {
	try {
		const access = await getEvidenceFileAccess(db, locals.user, params.key);
		const bytes = await getStorageAdapter().get(access.storageKey);
		const isAttachment = access.mimeType === 'application/pdf';
		const extension = EXTENSIONS[access.mimeType] ?? 'bin';
		if (!EXTENSIONS[access.mimeType]) throw new AppError('NOT_FOUND', '文件不存在', 404);
		return new Response(Buffer.from(bytes), {
			headers: {
				'content-type': access.mimeType,
				'content-length': String(bytes.length),
				'content-disposition': `${isAttachment ? 'attachment' : 'inline'}; filename="evidence-${access.evidenceId}.${extension}"`,
				'cache-control': 'private, max-age=60',
				'x-content-type-options': 'nosniff',
				'content-security-policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox"
			}
		});
	} catch (error) {
		if (isAppError(error)) return apiError(error);
		return apiError(error);
	}
};
