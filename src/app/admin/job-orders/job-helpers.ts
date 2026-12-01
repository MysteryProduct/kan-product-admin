import type { JobOrder } from '@/types/job-order';
import { ALLOWED_TRANSITIONS, bangkokDayKey, count, mapStatusToLabel, normalizeStatus, type BoardStatus, type StatusTab } from './board-model';

// Plain rules of the job order page (TASK-0378): the one menu every surface shows, the drawer's
// footer, the completion check, the status tabs that fit, and keeping the jobs on screen current.

export interface JobPermissions {
	/** Copying makes a new job, so it needs `add`. */
	canAdd: boolean;
	/** Start, finish, edit and cancel. */
	canEdit: boolean;
	canDelete: boolean;
}

export type JobActionKey = 'view' | 'start' | 'finish' | 'copy' | 'edit' | 'cancel' | 'delete';

/**
 * M1: the "⋯" menu of a job on the card, the list row, the calendar's day panel and the drawer.
 * Order and rights are those of the card menu before the redesign; a move reads "เริ่มผลิต" or
 * "ผลิตเสร็จ" instead of "เปลี่ยนสถานะ → …". The server checks every right again.
 */
export function jobMenuActions(job: Pick<JobOrder, 'job_order_status'>, perms: JobPermissions): JobActionKey[] {
	const status = normalizeStatus(job.job_order_status);
	const moves = ALLOWED_TRANSITIONS[status];
	const canMove = perms.canEdit && moves.length > 0;
	const closed = status === 'completed' || status === 'cancelled';
	const keys: JobActionKey[] = ['view'];
	if (canMove && moves.includes('in_progress')) keys.push('start');
	if (canMove && moves.includes('completed')) keys.push('finish');
	if (perms.canAdd) keys.push('copy');
	if (perms.canEdit && !closed) keys.push('edit');
	// Destructive commands last, under the menu's divider.
	if (canMove && moves.includes('cancelled')) keys.push('cancel');
	if (perms.canDelete && status !== 'completed') keys.push('delete');
	return keys;
}

export const JOB_ACTION_LABEL: Record<JobActionKey, string> = {
	view: 'ดูรายละเอียด',
	start: 'เริ่มผลิต',
	finish: 'ผลิตเสร็จ',
	copy: 'ทำสำเนาเป็นงานใหม่',
	edit: 'แก้ไขงาน',
	cancel: 'ยกเลิกงาน',
	delete: 'ลบงาน',
};

export interface DrawerFooterActions {
	/** The one filled button: the next step. */
	primary: 'start' | 'finish' | null;
	/** Outlined, then ghost, left to right. */
	secondary: ('edit' | 'copy')[];
	/** Danger buttons at the far end. */
	danger: ('cancel' | 'delete')[];
	/** Behind a "⋯" at the far end instead of buttons (pending: cancel and delete). */
	more: ('cancel' | 'delete')[];
}

/**
 * R3: the buttons at the foot of the drawer by status, kept to what the menu allows:
 * pending [เริ่มผลิต] · แก้ไขงาน · ทำสำเนา · ⋯ (ยกเลิกงาน, ลบงาน); in progress [ผลิตเสร็จ] · แก้ไขงาน ·
 * ทำสำเนา · ยกเลิกงาน; completed ทำสำเนา; cancelled ทำสำเนา · ลบงาน.
 */
export function drawerFooterActions(job: Pick<JobOrder, 'job_order_status'>, perms: JobPermissions): DrawerFooterActions {
	const allowed = new Set(jobMenuActions(job, perms));
	const has = <K extends JobActionKey>(keys: K[]) => keys.filter((key) => allowed.has(key));
	const status = normalizeStatus(job.job_order_status);
	const primary = status === 'pending' && allowed.has('start') ? 'start' : status === 'in_progress' && allowed.has('finish') ? 'finish' : null;
	const secondary = has<'edit' | 'copy'>(['edit', 'copy']);
	if (status === 'pending') return { primary, secondary, danger: [], more: has<'cancel' | 'delete'>(['cancel', 'delete']) };
	if (status === 'in_progress') return { primary, secondary, danger: has<'cancel' | 'delete'>(['cancel']), more: [] };
	if (status === 'cancelled') return { primary, secondary, danger: has<'cancel' | 'delete'>(['delete']), more: [] };
	return { primary, secondary, danger: [], more: [] };
}

