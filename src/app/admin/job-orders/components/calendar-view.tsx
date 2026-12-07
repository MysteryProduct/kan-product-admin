'use client';

import { useEffect, useMemo, useRef } from 'react';
import RowMenu from '@/components/RowMenu';
import type { JobOrder } from '@/types/job-order';
import { bangkokDayKey, BOARD_COLUMNS, buildCalendarCells, cardQuantity, count, getDueInfo, getVariantLabel, mapStatusToLabel, normalizeStatus, toIsoDate, WEEKDAY_LABELS } from '../board-model';
import type { JobPermissions } from '../job-helpers';
import { useJobMoveState } from '../move-state';
import { NextStepButton, type JobCardActions } from './job-card';
import { jobMenuItems } from './job-menu';

const MONTH_TITLE = new Intl.DateTimeFormat('th-TH', { month: 'long', year: 'numeric' });
const WEEKDAY = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', weekday: 'long' });
const DAY_LONG = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'long', year: 'numeric' });
const DAY_SHORT = new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', year: 'numeric' });
const STEP: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

const noonOf = (dayKey: string) => new Date(`${dayKey}T12:00:00+07:00`);

/** The colour of a job's bar, dot and row: overdue first, then its status (sheet 2). */
export const dayTone = (job: JobOrder, now: Date = new Date()) =>
	getDueInfo(job, now).late ? 'danger' : BOARD_COLUMNS.find((column) => column.key === normalizeStatus(job.job_order_status))?.tone ?? 'neutral';

/** A day's jobs with the overdue ones first, otherwise in the order loaded (ScrCalendar). */
export const lateFirst = (jobs: JobOrder[], now: Date = new Date()) =>
	jobs.map((job, index) => ({ job, index, late: getDueInfo(job, now).late })).sort((a, b) => Number(b.late) - Number(a.late) || a.index - b.index).map((item) => item.job);

/** The jobs whose target date is this Bangkok day, overdue first. */
export const jobsOfDay = (jobs: JobOrder[], dayKey: string, now: Date = new Date()) =>
	lateFirst(jobs.filter((job) => bangkokDayKey(job.target_date ?? null) === dayKey), now);

/**
 * K2: what a day cell says to a screen reader, e.g. "วันจันทร์ 30 พฤศจิกายน 2569 วันนี้ มี 2 งาน เลยกำหนด 1 งาน".
 * A day of the month before or after says so in brackets.
 */
export const dayCellLabel = (dayKey: string, monthKey: string, todayKey: string, jobs: JobOrder[], now: Date = new Date()) => {
	const noon = noonOf(dayKey);
	const parts = [`${WEEKDAY.format(noon)} ${DAY_LONG.format(noon)}`];
	if (dayKey === todayKey) parts.push('วันนี้');
	const cellMonth = dayKey.slice(0, 7);
	if (cellMonth > monthKey) parts.push('(เดือนถัดไป)');
	else if (cellMonth < monthKey) parts.push('(เดือนก่อน)');
	parts.push(jobs.length > 0 ? `มี ${count(jobs.length)} งาน` : 'ไม่มีงาน');
	const late = jobs.filter((job) => getDueInfo(job, now).late).length;
	if (late > 0) parts.push(`เลยกำหนด ${count(late)} งาน`);
	return parts.join(' ');
};

/** K3: the drawer's heading for a day, "วันจันทร์ 30 พ.ย. 2569 (วันนี้)". */
export const dayTitle = (dayKey: string, todayKey: string) => {
	const noon = noonOf(dayKey);
	return `${WEEKDAY.format(noon)} ${DAY_SHORT.format(noon)}${dayKey === todayKey ? ' (วันนี้)' : ''}`;
};

/** K3: "{n} งาน · {pieces} ชิ้น" under the day's heading; a finished job counts what was made (TASK-0378 Q7). */
export const daySummary = (jobs: JobOrder[]) =>
	`${count(jobs.length)} งาน · ${count(jobs.reduce((sum, job) => sum + (Number(job.job_order_qty) || 0), 0))} ชิ้น`;

