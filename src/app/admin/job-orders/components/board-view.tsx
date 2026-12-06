'use client';

import { useEffect, useRef, type DragEvent } from 'react';
import type { JobOrder } from '@/types/job-order';
import {
	ALLOWED_TRANSITIONS,
	BOARD_COLUMNS,
	cardDimmed,
	columnDimmed,
	colStartFor,
	columnPieces,
	count,
	getDueInfo,
	mediumColumns,
	NO_SEARCH_MATCH,
	normalizeStatus,
	type BoardLayout,
	type BoardStatus,
	type StatusTab,
} from '../board-model';
import { JOB_ACTION_LABEL } from '../job-helpers';
import type { CompletionDraft } from '../use-status-moves';
import JobCard, { type JobCardActions } from './job-card';

interface BoardViewProps {
	isLoading: boolean;
	grouped: Record<BoardStatus, JobOrder[]>;
	columnVisible: Record<BoardStatus, number>;
	dragOverColumn: BoardStatus | null;
	setDragOverColumn: (column: BoardStatus | null) => void;
	draggingJobId: string | null;
	onDrop: (column: BoardStatus) => void;
	onLoadMore: (column: BoardStatus) => void;
	canAdd: boolean;
	canEdit: boolean;
	canDelete: boolean;
	actions: JobCardActions;
	layout: BoardLayout;
	onLayoutChange: (layout: BoardLayout) => void;
	/** Opens or folds the cancelled column (B2); folding it on its own tab goes back to "ทั้งหมด". */
	onToggleCancelled: () => void;
	statusTab: StatusTab;
	/** The job whose drawer is open. */
	selectedJobId: string | null;
	/** The completion block; a card shows it when the job's drawer is not open (C4). */
	completion: CompletionDraft | null;
	/** The search box holds text, so an empty column says nothing matched (B1). */
	searching: boolean;
}

const ICON_PREV = 'M15 19l-7-7 7-7';
const ICON_NEXT = 'M9 5l7 7-7 7';
const ICON_FOLD = 'M6 18L18 6M6 6l12 12';

/** What a column says while a card is dragged over the board (sheet 2 "วางได้" / "วางไม่ได้"). */
const dropHint = (from: BoardStatus, to: BoardStatus, allowed: boolean) => {
	if (allowed) return `ปล่อยเพื่อ “${to === 'in_progress' ? JOB_ACTION_LABEL.start : to === 'completed' ? JOB_ACTION_LABEL.finish : JOB_ACTION_LABEL.cancel}”`;
	return from === 'pending' && to === 'completed' ? 'ต้องเริ่มผลิตก่อนจึงปิดงานได้' : null;
};

/**
 * The board (B1–B6): wide screens show three columns with "ยกเลิก" folded into a narrow button; Medium
 * shows two at a time behind ‹ › and a column switcher; phones show one, picked from a 2×2 switcher.
 * Nothing scrolls sideways (TASK-0378 D5). A status tab fades the other columns and brings its own into
 * view; "เลยกำหนด" fades the cards that are not overdue. Which columns a width shows is CSS on data
 * attributes, so the layout follows the window without measuring it.
 */
