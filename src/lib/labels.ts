export const EVENT_STATUS_LABELS: Record<string, string> = {
	draft: '草稿',
	published: '公开中',
	under_review: '审核中',
	hidden: '已隐藏',
	archived: '已归档',
	expired: '已过期'
};

export const EVIDENCE_STATUS_LABELS: Record<string, string> = {
	unverified: '未核实',
	pending: '待核实',
	partially_verified: '部分核实',
	verified: '已核实',
	disputed: '存在争议',
	debunked: '已证伪'
};

export const SOURCE_TYPE_LABELS: Record<string, string> = {
	witness: '现场目击',
	hearsay: '现场听闻',
	remote_observation: '远程观察',
	secondhand: '二手信息',
	official: '官方来源'
};

export const EVIDENCE_TYPE_LABELS: Record<string, string> = {
	photo: '图片',
	video: '视频',
	audio: '音频',
	document: '文档',
	link: '公开来源链接',
	screenshot: '截图',
	testimony: '文字说明',
	other: '其他'
};

export const LOCATION_PRECISION_LABELS: Record<string, string> = {
	exact: '精确位置',
	district: '区县级',
	city: '城市级',
	region: '省/州级',
	country: '国家级',
	unknown: '未知'
};

export const OCCURRED_PRECISION_LABELS: Record<string, string> = {
	exact: '精确时间',
	hour: '小时',
	day: '日',
	month: '月',
	year: '年'
};

export const UPDATE_TYPE_LABELS: Record<string, string> = {
	created: '事件创建',
	correction: '信息更正',
	new_info: '新增信息',
	status_change: '状态变化',
	evidence_added: '证据补充',
	clarification: '澄清说明',
	retraction: '撤回',
	verification_result: '核实结果',
	moderation_action: '管理员处理'
};

export const REPORT_REASON_LABELS: Record<string, string> = {
	misinformation: '虚假信息',
	spam: '垃圾广告',
	harassment: '骚扰攻击',
	privacy: '侵犯隐私',
	illegal: '违法内容',
	other: '其他'
};

export const REPORT_STATUS_LABELS: Record<string, string> = {
	open: '待处理',
	triaged: '处理中',
	resolved: '已处理',
	rejected: '已驳回'
};

export const REPORT_TARGET_LABELS: Record<string, string> = {
	event: '事件',
	comment: '评论',
	evidence: '证据',
	update: '事件更新',
	user: '用户',
	report: '举报'
};

export const ROLE_LABELS: Record<string, string> = {
	member: '成员',
	moderator: '审核员',
	admin: '管理员'
};

export const USER_STATUS_LABELS: Record<string, string> = {
	active: '正常',
	suspended: '已封禁',
	deleted: '已注销'
};

export const VOTE_STANCE_LABELS: Record<string, string> = {
	support: '支持',
	oppose: '反对',
	unsure: '不确定'
};

export const MODERATION_ACTION_LABELS: Record<string, string> = {
	approve: '通过',
	hide: '隐藏内容',
	restore: '恢复内容',
	lock: '锁定',
	unlock: '解锁',
	delete: '删除',
	warn: '警告用户',
	suspend: '暂停账户',
	ban: '封禁账户',
	verify_evidence: '核实证据',
	reject_evidence: '驳回证据',
	dismiss_report: '驳回举报',
	resolve_report: '处理举报',
	set_event_status: '调整事件状态',
	set_evidence_status: '调整证据核实状态',
	role_change: '变更用户角色',
	unban: '解除封禁',
	note: '内部备注',
	category_update: '管理分类'
};

export const NOTIFICATION_TYPE_LABELS: Record<string, string> = {
	comment: '收到评论',
	comment_reply: '收到回复',
	mention: '被提及',
	event_vote: '事件投票',
	evidence_verified: '证据核实状态变化',
	event_status: '事件状态变化',
	event_update: '事件重要更新',
	report_resolved: '举报处理结果',
	moderation: '管理员消息',
	system: '系统通知'
};

export const EVENT_STATUS_TONE: Record<string, string> = {
	published: 'ok',
	under_review: 'warn',
	hidden: 'danger',
	archived: 'muted',
	expired: 'muted',
	draft: 'muted'
};

export const EVIDENCE_STATUS_TONE: Record<string, string> = {
	unverified: 'muted',
	pending: 'warn',
	partially_verified: 'info',
	verified: 'ok',
	disputed: 'warn',
	debunked: 'danger'
};

export function label(map: Record<string, string>, value: string | null | undefined): string {
	if (!value) return '—';
	return map[value] ?? value;
}
