<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import type { PageData } from './$types';
	import LocalTime from '#lib/components/LocalTime.svelte';
	import Captcha from '#lib/components/Captcha.svelte';
	import ShareButton from '#lib/components/ShareButton.svelte';
	import ReportForm from '#lib/components/ReportForm.svelte';
	import CommentThread from '#lib/components/CommentThread.svelte';
	import DateTimeInput from '#lib/components/DateTimeInput.svelte';
	import {
		EVENT_STATUS_LABELS,
		EVIDENCE_STATUS_LABELS,
		SOURCE_TYPE_LABELS,
		EVIDENCE_TYPE_LABELS,
		EVIDENCE_STATUS_TONE,
		EVENT_STATUS_TONE,
		UPDATE_TYPE_LABELS,
		VOTE_STANCE_LABELS,
		REPORT_STATUS_LABELS,
		REPORT_REASON_LABELS,
		REPORT_TARGET_LABELS,
		LOCATION_PRECISION_LABELS
	} from '#lib/labels';

	interface ActionForm {
		code?: string;
		message?: string;
		success?: string;
		intent?: string;
		details?: unknown;
	}

	let { data }: { data: PageData } = $props();
	const form = $derived((page.form ?? null) as ActionForm | null);
	const event = $derived(data.event);
	const viewer = $derived(data.viewer);
	const isOwner = $derived(Boolean(viewer && event.authorId === viewer.id));
	const eventOpen = $derived(
		event.status === 'published' && (!event.expiresAt || event.expiresAt * 1000 > Date.now())
	);
	const canEdit = $derived(isOwner && eventOpen);
	const locationText = $derived(
		[event.locationLabel, event.cityName, event.regionName, event.countryCode]
			.filter(Boolean)
			.join(' · ') || '位置未填写'
	);

	function commentPageHref(target: number): string {
		return `/events/${event.id}?commentPage=${target}#comments`;
	}
</script>

<svelte:head>
	<title>{event.title} · OpenSignal</title>
</svelte:head>

