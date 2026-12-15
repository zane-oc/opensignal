import { db } from '../db';
import { expireDueEvents } from './expiry';

interface SchedulerState {
	timer: ReturnType<typeof setInterval> | null;
	lastCheckAt: number;
	seeding: Promise<void> | null;
}

const globalForScheduler = globalThis as typeof globalThis & {
	__opensignalScheduler?: SchedulerState;
};

const state: SchedulerState =
	globalForScheduler.__opensignalScheduler ??
	(globalForScheduler.__opensignalScheduler = { timer: null, lastCheckAt: 0, seeding: null });

/** 单实例 Node.js 部署适用的轻量过期任务，同时补做启动时检查。 */
export function ensureExpiryScheduler(): void {
	if (state.timer) return;
	const run = () => {
		state.lastCheckAt = Date.now();
		expireDueEvents(db).catch((error) => {
			console.error('[opensignal] 过期事件任务失败：', error instanceof Error ? error.message : error);
		});
	};
	run();
	state.timer = setInterval(run, 60_000);
	state.timer.unref?.();
}

/**
 * 请求时补充检查：即使定时任务因重启或中断错过，也会在 30 秒内补做。
 * 默认公开查询本身也会过滤已到期事件，状态更新只是持久化标记。
 */
export function expireOnRequestIfDue(): Promise<number> | null {
	const now = Date.now();
	if (now - state.lastCheckAt < 30_000) return null;
	state.lastCheckAt = now;
	return expireDueEvents(db).catch((error) => {
		console.error('[opensignal] 请求时过期检查失败：', error instanceof Error ? error.message : error);
		return 0;
	});
}