export const COMPLETION_MESSAGES = {
	made: 'ผลิตได้จริง: ใส่จำนวนเต็มมากกว่า 0',
	defect: 'เสียหาย: ใส่จำนวนเต็มตั้งแต่ 0 ขึ้นไป',
	defectOverMade: 'จำนวนเสียหายต้องไม่มากกว่าจำนวนที่ผลิตได้',
};

export interface CompletionCheck {
	madeInvalid: boolean;
	defectInvalid: boolean;
	messages: string[];
	/** Both whole numbers, set only when the values may be sent. */
	values: { qty: number; defectQty: number } | null;
}

const WHOLE = /^\d+$/;

/**
 * S3: "ผลิตได้จริง" a whole number above 0, "เสียหาย" a whole number from 0 and not above it. The
 * whole text must be digits, so empty, "1.5", "-1" or "1e3" are refused instead of read as a number.
 */
export function checkCompletion(made: string, defect: string): CompletionCheck {
	const madeText = String(made ?? '').trim();
	const defectText = String(defect ?? '').trim();
	const madeOk = WHOLE.test(madeText) && Number(madeText) > 0;
	const defectOk = WHOLE.test(defectText);
	const messages: string[] = [];
	if (!madeOk) messages.push(COMPLETION_MESSAGES.made);
	if (!defectOk) messages.push(COMPLETION_MESSAGES.defect);
	if (madeOk && defectOk && Number(defectText) > Number(madeText)) {
		messages.push(COMPLETION_MESSAGES.defectOverMade);
		return { madeInvalid: true, defectInvalid: true, messages, values: null };
	}
	return { madeInvalid: !madeOk, defectInvalid: !defectOk, messages, values: messages.length ? null : { qty: Number(madeText), defectQty: Number(defectText) } };
}

/** S3/S4: what the completion block starts with; a job from a Custom request closes with its quantity only. */
export function completionStart(job: Pick<JobOrder, 'job_order_qty' | 'custom_request'>) {
	const qty = job.job_order_qty && job.job_order_qty > 0 ? String(job.job_order_qty) : '';
	return { made: qty, defect: '0', locked: Boolean(job.custom_request) };
}

/** Q7: "ย้าย JO… ไป ผลิตเสร็จแล้ว · 98 ชิ้น · เสีย 2" (no "· เสีย" for 0). */
export function completionToast(code: string, qty: number, defectQty: number) {
	return `ย้าย ${code} ไป ${mapStatusToLabel('completed')} · ${count(qty)} ชิ้น${defectQty > 0 ? ` · เสีย ${count(defectQty)}` : ''}`;
}

/** S2: "เริ่มผลิตไม่สำเร็จ {เหตุ} การ์ดกลับมาที่ “รอดำเนินการ” แล้ว". */
export function moveFailedText(target: BoardStatus, from: BoardStatus, reason: string) {
	const verb = target === 'in_progress' ? 'เริ่มผลิต' : target === 'completed' ? 'ปิดงาน' : `ย้ายไป ${mapStatusToLabel(target)}`;
	return `${verb}ไม่สำเร็จ ${reason} การ์ดกลับมาที่ “${mapStatusToLabel(from)}” แล้ว`.replace(/\s+/g, ' ');
}

export const STATUS_TABS: StatusTab[] = ['all', 'late', 'pending', 'in_progress', 'completed', 'cancelled'];

export interface TabSplitInput {
	selected: StatusTab;
	/** Below 640px: "ทั้งหมด", then "เลยกำหนด" or the chosen tab, then "อีก 4". */
	phone: boolean;
	/** Rendered width of each tab in STATUS_TABS order; missing until measured. */
	widths?: number[];
	/** Width of the tab row. */
	available?: number;
	/** Width of the "อีก N" button. */
	moreWidth?: number;
	gap?: number;
}

/**
 * P2: which status tabs show and which go behind "อีก N". Never scrolls: on wider screens as many
 * tabs as fit show in order, and a chosen tab that would be hidden takes the last place shown.
 */