export default function BoardView({
	isLoading,
	grouped,
	columnVisible,
	dragOverColumn,
	setDragOverColumn,
	draggingJobId,
	onDrop,
	onLoadMore,
	canAdd,
	canEdit,
	canDelete,
	actions,
	layout,
	onLayoutChange,
	onToggleCancelled,
	statusTab,
	selectedJobId,
	completion,
	searching,
}: BoardViewProps) {
	const draggingJob = draggingJobId ? BOARD_COLUMNS.flatMap((column) => grouped[column.key] || []).find((job) => job.job_order_id === draggingJobId) : undefined;
	const dragFrom = draggingJob ? normalizeStatus(draggingJob.job_order_status) : null;
	const medium = mediumColumns(layout.colStart);
	const cancelledCount = (grouped.cancelled || []).length;

	// C4: a card's block that closes after its job moved to a card the board does not draw (a hidden column, or past
	// the column's loaded cards) leaves no card to take focus; the column's "โหลดเพิ่ม" or its switcher button does.
	// Only a block that closed after saving: one cancelled or dropped off screen leaves focus where the user put it.
	const heldBlock = useRef<{ id: string; busy: boolean } | null>(null);
	const cardBlockId = completion && selectedJobId !== completion.job.job_order_id ? completion.job.job_order_id : null;
	const cardBlockBusy = Boolean(cardBlockId && completion?.busy);
	useEffect(() => {
		if (cardBlockId) {
			heldBlock.current = { id: cardBlockId, busy: cardBlockBusy };
			return;
		}
		const held = heldBlock.current;
		heldBlock.current = null;
		const active = document.activeElement;
		if (!held?.busy || (active && active !== document.body)) return;
		const id = held.id;
		if (document.querySelector(`.ka-jo-card[data-job="${id}"]`)?.getClientRects().length) return;
		const key = BOARD_COLUMNS.find((column) => (grouped[column.key] || []).some((job) => job.job_order_id === id))?.key;
		if (!key) return;
		const targets = document.querySelectorAll<HTMLElement>(`.ka-col[data-col="${key}"] .ka-col__more, .ka-jo-colswitch__btn[data-col="${key}"]`);
		Array.from(targets).find((target) => target.getClientRects().length > 0)?.focus();
	}, [cardBlockId, cardBlockBusy, grouped]);
	const atStart = layout.colStart <= 0;
	const atEnd = layout.colStart >= 2;
	// The steps at an end use aria-disabled, not disabled, so a keyboard press that reaches the end keeps focus on the step.

	const dropHandlers = (key: BoardStatus) => ({
		onDragOver: (event: DragEvent) => {
			event.preventDefault();
			setDragOverColumn(key);
		},
		onDragLeave: (event: DragEvent) => {
			// dragleave also fires when the pointer moves onto a card inside the column; only clear on leaving the column.
			if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
			setDragOverColumn(null);
		},
		onDrop: (event: DragEvent) => {
			event.preventDefault();
			onDrop(key);
		},
	});

	const switcher = (variant: 'md' | 'sm') => (
		<div role="group" aria-label={variant === 'md' ? 'คอลัมน์ที่แสดง (ครั้งละ 2 คอลัมน์)' : 'เลือกคอลัมน์ที่แสดง'} className={`ka-jo-colswitch ka-jo-colswitch--${variant}`}>
			{BOARD_COLUMNS.map((column) => {
				const shown = variant === 'md' ? medium.includes(column.key) : layout.mobileCol === column.key;
				return (
					<button
						key={column.key}
						type="button"
						className="ka-jo-colswitch__btn numeric"
						data-col={column.key}
						aria-pressed={shown}
						onClick={() => onLayoutChange(variant === 'md' ? { ...layout, colStart: colStartFor(column.key, layout.colStart) } : { ...layout, mobileCol: column.key })}
					>
						{variant === 'md' ? column.label : column.short} {count((grouped[column.key] || []).length)}
					</button>
				);
			})}
		</div>
	);

	return (
		<div className="ka-jo-board">
			<div className="ka-jo-colnav ka-jo-colnav--md">
				<button type="button" className="ka-jo-colnav__step" aria-label="คอลัมน์ก่อนหน้า" aria-disabled={atStart} onClick={() => !atStart && onLayoutChange({ ...layout, colStart: layout.colStart - 1 })}>
					<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d={ICON_PREV} /></svg>
				</button>
				{switcher('md')}
				<button type="button" className="ka-jo-colnav__step" aria-label="คอลัมน์ถัดไป" aria-disabled={atEnd} onClick={() => !atEnd && onLayoutChange({ ...layout, colStart: layout.colStart + 1 })}>
					<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d={ICON_NEXT} /></svg>
				</button>
			</div>
			<div className="ka-jo-colnav ka-jo-colnav--sm">{switcher('sm')}</div>

			<div className="ka-board" role="region" aria-label="บอร์ดงานผลิต" aria-busy={isLoading || undefined}>
				{BOARD_COLUMNS.map((column) => {
					const cards = grouped[column.key] || [];
					const visibleCount = columnVisible[column.key];
					const visibleCards = cards.slice(0, visibleCount);
					const remaining = cards.length - visibleCount;
					const allowed = dragFrom ? ALLOWED_TRANSITIONS[dragFrom].includes(column.key) : false;
					const dropState = !dragFrom || dragFrom === column.key ? undefined : allowed ? 'allowed' : 'blocked';
					const hint = dragFrom && dragFrom !== column.key ? dropHint(dragFrom, column.key, allowed) : null;
					const pieces = count(columnPieces(cards));
					const n = count(cards.length);
					const isCancelled = column.key === 'cancelled';
					return (
						<section
							key={column.key}
							aria-label={`${column.label} ${n} งาน ${pieces} ชิ้น`}
							data-col={column.key}
							data-drop={dropState}
							data-lg={isCancelled && !layout.showCancelled ? 'off' : undefined}
							data-md={medium.includes(column.key) ? undefined : 'off'}
							data-sm={layout.mobileCol === column.key ? undefined : 'off'}
							data-dim={columnDimmed(statusTab, column.key) || undefined}
							{...dropHandlers(column.key)}
							className={`ka-col ${dragOverColumn === column.key && dropState === 'allowed' ? 'ka-col--over' : ''}`}
							style={{ ['--c' as string]: column.color }}
						>
							<div className="ka-col__head">
								<span className="ka-col__dot" aria-hidden="true" />
								<h2 className="ka-col__name">{column.label}</h2>
								<span className="ka-col__n numeric">{n}</span>
								<span className="ka-col__pcs numeric">{pieces} ชิ้น</span>
								{isCancelled && layout.showCancelled && (
									<button type="button" className="ka-col__fold" aria-label="ย่อคอลัมน์ยกเลิก" aria-expanded="true" onClick={onToggleCancelled}>
										<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" d={ICON_FOLD} /></svg>
									</button>
								)}
							</div>
							<div className="ka-col__list">
								{hint && <p className="ka-col__empty ka-col__hint">{hint}</p>}
								{!hint && cards.length === 0 && <p className="ka-col__empty">{searching ? NO_SEARCH_MATCH : column.empty}</p>}
								{visibleCards.map((job) => (
									<JobCard
										key={job.job_order_id}
										job={job}
										canAdd={canAdd}
										canEdit={canEdit}
										canDelete={canDelete}
										isDragging={draggingJobId === job.job_order_id}
										selected={selectedJobId === job.job_order_id}
										dimmed={cardDimmed(statusTab, getDueInfo(job).late)}
										completion={completion && completion.job.job_order_id === job.job_order_id && selectedJobId !== job.job_order_id ? completion : null}
										actions={actions}
									/>
								))}
								{remaining > 0 && (
									<button type="button" className="ka-col__more" onClick={() => onLoadMore(column.key)}>
										โหลดเพิ่ม ({count(remaining)} งาน)
									</button>
								)}
							</div>
						</section>
					);
				})}
				{!layout.showCancelled && (
					<button
						type="button"
						className="ka-col-fold"
						aria-label={`แสดงคอลัมน์ยกเลิก ${count(cancelledCount)} งาน`}
						aria-expanded="false"
						data-dim={columnDimmed(statusTab, 'cancelled') || undefined}
						data-drop={!dragFrom ? undefined : ALLOWED_TRANSITIONS[dragFrom].includes('cancelled') ? 'allowed' : 'blocked'}
						onClick={onToggleCancelled}
						{...dropHandlers('cancelled')}
					>
						<span className="ka-col__dot" aria-hidden="true" style={{ ['--c' as string]: 'var(--neutral)' }} />
						<span className="ka-col-fold__label">ยกเลิก</span>
						<span className="ka-col__n numeric">{count(cancelledCount)}</span>
					</button>
				)}
			</div>
		</div>
	);
}
