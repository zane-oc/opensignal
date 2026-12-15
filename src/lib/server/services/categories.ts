import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { DbClient } from '../db/client';
import { newId } from '../db/id';
import { eventCategories } from '../db/schema';
import { requireAdmin } from '../auth/policy';
import { AppError } from '../errors';
import { parseInput, optionalText, requiredText, formBoolean } from '../validators/common';
import { recordAudit, type RequestContext } from './audit';
import { moderationActions } from '../db/schema';

export interface CategoryDto {
	id: string;
	slug: string;
	nameZh: string;
	nameEn: string | null;
	description: string | null;
	icon: string | null;
	color: string | null;
	sortOrder: number;
	isActive: boolean;
}

export function categoryDto(row: typeof eventCategories.$inferSelect): CategoryDto {
	return {
		id: row.id,
		slug: row.slug,
		nameZh: row.nameZh,
		nameEn: row.nameEn,
		description: row.description,
		icon: row.icon,
		color: row.color,
		sortOrder: row.sortOrder,
		isActive: row.isActive
	};
}

export async function listCategories(
	db: DbClient,
	options: { includeInactive?: boolean } = {}
): Promise<CategoryDto[]> {
	const query = db.select().from(eventCategories).orderBy(asc(eventCategories.sortOrder), asc(eventCategories.nameZh));
	const rows = options.includeInactive
		? await query.limit(500)
		: await db
				.select()
				.from(eventCategories)
				.where(eq(eventCategories.isActive, true))
				.orderBy(asc(eventCategories.sortOrder), asc(eventCategories.nameZh))
				.limit(500);
	return rows.map(categoryDto);
}

export async function getCategory(db: DbClient, id: string): Promise<CategoryDto | null> {
	const rows = await db.select().from(eventCategories).where(eq(eventCategories.id, id)).limit(1);
	return rows[0] ? categoryDto(rows[0]) : null;
}

const slugSchema = z
	.string()
	.trim()
	.min(2, '分类标识至少 2 个字符')
	.max(50, '分类标识过长')
	.regex(/^[a-z0-9][a-z0-9_-]*$/, '分类标识只能包含小写字母、数字、下划线和连字符');

const categoryBaseSchema = z.object({
	slug: slugSchema,
	nameZh: requiredText('中文名称', 2, 40),
	nameEn: optionalText(80),
	description: optionalText(300),
	icon: optionalText(40),
	color: z.preprocess(
		(value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
		z
			.string()
			.trim()
			.regex(/^#[0-9a-fA-F]{6}$/, '颜色必须是 #RRGGBB 格式')
			.optional()
	),
	sortOrder: z.coerce.number().int().min(-10_000).max(10_000).optional().default(0),
	isActive: z.preprocess(formBoolean, z.boolean()).optional().default(true)
});

export async function createCategory(
	db: DbClient,
	actor: Parameters<typeof requireAdmin>[0],
	input: unknown,
	context?: RequestContext
): Promise<CategoryDto> {
	const admin = requireAdmin(actor);
	const data = parseInput(categoryBaseSchema, input);
	const now = new Date();
	try {
		return await db.transaction(async (txRaw) => {
			const tx = txRaw as unknown as DbClient;
			const id = newId();
			await tx.insert(eventCategories).values({
				id,
				slug: data.slug,
				nameZh: data.nameZh,
				nameEn: data.nameEn ?? null,
				description: data.description ?? null,
				icon: data.icon ?? null,
				color: data.color ?? null,
				sortOrder: data.sortOrder,
				isActive: data.isActive,
				createdAt: now,
				updatedAt: now
			});
			await tx.insert(moderationActions).values({
				id: newId(),
				moderatorId: admin.id,
				targetType: 'category',
				targetId: id,
				action: 'category_update',
				reason: '创建事件分类',
				createdAt: now
			});
			await recordAudit(tx, {
				actor: admin,
				action: 'category.create',
				targetType: 'category',
				targetId: id,
				after: data,
				context
			});
			const created = await tx.select().from(eventCategories).where(eq(eventCategories.id, id)).limit(1);
			return categoryDto(created[0]);
		});
	} catch (error) {
		if (isUniqueError(error)) throw new AppError('CATEGORY_EXISTS', '分类标识已存在', 409);
		throw error;
	}
}

export async function updateCategory(
	db: DbClient,
	actor: Parameters<typeof requireAdmin>[0],
	categoryId: string,
	input: unknown,
	context?: RequestContext
): Promise<CategoryDto> {
	const admin = requireAdmin(actor);
	const data = parseInput(categoryBaseSchema, input);
	const now = new Date();
	try {
		return await db.transaction(async (txRaw) => {
			const tx = txRaw as unknown as DbClient;
			const existing = (await tx.select().from(eventCategories).where(eq(eventCategories.id, categoryId)).limit(1))[0];
			if (!existing) throw new AppError('NOT_FOUND', '分类不存在', 404);
			await tx
				.update(eventCategories)
				.set({
					slug: data.slug,
					nameZh: data.nameZh,
					nameEn: data.nameEn ?? null,
					description: data.description ?? null,
					icon: data.icon ?? null,
					color: data.color ?? null,
					sortOrder: data.sortOrder,
					isActive: data.isActive,
					updatedAt: now
				})
				.where(eq(eventCategories.id, categoryId));
			await tx.insert(moderationActions).values({
				id: newId(),
				moderatorId: admin.id,
				targetType: 'category',
				targetId: categoryId,
				action: 'category_update',
				reason: '更新事件分类',
				createdAt: now
			});
			await recordAudit(tx, {
				actor: admin,
				action: 'category.update',
				targetType: 'category',
				targetId: categoryId,
				before: categoryDto(existing),
				after: data,
				context
			});
			const updated = (await tx.select().from(eventCategories).where(eq(eventCategories.id, categoryId)).limit(1))[0];
			return categoryDto(updated);
		});
	} catch (error) {
		if (isUniqueError(error)) throw new AppError('CATEGORY_EXISTS', '分类标识已存在', 409);
		throw error;
	}
}

export function isUniqueError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(message);
}