/** K5: the drawer's way back from a job to its day, "กลับไปวันที่ 30". */
export const dayBackLabel = (dayKey: string) => `กลับไปวันที่ ${Number(dayKey.slice(8, 10))}`;

/** K4: the unfinished jobs nearest their target day, shown on a day without jobs (TASK-0323 behaviour). */
export const unfinishedJobs = (jobs: JobOrder[]) =>
	jobs
		.filter((job) => ['pending', 'in_progress'].includes(normalizeStatus(job.job_order_status)))
		.sort((a, b) => (bangkokDayKey(a.target_date ?? null) ?? '9').localeCompare(bangkokDayKey(b.target_date ?? null) ?? '9'))
		.slice(0, 4);

/** The line under a job's name in the day drawer: code, quantity and status, and how late an overdue job is (sheet 2). */
export const dayRowMeta = (job: JobOrder, now: Date = new Date()) => {
	const due = getDueInfo(job, now);
	const late = due.late && due.days !== null ? [`เลย ${count(-due.days)} วัน`] : [];
	return [job.job_order_code, cardQuantity(job), mapStatusToLabel(normalizeStatus(job.job_order_status)), ...late].join(' · ');
};

interface CalendarViewProps {
	isLoading: boolean;
	monthDate: Date;
	/** The shown days' jobs left after the filters and the status tab. */
	jobs: JobOrder[];
	todayKey: string;
	/** The day holding the grid's one tab stop. */
	selectedDay: string;
	/** The day whose drawer is open. */
	openDay: string | null;
	onSelectDay: (dayKey: string) => void;
	onOpenDay: (dayKey: string) => void;
	onMoveMonth: (direction: -1 | 1) => void;
	onToday: () => void;
}

/**
 * The month of target days at the content's full width (TASK-0381 K1). Days are buttons in one tab stop: the arrow
 * keys move it, into the next or previous month too (K2); a click, Enter or Space opens the day in the drawer (K3).
 * Each cell holds both the bars (640px and up) and the phone's dots; CSS shows one, so no breakpoint remounts it.
 */