{#if form?.message}
	<div class="alert error" role="alert">{form.message}</div>
{/if}
{#if form?.success}
	<div class="alert success" role="status">{form.success}</div>
{/if}

<div class="top-nav small">
	<a href="/events">← 返回事件列表</a>
	<a href="/">全球地图</a>
</div>

<article class="head card">
	<div class="head-badges">
		{#if event.category}
			<a class="category-link" href={`/events?categoryId=${event.category.id}`}>
				<span class="cat-dot" style={`background:${event.category.color ?? '#94a3b8'}`}></span>
				{event.category.nameZh}
			</a>
		{/if}
		<span class="badge {EVENT_STATUS_TONE[event.status] ?? 'muted'}">{EVENT_STATUS_LABELS[event.status] ?? event.status}</span>
		<span class="badge {EVIDENCE_STATUS_TONE[event.evidenceStatus] ?? 'muted'}">
			证据核实：{EVIDENCE_STATUS_LABELS[event.evidenceStatus] ?? event.evidenceStatus}
		</span>
		<span class="badge">来源：{SOURCE_TYPE_LABELS[event.sourceType] ?? event.sourceType}</span>
		{#if event.isSensitive}
			<span class="badge warn">敏感事件 · 位置已模糊</span>
		{/if}
	</div>
	<h1>{event.title}</h1>
	{#if event.summary}
		<p class="summary">{event.summary}</p>
	{/if}
	<div class="meta-grid">
		<div>
			<span class="meta-label">事件发生时间</span>
			<span><LocalTime seconds={event.occurredAt} />（精度：{event.occurredAtPrecision ?? '—'}）</span>
		</div>
		<div>
			<span class="meta-label">上报 / 发布时间</span>
			<span><LocalTime seconds={event.publishedAt} /></span>
		</div>
		<div>
			<span class="meta-label">公开有效期至</span>
			<span><LocalTime seconds={event.expiresAt} /></span>
		</div>
		<div>
			<span class="meta-label">地点</span>
			<span>{locationText}</span>
			<span class="faint small">
				坐标 {event.latitude.toFixed(4)}, {event.longitude.toFixed(4)} ·
				{LOCATION_PRECISION_LABELS[event.locationPrecision] ?? event.locationPrecision}
			</span>
		</div>
		<div>
			<span class="meta-label">发布者</span>
			<span>
				{event.author?.displayName ?? '未知用户'}
				{#if event.author?.handle && !event.author.anonymized}
					<span class="faint small">@{event.author.handle}</span>
				{/if}
			</span>
		</div>
		<div class="head-actions">
			<ShareButton />
			{#if canEdit}
				<a class="btn btn-sm" href={`/events/${event.id}/edit`}>编辑事件</a>
			{/if}
			{#if viewer}
				<ReportForm targetType="event" targetId={event.id} label="举报事件" />
			{:else}
				<a class="btn btn-sm" href="/login">登录后举报</a>
			{/if}
		</div>
	</div>
	{#if event.isSensitive}
		<p class="alert warn small">
			敏感事件：坐标在写入前已按约 5.5 公里网格模糊处理，原始精确位置不会被保存或公开。
		</p>
	{/if}
	{#if event.status === 'expired'}
		<p class="alert warn small">该事件已超过公开有效期，默认地图与时间线不再显示，历史记录与讨论继续保留。</p>
	{/if}
	{#if !eventOpen && event.status !== 'expired'}
		<p class="alert warn small">该事件当前不是公开状态，新增评论、投票、证据与更新已被关闭。</p>
	{/if}
</article>

{#if data.ownReports.length > 0}
	<section class="card section">
		<h2 class="section-title">我的举报状态</h2>
		<ul class="plain-list small">
			{#each data.ownReports as report (report.id)}
				<li>
					<span class="badge {report.status === 'resolved' ? 'ok' : report.status === 'rejected' ? 'muted' : 'warn'}">
						{REPORT_STATUS_LABELS[report.status] ?? report.status}
					</span>
					{REPORT_TARGET_LABELS[report.targetType] ?? report.targetType} ·
					{REPORT_REASON_LABELS[report.reason] ?? report.reason}
					{#if report.resolutionNote}<span class="muted">处理说明：{report.resolutionNote}</span>{/if}
					<span class="faint"><LocalTime seconds={report.createdAt} /></span>
				</li>
			{/each}
		</ul>
	</section>
{/if}

{#if data.isStaff}
	<section class="card section staff-panel">
		<h2 class="section-title">审核工具（仅审核员 / 管理员可见）</h2>
		{#if data.staffReports.length > 0}
			<div class="staff-reports">
				<h3>相关举报</h3>
				<ul class="plain-list small">
					{#each data.staffReports as report (report.id)}
						<li>
							<a href={`/moderation/reports/${report.id}`}>
								{REPORT_TARGET_LABELS[report.targetType] ?? report.targetType} ·
								{REPORT_REASON_LABELS[report.reason] ?? report.reason}
							</a>
							<span class="badge {report.status === 'open' ? 'warn' : report.status === 'rejected' ? 'muted' : 'ok'}">
								{REPORT_STATUS_LABELS[report.status] ?? report.status}
							</span>
							<span class="faint"><LocalTime seconds={report.createdAt} /></span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
		<div class="form-grid">
			<form method="POST" action="?/moderateEvent" use:enhance class="stack mini-form">
				<h3>调整事件状态</h3>
				<label class="field">
					<span class="label">新状态</span>
					<select name="status" required>
						{#each ['published', 'under_review', 'hidden', 'archived'] as value}
							<option {value} selected={event.status === value}>
								{EVENT_STATUS_LABELS[value] ?? value}
							</option>
						{/each}
					</select>
				</label>
				<label class="field">
					<span class="label">处理原因（会写入时间线） *</span>
					<textarea name="reason" rows="2" maxlength="1000" required></textarea>
				</label>
				<label class="field">
					<span class="label">内部备注（不公开）</span>
					<textarea name="internalNote" rows="2" maxlength="1000"></textarea>
				</label>
				<button type="submit" class="btn btn-danger btn-sm">保存事件状态</button>
			</form>
			<form method="POST" action="?/moderateEvidenceStatus" use:enhance class="stack mini-form">
				<h3>调整事件证据核实状态</h3>
				<label class="field">
					<span class="label">证据核实状态</span>
					<select name="evidenceStatus" required>
						{#each Object.entries(EVIDENCE_STATUS_LABELS) as [value, text]}
							<option {value} selected={event.evidenceStatus === value}>{text}</option>
						{/each}
					</select>
				</label>
				<label class="field">
					<span class="label">核实说明（会写入时间线） *</span>
					<textarea name="note" rows="2" maxlength="2000" required></textarea>
				</label>
				<label class="field">
					<span class="label">内部备注（不公开）</span>
					<textarea name="internalNote" rows="2" maxlength="1000"></textarea>
				</label>
				<button type="submit" class="btn btn-danger btn-sm">保存核实状态</button>
			</form>
		</div>
		<p class="small faint">
			管理员处理记录写入 moderation_actions 与 audit_logs；事件时间线写入 event_updates。
			投票结果不会自动更改证据核实状态。
		</p>
	</section>
{/if}

<section class="card section">
	<h2 class="section-title">事件描述</h2>
	<div class="body-text text-pre">{event.body}</div>
</section>

<section class="section" id="evidence">
	<div class="spread">
		<h2 class="section-title">证据（{data.evidence.length}）</h2>
		<span class="small muted">证据来源类型与事件来源类型分开记录</span>
	</div>

	{#if viewer && eventOpen}
		<details class="card submit-details">
			<summary>提交文字说明 / 公开链接证据</summary>
			<form method="POST" action="?/textEvidence" use:enhance class="stack">
				<div class="form-grid">
					<label class="field">
						<span class="label">证据类型</span>
						<select name="evidenceType" required>
							<option value="testimony">文字说明</option>
							<option value="link">公开来源链接</option>
							<option value="other">其他</option>
						</select>
					</label>
					<label class="field">
						<span class="label">证据来源类型</span>
						<select name="sourceKind">
							<option value="">未指定</option>
							{#each Object.entries(SOURCE_TYPE_LABELS) as [value, text]}
								<option {value}>{text}</option>
							{/each}
						</select>
					</label>
					<label class="field full">
						<span class="label">证据标题（可选）</span>
						<input type="text" name="title" maxlength="200" />
					</label>
					<label class="field full">
						<span class="label">文字说明</span>
						<textarea name="description" rows="3" maxlength="5000" placeholder="说明证据内容、来源与可信度限制"></textarea>
					</label>
					<label class="field full">
						<span class="label">公开来源链接（http/https）</span>
						<input type="url" name="sourceUrl" maxlength="2048" placeholder="https://..." />
					</label>
					<label class="field">
						<span class="label">证据发生时间（可选，本地时间）</span>
						<DateTimeInput name="capturedAt" />
					</label>
					<label class="field">
						<span class="label">证据纬度（可选，主动提供）</span>
						<input type="number" step="0.000001" min="-90" max="90" name="capturedLatitude" />
					</label>
					<label class="field">
						<span class="label">证据经度（可选，主动提供）</span>
						<input type="number" step="0.000001" min="-180" max="180" name="capturedLongitude" />
					</label>
				</div>
				<Captcha />
				<button type="submit" class="btn btn-primary btn-sm">提交证据</button>
			</form>
		</details>

		<details class="card submit-details">
			<summary>上传图片 / 视频 / PDF 文件证据</summary>
			<form method="POST" action="?/fileEvidence" enctype="multipart/form-data" use:enhance class="stack">
				<div class="form-grid">
					<label class="field full">
						<span class="label">文件（最大 20MB）</span>
						<input type="file" name="file" required accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,application/pdf" />
						<span class="hint">
							仅允许 JPEG/PNG/WebP 图片、MP4/WebM 视频、PDF。服务端按魔数校验真实类型；
							图片会在写入磁盘前移除 EXIF/XMP 等元数据（含 GPS）。
						</span>
					</label>
					<label class="field">
						<span class="label">证据类型</span>
						<select name="evidenceType">
							<option value="">按文件真实类型自动识别</option>
							<option value="photo">图片</option>
							<option value="screenshot">截图</option>
							<option value="video">视频</option>
							<option value="document">PDF 文档</option>
						</select>
					</label>
					<label class="field">
						<span class="label">证据来源类型</span>
						<select name="sourceKind">
							<option value="">未指定</option>
							{#each Object.entries(SOURCE_TYPE_LABELS) as [value, text]}
								<option {value}>{text}</option>
							{/each}
						</select>
					</label>
					<label class="field full">
						<span class="label">证据标题（可选）</span>
						<input type="text" name="title" maxlength="200" />
					</label>
					<label class="field full">
						<span class="label">文字说明（可选）</span>
						<textarea name="description" rows="2" maxlength="5000"></textarea>
					</label>
					<label class="field">
						<span class="label">证据发生时间（可选，本地时间）</span>
						<DateTimeInput name="capturedAt" />
					</label>
					<label class="field">
						<span class="label">证据纬度（可选，主动提供）</span>
						<input type="number" step="0.000001" min="-90" max="90" name="capturedLatitude" />
					</label>
					<label class="field">
						<span class="label">证据经度（可选，主动提供）</span>
						<input type="number" step="0.000001" min="-180" max="180" name="capturedLongitude" />
					</label>
				</div>
				<Captcha />
				<button type="submit" class="btn btn-primary btn-sm">上传并提交证据</button>
			</form>
		</details>
	{:else if !viewer}
		<div class="alert">登录后可以提交文字、链接或文件证据。</div>
	{:else if !eventOpen}
		<div class="alert">事件已关闭，当前不能提交新证据。</div>
	{/if}

	{#if data.evidence.length === 0}
		<div class="empty">还没有证据。证据核实状态独立于投票与事件状态。</div>
	{:else}
		<div class="evidence-list">
			{#each data.evidence as item (item.id)}
				<article class="card evidence-card">
					<div class="evidence-head">
						<span class="badge">{EVIDENCE_TYPE_LABELS[item.evidenceType] ?? item.evidenceType}</span>
						<span class="badge {EVIDENCE_STATUS_TONE[item.verificationStatus] ?? 'muted'}">
							{EVIDENCE_STATUS_LABELS[item.verificationStatus] ?? item.verificationStatus}
						</span>
						{#if item.sourceKind}
							<span class="badge">来源：{SOURCE_TYPE_LABELS[item.sourceKind] ?? item.sourceKind}</span>
						{/if}
					</div>
					<h3>{item.title || '未命名证据'}</h3>
					{#if item.description}
						<p class="text-pre evidence-desc">{item.description}</p>
					{/if}
					{#if item.sourceUrl}
						<p class="small">
							<a href={item.sourceUrl} target="_blank" rel="noopener noreferrer nofollow">打开公开来源链接 ↗</a>
						</p>
					{/if}
					{#if item.fileUrl}
						<div class="file-preview">
							{#if item.mimeType?.startsWith('image/')}
								<a href={item.fileUrl} target="_blank" rel="noopener noreferrer">
									<img src={item.fileUrl} alt={item.title ?? '证据图片'} loading="lazy" />
								</a>
							{:else if item.mimeType?.startsWith('video/')}
								<!-- svelte-ignore a11y_media_has_caption -->
								<video controls preload="metadata" src={item.fileUrl}></video>
							{:else}
								<a class="btn btn-sm" href={item.fileUrl} target="_blank" rel="noopener noreferrer">
									下载 / 查看 PDF 文件
								</a>
							{/if}
							<p class="small faint">
								{item.mimeType} · {item.byteSize ? `${Math.round(item.byteSize / 1024)} KB` : '大小未知'}
								{#if item.width && item.height}· {item.width}×{item.height}{/if}
								· 文件经过服务端受控访问
							</p>
						</div>
					{/if}
					<div class="small muted evidence-meta">
						<span>提交者：{item.submittedBy?.displayName ?? '未知用户'}</span>
						<span>提交于 <LocalTime seconds={item.createdAt} /></span>
						{#if item.capturedAt}<span>证据发生时间：<LocalTime seconds={item.capturedAt} /></span>{/if}
						{#if item.capturedLatitude !== null && item.capturedLongitude !== null}
							<span>证据位置：{item.capturedLatitude.toFixed(4)}, {item.capturedLongitude.toFixed(4)}{event.isSensitive ? '（敏感事件，已模糊）' : ''}</span>
						{/if}
					</div>
					{#if item.verificationStatus !== 'unverified' || item.verificationNote}
						<div class="verification-note small">
							<span class="badge {EVIDENCE_STATUS_TONE[item.verificationStatus] ?? 'muted'}">
								{EVIDENCE_STATUS_LABELS[item.verificationStatus] ?? item.verificationStatus}
							</span>
							<span>
								核实人：{item.verifiedBy?.displayName ?? '—'}
								{#if item.verifiedAt}· 核实时间：<LocalTime seconds={item.verifiedAt} />{/if}
							</span>
							{#if item.verificationNote}<p class="text-pre">核实说明：{item.verificationNote}</p>{/if}
						</div>
					{/if}
					<div class="row evidence-actions">
						{#if viewer}
							<ReportForm targetType="evidence" targetId={item.id} label="举报证据" />
						{/if}
					</div>
					{#if data.isStaff}
						<details class="staff-verify">
							<summary>审核这条证据（记录核实人、时间与说明）</summary>
							<form method="POST" action="?/verifyEvidence" use:enhance class="stack">
								<input type="hidden" name="evidenceId" value={item.id} />
								<label class="field">
									<span class="label">核实状态</span>
									<select name="status" required>
										{#each Object.entries(EVIDENCE_STATUS_LABELS) as [value, text]}
											<option {value} selected={item.verificationStatus === value}>{text}</option>
										{/each}
									</select>
								</label>
								<label class="field">
									<span class="label">核实说明（必填，会公开显示） *</span>
									<textarea name="note" rows="2" maxlength="2000" required></textarea>
								</label>
								<label class="field">
									<span class="label">内部备注（不公开）</span>
									<textarea name="internalNote" rows="2" maxlength="1000"></textarea>
								</label>
								<button type="submit" class="btn btn-danger btn-sm">更新证据状态</button>
							</form>
						</details>
					{/if}
				</article>
			{/each}
		</div>
	{/if}
</section>

<section class="card section" id="timeline">
	<div class="spread">
		<h2 class="section-title">事件时间线与更新记录（{data.updates.length}）</h2>
	</div>
	{#if data.updates.length === 0}
		<div class="empty">暂无时间线记录</div>
	{:else}
		<ol class="timeline">
			{#each data.updates as update (update.id)}
				<li class="timeline-item">
					<div class="timeline-head">
						<span class="badge">{UPDATE_TYPE_LABELS[update.updateType] ?? update.updateType}</span>
						{#if update.isPinned}<span class="badge warn">置顶</span>{/if}
						{#if update.title}<strong>{update.title}</strong>{/if}
						<span class="faint small"><LocalTime seconds={update.createdAt} /></span>
					</div>
					<p class="text-pre timeline-body">{update.body}</p>
					{#if update.prevStatus || update.newStatus}
						<p class="small muted">
							事件状态：{EVENT_STATUS_LABELS[update.prevStatus ?? ''] ?? '无'} →
							{EVENT_STATUS_LABELS[update.newStatus ?? ''] ?? '无'}
						</p>
					{/if}
					{#if update.prevEvidenceStatus || update.newEvidenceStatus}
						<p class="small muted">
							证据核实状态：{EVIDENCE_STATUS_LABELS[update.prevEvidenceStatus ?? ''] ?? '无'} →
							{EVIDENCE_STATUS_LABELS[update.newEvidenceStatus ?? ''] ?? '无'}
						</p>
					{/if}
					<p class="small faint">
						记录者：{update.author?.displayName ?? '系统'} · <LocalTime seconds={update.createdAt} />
					</p>
				</li>
			{/each}
		</ol>
	{/if}
	{#if isOwner && eventOpen}
		<details class="submit-details">
			<summary>发布重要更新 / 更正</summary>
			<form method="POST" action="?/addUpdate" use:enhance class="stack">
				<div class="form-grid">
					<label class="field">
						<span class="label">更新类型</span>
						<select name="updateType" required>
							<option value="correction">信息更正</option>
							<option value="new_info">新增信息</option>
							<option value="clarification">澄清说明</option>
							<option value="retraction">撤回</option>
						</select>
					</label>
					<label class="field">
						<span class="label">标题（可选）</span>
						<input type="text" name="title" maxlength="200" />
					</label>
					<label class="field full">
						<span class="label">更新内容 *</span>
						<textarea name="body" rows="3" minlength="2" maxlength="5000" required></textarea>
					</label>
					<label class="checkbox-row full">
						<input type="checkbox" name="isPinned" />
						<span>置顶显示（仅影响排序，不覆盖历史记录）</span>
					</label>
				</div>
				<Captcha />
				<button type="submit" class="btn btn-primary btn-sm">发布更新</button>
			</form>
		</details>
	{/if}
</section>

<section class="card section" id="votes">
	<h2 class="section-title">社区立场分布</h2>
	<p class="alert warn small">{data.votes.notice}</p>
	<div class="vote-stats">
		{#each ['support', 'oppose', 'unsure'] as stance}
			{@const count = data.votes[stance as 'support' | 'oppose' | 'unsure']}
			<div class="vote-stat">
				<span class="vote-label">{VOTE_STANCE_LABELS[stance]}</span>
				<strong>{count}</strong>
				<span class="vote-bar">
					<span
						style={`width:${data.votes.total > 0 ? Math.round((count / data.votes.total) * 100) : 0}%`}
					></span>
				</span>
			</div>
		{/each}
		<p class="small muted">总票数：{data.votes.total}（实时从 event_votes 表统计，无冗余计数）</p>
	</div>
	{#if !viewer}
		<p class="small muted"><a href="/login">登录</a> 后可以投票；未登录不能投票。</p>
	{:else if isOwner}
		<p class="small muted">你是本事件作者，作者不能对自己的事件投票，但可以评论和使用其他功能。</p>
	{:else if !eventOpen}
		<p class="small muted">事件已关闭，不能投票。</p>
	{:else}
		<form method="POST" action="?/vote" use:enhance class="vote-form stack">
			<div class="row">
				{#each ['support', 'oppose', 'unsure'] as stance}
					<label class="radio-pill">
						<input
							type="radio"
							name="stance"
							value={stance}
							checked={data.votes.myVote?.stance === stance}
							required
						/>
						<span>{VOTE_STANCE_LABELS[stance]}</span>
					</label>
				{/each}
			</div>
			<label class="field">
				<span class="label">投票理由（可选，最多 280 字）</span>
				<input type="text" name="reason" maxlength="280" value={data.votes.myVote?.reason ?? ''} />
			</label>
			<button type="submit" class="btn btn-primary btn-sm">
				{data.votes.myVote ? '修改我的投票' : '提交投票'}
			</button>
			{#if data.votes.myVote}
				<p class="small faint">当前投票：{VOTE_STANCE_LABELS[data.votes.myVote.stance]}</p>
			{/if}
		</form>
	{/if}
</section>

<section class="card section" id="comments">
	<div class="spread">
		<h2 class="section-title">评论（{data.comments.total}）</h2>
		<span class="small muted">最多 3 层回复 · 评论与事件作者权限均受服务端检查</span>
	</div>
	{#if viewer && eventOpen}
		<form method="POST" action="?/comment" use:enhance class="comment-form stack">
			<label class="field">
				<span class="label">发表评论（最多 2000 字）</span>
				<textarea name="body" rows="3" minlength="1" maxlength="2000" required placeholder="分享信息、提出疑问或补充线索。内容会按纯文本显示，防止 XSS。"></textarea>
			</label>
			<Captcha />
			<button type="submit" class="btn btn-primary btn-sm">发布评论</button>
		</form>
	{:else if !viewer}
		<p class="small muted"><a href="/login">登录</a> 后可以发表评论和回复。</p>
	{:else if !eventOpen}
		<p class="small muted">事件已关闭，当前不能发表新评论。</p>
	{/if}

	{#if data.comments.roots.length === 0}
		<div class="empty">还没有评论。</div>
	{:else}
		<div class="comments">
			{#each data.comments.roots as root (root.id)}
				<CommentThread comment={root} user={viewer} />
			{/each}
		</div>
	{/if}
	{#if data.comments.totalPages > 1}
		<nav class="pagination" aria-label="评论分页">
			{#if data.comments.page > 1}
				<a class="btn btn-sm" href={commentPageHref(data.comments.page - 1)}>上一页</a>
			{:else}
				<span class="btn btn-sm disabled">上一页</span>
			{/if}
			<span>第 {data.comments.page} / {data.comments.totalPages} 页</span>
			{#if data.comments.page < data.comments.totalPages}
				<a class="btn btn-sm" href={commentPageHref(data.comments.page + 1)}>下一页</a>
			{:else}
				<span class="btn btn-sm disabled">下一页</span>
			{/if}
		</nav>
	{/if}
</section>

<style>
	.top-nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.8rem;
		margin-bottom: 0.65rem;
	}

	.head h1 {
		margin: 0.55rem 0 0;
		font-size: clamp(1.4rem, 5.4vw, 2rem);
		line-height: 1.25;
		letter-spacing: -0.02em;
	}

	.head-badges {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: center;
	}

	.category-link {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
		font-size: 0.8rem;
		font-weight: 600;
		color: #dbeafe;
	}

	.cat-dot {
		width: 0.55rem;
		height: 0.55rem;
		border-radius: 50%;
	}

	.summary {
		margin: 0.55rem 0 0;
		color: #c7d6ea;
		font-size: 0.96rem;
	}

	.meta-grid {
		display: grid;
		grid-template-columns: 1fr;
		gap: 0.65rem;
		margin-top: 0.9rem;
	}

	.meta-grid > div {
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
		font-size: 0.87rem;
	}

	.meta-label {
		font-size: 0.73rem;
		color: var(--faint);
		letter-spacing: 0.04em;
	}

	.head-actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
		align-items: center;
		align-self: end;
	}

	.plain-list {
		margin: 0;
		padding: 0;
		list-style: none;
		display: flex;
		flex-direction: column;
		gap: 0.4rem;
	}

	.plain-list li {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem 0.55rem;
		align-items: center;
	}

	.staff-panel {
		border-color: rgba(251, 191, 36, 0.3);
		background: linear-gradient(180deg, rgba(50, 35, 12, 0.55), rgba(15, 18, 26, 0.94));
	}

	.staff-panel h3 {
		margin: 0;
		font-size: 0.92rem;
	}

	.mini-form {
		padding: 0.7rem;
		border: 1px solid var(--border);
		border-radius: 10px;
		background: rgba(5, 10, 20, 0.4);
	}

	.body-text {
		font-size: 0.96rem;
		line-height: 1.75;
	}

	.submit-details {
		padding: 0.75rem 0.85rem;
		margin-bottom: 0.75rem;
	}

	.submit-details summary {
		cursor: pointer;
		color: var(--accent);
		font-weight: 600;
		font-size: 0.9rem;
	}

	.submit-details form {
		margin-top: 0.75rem;
	}

	.evidence-list {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
	}

	.evidence-card h3 {
		margin: 0.45rem 0 0.25rem;
		font-size: 1rem;
	}

	.evidence-head {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}

	.evidence-desc {
		margin: 0.3rem 0;
		font-size: 0.9rem;
		color: #c7d6ea;
	}

	.file-preview {
		margin-top: 0.55rem;
	}

	.file-preview img,
	.file-preview video {
		display: block;
		max-width: 100%;
		max-height: 420px;
		border-radius: 10px;
		border: 1px solid var(--border);
		background: #040812;
	}

	.evidence-meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.8rem;
		margin-top: 0.5rem;
	}

	.verification-note {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.6rem;
		align-items: center;
		margin-top: 0.5rem;
		padding: 0.55rem;
		border: 1px solid var(--border);
		border-radius: 9px;
		background: rgba(5, 10, 20, 0.4);
	}

	.verification-note p {
		flex-basis: 100%;
		margin: 0;
	}

	.evidence-actions {
		margin-top: 0.35rem;
	}

	.staff-verify {
		margin-top: 0.5rem;
		padding: 0.55rem;
		border: 1px dashed rgba(251, 191, 36, 0.35);
		border-radius: 9px;
	}

	.staff-verify summary {
		cursor: pointer;
		color: #fde68a;
		font-size: 0.84rem;
	}

	.staff-verify form {
		margin-top: 0.55rem;
	}

	.timeline {
		list-style: none;
		margin: 0 0 0.75rem;
		padding: 0;
		display: flex;
		flex-direction: column;
	}

	.timeline-item {
		position: relative;
		padding: 0 0 0.85rem 1rem;
		border-left: 2px solid rgba(148, 178, 220, 0.18);
		margin-left: 0.3rem;
	}

	.timeline-item::before {
		content: '';
		position: absolute;
		left: -0.32rem;
		top: 0.3rem;
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: var(--accent);
	}

	.timeline-head {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
		align-items: center;
		font-size: 0.86rem;
	}

	.timeline-body {
		margin: 0.3rem 0;
		font-size: 0.9rem;
		color: #c7d6ea;
	}

	.timeline-item p {
		margin: 0.2rem 0;
	}

	.vote-stats {
		display: flex;
		flex-direction: column;
		gap: 0.45rem;
	}

	.vote-stat {
		display: grid;
		grid-template-columns: 3.2rem 2.2rem 1fr;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.87rem;
	}

	.vote-label {
		color: var(--muted);
	}

	.vote-bar {
		height: 0.5rem;
		border-radius: 999px;
		background: rgba(148, 178, 220, 0.12);
		overflow: hidden;
	}

	.vote-bar span {
		display: block;
		height: 100%;
		border-radius: 999px;
		background: linear-gradient(90deg, #38bdf8, #818cf8);
	}

	.vote-form {
		margin-top: 0.75rem;
	}

	.radio-pill {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.42rem 0.7rem;
		border-radius: 999px;
		border: 1px solid var(--border-strong);
		background: rgba(5, 10, 20, 0.5);
		font-size: 0.85rem;
		cursor: pointer;
	}

	.comment-form {
		margin-bottom: 0.85rem;
		padding-bottom: 0.85rem;
		border-bottom: 1px solid var(--border);
	}

	.comments {
		display: flex;
		flex-direction: column;
	}

	@media (min-width: 760px) {
		.meta-grid {
			grid-template-columns: repeat(2, minmax(0, 1fr));
		}

		.head-actions {
			grid-column: 1 / -1;
		}
	}
</style>