export function splitStatusTabs({ selected, phone, widths, available, moreWidth = 0, gap = 0 }: TabSplitInput): { shown: StatusTab[]; hidden: StatusTab[] } {
	const all = STATUS_TABS;
	const pick = (shown: StatusTab[]) => ({ shown: all.filter((tab) => shown.includes(tab)), hidden: all.filter((tab) => !shown.includes(tab)) });
	if (phone) {
		const index = all.indexOf(selected);
		return pick(index > 1 ? [all[0], selected] : [all[0], all[1]]);
	}
	if (!widths || widths.length !== all.length || !available || available <= 0) return pick(all);
	const total = widths.reduce((sum, width) => sum + width, 0) + gap * (all.length - 1);
	if (total <= available) return pick(all);

	const room = available - moreWidth - gap;
	const fits = (tabs: StatusTab[]) => tabs.reduce((sum, tab) => sum + widths[all.indexOf(tab)], 0) + gap * Math.max(0, tabs.length - 1) <= room;
	const shown: StatusTab[] = [];
	for (const tab of all) {
		if (!fits([...shown, tab])) break;
		shown.push(tab);
	}
	if (!shown.includes(selected)) {
		// The chosen tab stays in view: drop the last shown tabs until it fits after them.
		while (shown.length > 0 && !fits([...shown, selected])) shown.pop();
		shown.push(selected);
	}
	if (shown.length === 0) shown.push(all[0]);
	return pick(shown);
}

export interface DateRange {
	start: string;
	end: string;
}

/** Same rule as the API's list: inside the target-date range, and a job without a target date is in every range. */
export function inRange(job: Pick<JobOrder, 'target_date'>, range: DateRange): boolean {
	const day = bangkokDayKey(job.target_date ?? null);
	if (!day) return true;
	if (range.start && day < range.start) return false;
	if (range.end && day > range.end) return false;
	return true;
}

/** The fields a card, a row or the drawer reads; a save response without them is followed by reading the job. */
const CARD_FIELDS = ['employee', 'size', 'color', 'productVariant', 'custom_request'] as const;

export function hasCardFields(value: unknown): value is JobOrder {
	if (!value || typeof value !== 'object') return false;
	const record = value as Record<string, unknown>;
	return typeof record.job_order_id === 'string' && CARD_FIELDS.every((field) => Object.hasOwn(record, field));
}

/** P5: puts a saved job in place, adds a new one in range and drops one that left the range. */
export function upsertJob(list: JobOrder[], job: JobOrder, range: DateRange): JobOrder[] {
	const index = list.findIndex((item) => item.job_order_id === job.job_order_id);
	const keep = inRange(job, range);
	if (index < 0) return keep ? [...list, job] : list;
	if (!keep) return list.filter((item) => item.job_order_id !== job.job_order_id);
	const next = list.slice();
	next[index] = job;
	return next;
}

export function removeJob(list: JobOrder[], jobId: string): JobOrder[] {
	return list.some((item) => item.job_order_id === jobId) ? list.filter((item) => item.job_order_id !== jobId) : list;
}

/** What the page shows of a job; two loads with the same signature look the same on screen. */
export function jobSignature(job: JobOrder): string {
	const materials = (job.jobOrderMaterials || job.job_order_materials || []).map((item) => [item.material_id, item.material_qty]);
	return JSON.stringify([
		job.job_order_status,
		job.job_order_name,
		job.job_order_description ?? '',
		job.job_order_qty ?? null,
		job.job_order_defect_qty ?? null,
		job.job_order_type,
		bangkokDayKey(job.target_date ?? null),
		job.employee_id ?? null,
		job.size?.size_name ?? job.size_id ?? null,
		job.color?.color_name ?? job.color_id ?? null,
		job.product_variant_id ?? null,
		job.custom_request?.code ?? null,
		materials,
	]);
}

export interface JobsDiff {
	added: number;
	changed: number;
	removed: number;
}

/** P9: how a fresh load differs from the jobs on screen. */
export function diffJobs(current: JobOrder[], next: JobOrder[]): JobsDiff {
	const before = new Map(current.map((job) => [job.job_order_id, jobSignature(job)]));
	const after = new Set<string>();
	let added = 0;
	let changed = 0;
	for (const job of next) {
		after.add(job.job_order_id);
		const old = before.get(job.job_order_id);
		if (old === undefined) added += 1;
		else if (old !== jobSignature(job)) changed += 1;
	}
	const removed = current.filter((job) => !after.has(job.job_order_id)).length;
	return { added, changed, removed };
}

/** "มีงานใหม่ 1 งาน · แสดง", or "มีการเปลี่ยนแปลง 3 งาน · แสดง" once any job changed or left; null when nothing differs. */
export function refreshLabel(diff: JobsDiff): string | null {
	const total = diff.added + diff.changed + diff.removed;
	if (total === 0) return null;
	if (diff.changed === 0 && diff.removed === 0) return `มีงานใหม่ ${count(diff.added)} งาน · แสดง`;
	return `มีการเปลี่ยนแปลง ${count(total)} งาน · แสดง`;
}

const CLOCK = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false });

/** "14:32" in Thailand. */
export const clockText = (date: Date) => CLOCK.format(date);