export default function CalendarView({ isLoading, monthDate, jobs, todayKey, selectedDay, openDay, onSelectDay, onOpenDay, onMoveMonth, onToday }: CalendarViewProps) {
	const cells = useMemo(() => buildCalendarCells(monthDate, jobs), [monthDate, jobs]);
	const gridRef = useRef<HTMLDivElement | null>(null);
	const focusAfterMove = useRef(false);

	// After an arrow key the chosen day may be in a re-rendered month, so focus follows once it exists.
	useEffect(() => {
		if (!focusAfterMove.current) return;
		const target = gridRef.current?.querySelector<HTMLButtonElement>(`[data-day="${selectedDay}"]`);
		if (target) {
			target.focus();
			focusAfterMove.current = false;
		}
	}, [selectedDay, cells]);

	const now = new Date();
	const monthKey = toIsoDate(monthDate).slice(0, 7);
	const monthAt = (offset: number) => MONTH_TITLE.format(new Date(monthDate.getFullYear(), monthDate.getMonth() + offset, 1));
	const tabStop = cells.some((cell) => cell.dateKey === selectedDay) ? selectedDay : cells.find((cell) => cell.inCurrentMonth)?.dateKey;

	return (
		<section className="ka-jo-cal" aria-label={`ปฏิทินงานผลิต ${MONTH_TITLE.format(monthDate)}`} aria-busy={isLoading || undefined}>
			<div className="ka-jo-cal__head">
				<button type="button" className="ka-btn ka-btn--icon" aria-label={`เดือนก่อน (${monthAt(-1)})`} onClick={() => onMoveMonth(-1)}>
					<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
				</button>
				<button type="button" className="ka-btn ka-btn--icon" aria-label={`เดือนถัดไป (${monthAt(1)})`} onClick={() => onMoveMonth(1)}>
					<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
				</button>
				<h2 className="ka-jo-cal__title" aria-live="polite">{MONTH_TITLE.format(monthDate)}</h2>
				<button type="button" className="ka-btn" onClick={onToday}>วันนี้</button>
				<span className="ka-jo-cal__hint">ลูกศรเลื่อนวัน</span>
			</div>
			<div className="ka-jo-cal__wk" aria-hidden="true">
				{WEEKDAY_LABELS.map((dayLabel) => <span key={dayLabel}>{dayLabel}</span>)}
			</div>
			<div className="ka-jo-cal__cells" ref={gridRef}>
				{cells.map((cell) => {
					const dayJobs = lateFirst(cell.jobs, now);
					const shown = dayJobs.slice(0, 2);
					const more = dayJobs.length - shown.length;
					return (
						<button
							key={cell.dateKey}
							type="button"
							className="ka-jo-cal__day"
							data-day={cell.dateKey}
							data-out={cell.inCurrentMonth ? undefined : true}
							data-today={cell.dateKey === todayKey || undefined}
							aria-label={dayCellLabel(cell.dateKey, monthKey, todayKey, cell.jobs, now)}
							aria-pressed={cell.dateKey === openDay}
							aria-current={cell.dateKey === todayKey ? 'date' : undefined}
							tabIndex={cell.dateKey === tabStop ? 0 : -1}
							onClick={(event) => {
								// Safari does not focus a clicked button; the drawer returns focus to what had it when it opened.
								event.currentTarget.focus();
								onOpenDay(cell.dateKey);
							}}
							onKeyDown={(event) => {
								const step = STEP[event.key];
								if (!step) return;
								event.preventDefault();
								focusAfterMove.current = true;
								onSelectDay(toIsoDate(new Date(cell.date.getFullYear(), cell.date.getMonth(), cell.date.getDate() + step)));
							}}
						>
							<span className="ka-jo-cal__n numeric">{cell.date.getDate()}</span>
							{shown.map((job) => <span key={job.job_order_id} className="ka-jo-cal__bar" data-tone={dayTone(job, now)}>{getVariantLabel(job).title}</span>)}
							{more > 0 && <span className="ka-jo-cal__more numeric">+{count(more)} งาน</span>}
							{shown.length > 0 && (
								<span className="ka-jo-cal__dots">
									{shown.map((job) => <span key={job.job_order_id} data-tone={dayTone(job, now)} />)}
									{more > 0 && <span className="ka-jo-cal__more numeric">+{count(more)}</span>}
								</span>
							)}
						</button>
					);
				})}
			</div>
		</section>
	);
}

/** A refused move under the row's text, with "ลองอีกครั้ง" (TASK-0378 S2). */
function MoveError({ jobId }: { jobId: string }) {
	const { error } = useJobMoveState(jobId);
	if (!error) return null;
	return (
		<div role="alert" className="ka-jo-card__err ka-jo-dl__err">
			<span>{error.text}</span>
			<button type="button" className="ka-jo-card__retry" onClick={error.retry}>ลองอีกครั้ง</button>
		</div>
	);
}

/** One job in the day drawer: status dot, name (opens the job in the same drawer), meta, the next step and "⋯" (M1). */
function DayRow({ job, meta, perms, actions, now }: { job: JobOrder; meta: string; perms: JobPermissions; actions: JobCardActions; now: Date }) {
	const { saving } = useJobMoveState(job.job_order_id);
	const titleRef = useRef<HTMLButtonElement | null>(null);
	// While saving, the next button gives way to "กำลังบันทึก…" and focus would fall out of the drawer to the page:
	// it stays in the row, on the job's name.
	useEffect(() => {
		if (saving && (!document.activeElement || document.activeElement === document.body)) titleRef.current?.focus();
	}, [saving]);
	return (
		<li className="ka-jo-dl__row" data-job={job.job_order_id} aria-busy={saving || undefined}>
			<span className="ka-jo-dl__dot" data-tone={dayTone(job, now)} aria-hidden="true" />
			<span className="ka-jo-dl__body">
				<button ref={titleRef} type="button" className="ka-jo-dl__title" onClick={() => actions.onView(job)}>{getVariantLabel(job).title}</button>
				<span className="ka-jo-dl__meta numeric">{meta}</span>
			</span>
			<span className="ka-jo-dl__acts">
				<NextStepButton job={job} canEdit={perms.canEdit} onMove={actions.onMove} showError={false} />
				<RowMenu label={`จัดการ ${job.job_order_code}`} items={jobMenuItems(job, perms, actions.onAction, { saving })} triggerClassName="ka-btn ka-btn--ghost ka-btn--icon ka-jo-card__menu" />
			</span>
			<MoveError jobId={job.job_order_id} />
		</li>
	);
}

