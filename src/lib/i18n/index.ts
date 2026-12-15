const zh = {
	nav_map: '全球地图',
	nav_events: '事件列表',
	nav_publish: '发布事件',
	nav_notifications: '通知',
	nav_moderation: '审核后台',
	nav_account: '我的账户',
	nav_login: '登录',
	nav_register: '注册',
	nav_logout: '退出',
	common_loading: '加载中…',
	common_empty: '暂无内容',
	common_error: '操作失败，请稍后重试',
	common_cancel: '取消',
	common_confirm: '确认',
	common_report: '举报',
	common_login: '登录',
	common_login_required: '请先使用 Passkey 登录',
	common_share: '复制分享链接',
	common_anonymous: '已注销用户'
} as const;

const en: Partial<Record<keyof typeof zh, string>> = {
	nav_map: 'Global Map',
	nav_events: 'Events',
	nav_publish: 'Submit Event',
	nav_notifications: 'Notifications',
	nav_moderation: 'Moderation',
	nav_account: 'Account',
	nav_login: 'Sign in',
	nav_register: 'Register',
	nav_logout: 'Sign out',
	common_loading: 'Loading…',
	common_empty: 'Nothing here yet',
	common_error: 'Something went wrong, please try again',
	common_cancel: 'Cancel',
	common_confirm: 'Confirm',
	common_report: 'Report',
	common_login: 'Sign in',
	common_login_required: 'Please sign in with a Passkey',
	common_share: 'Copy share link',
	common_anonymous: 'Deleted user'
};

export type Locale = 'zh' | 'en';
export type MessageKey = keyof typeof zh;

export function resolveLocale(locale: string | null | undefined): Locale {
	return locale?.toLowerCase().startsWith('en') ? 'en' : 'zh';
}

/**
 * 第一版界面为中文；保留 en 字典与 locale 参数，后续可直接切换或扩展路由前缀。
 */
export function t(locale: string | null | undefined, key: MessageKey): string {
	const lang = resolveLocale(locale);
	return (lang === 'en' ? en[key] : undefined) ?? zh[key];
}