interface CalendarDayListProps {
	dayKey: string;
	/** The shown days' jobs left after the filters and the status tab. */
	jobs: JobOrder[];
	perms: JobPermissions;
	actions: JobCardActions;
	/** The job whose detail the drawer came back from: its name gets focus again (K5). */
	returnTo: string | null;
}

/**
 * The drawer's day mode (K3, K4): the day's jobs, or on a day without jobs the message and the unfinished jobs nearest
 * their target day. Coming back from a job's detail, focus goes to that job's name, or into the list if it has gone.
 * On the drawer's first opening the list leaves focus to `Modal`.
 */
export function CalendarDayList({ dayKey, jobs, perms, actions, returnTo }: CalendarDayListProps) {
	const listRef = useRef<HTMLDivElement | null>(null);
	// Read once: focus moves only on arrival from the job's detail, never on a later render.
	const arrivedFrom = useRef(returnTo);
	const now = new Date();
	const dayJobs = jobsOfDay(jobs, dayKey, now);
	const unfinished = dayJobs.length === 0 ? unfinishedJobs(jobs) : [];

	// A job that closes itself (cancelled from its detail) also lands here, with focus gone to the page: it goes to the list.
	useEffect(() => {
		const jobId = arrivedFrom.current;
		const active = document.activeElement;
		if (!jobId && active && active !== document.body) return;
		const root = listRef.current;
		const target = (jobId ? root?.querySelector<HTMLElement>(`[data-job="${jobId}"] .ka-jo-dl__title`) : null) ?? root?.querySelector<HTMLElement>('button');
		(target ?? root?.closest<HTMLElement>('[role="dialog"]'))?.focus();
	}, []);

	// A row that leaves while the drawer stays open (deleted, cancelled, or moved out of the status tab) takes focus
	// with it, and `Modal` cannot give it back to a ⋯ that is gone: once the change has settled, focus goes into the list.
	const rowIds = (dayJobs.length > 0 ? dayJobs : unfinished).map((job) => job.job_order_id).join(' ');
	const firstRowIds = useRef(rowIds);
	useEffect(() => {
		if (rowIds === firstRowIds.current) return;
		firstRowIds.current = rowIds;
		const timer = window.setTimeout(() => {
			const active = document.activeElement;
			if (active && active !== document.body && active.isConnected) return;
			const root = listRef.current;
			(root?.querySelector<HTMLElement>('.ka-jo-dl__title') ?? root?.closest<HTMLElement>('[role="dialog"]'))?.focus();
		}, 0);
		return () => window.clearTimeout(timer);
	}, [rowIds]);

	return (
		<div className="ka-jo-dl" ref={listRef}>
			{dayJobs.length > 0 ? (
				<ul className="ka-jo-dl__list">
					{dayJobs.map((job) => <DayRow key={job.job_order_id} job={job} meta={dayRowMeta(job, now)} perms={perms} actions={actions} now={now} />)}
				</ul>
			) : (
				<>
					<p className="ka-jo-dl__none">ไม่มีงานครบกำหนดวันนี้</p>
					{unfinished.length > 0 && (
						<>
							<h3 className="ka-jo-dl__h">งานที่ยังไม่เสร็จ</h3>
							<ul className="ka-jo-dl__list">
								{unfinished.map((job) => (
									<DayRow
										key={job.job_order_id}
										job={job}
										meta={[job.job_order_code, getDueInfo(job, now).text, mapStatusToLabel(normalizeStatus(job.job_order_status))].join(' · ')}
										perms={perms}
										actions={actions}
										now={now}
									/>
								))}
							</ul>
						</>
					)}
				</>
			)}
		</div>
	);
}
