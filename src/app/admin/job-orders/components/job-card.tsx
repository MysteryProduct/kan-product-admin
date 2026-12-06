'use client';

import { memo, useEffect, useRef } from 'react';
import RowMenu from '@/components/RowMenu';
import type { JobOrder } from '@/types/job-order';
import { ALLOWED_TRANSITIONS, cardQuantity, getAssigneeName, getDueInfo, getVariantLabel, initial, normalizeStatus, TYPE_LABEL, type BoardStatus } from '../board-model';
import type { JobActionKey } from '../job-helpers';
import { cardFocus, useJobMoveState } from '../move-state';
import type { CompletionDraft } from '../use-status-moves';
import CompletionBlock from './completion-block';
import { jobMenuItems } from './job-menu';

export interface JobCardActions {
	onView: (job: JobOrder) => void;
	onCopy: (job: JobOrder) => void;
	onEdit: (job: JobOrder) => void;
	onDelete: (job: JobOrder) => void;
	onMove: (job: JobOrder, status: BoardStatus) => void;
	/** A command of the M1 menu. */
	onAction: (key: JobActionKey, job: JobOrder) => void;
	onDragStart: (jobId: string) => void;
	onDragEnd: () => void;
	/** Board only (C4): "ผลิตเสร็จ" on a card opens the completion block in that card. */
	onFinishHere?: (job: JobOrder) => void;
	onCompletionChange?: (patch: { made?: string; defect?: string }) => void;
	onCompletionConfirm?: () => void;
	onCompletionCancel?: () => void;
}

/** The forward step of a job, or null when it has none: pending starts, in progress finishes. */
export const nextStep = (job: JobOrder, canEdit: boolean): { status: BoardStatus; label: string } | null => {
	if (!canEdit) return null;
	const status = normalizeStatus(job.job_order_status);
	if (status === 'pending' && ALLOWED_TRANSITIONS.pending.includes('in_progress')) return { status: 'in_progress', label: 'เริ่มผลิต' };
	if (status === 'in_progress' && ALLOWED_TRANSITIONS.in_progress.includes('completed')) return { status: 'completed', label: 'ผลิตเสร็จ' };
	return null;
};

/**
 * "เริ่มผลิต →" / "ผลิตเสร็จ →": the same move as dragging to the next column, so completion still asks
 * for the quantities. While the move saves it reads "กำลังบันทึก…" and cannot be pressed again (S1);
 * a refused move shows why, with "ลองอีกครั้ง" (S2).
 */
export function NextStepButton({ job, canEdit, onMove, showError = true }: {
	job: JobOrder;
	canEdit: boolean;
	onMove: JobCardActions['onMove'];
	/** The board card draws the refused move below its footer instead (sheet 2). */
	showError?: boolean;
}) {
	const { saving, error } = useJobMoveState(job.job_order_id);
	const step = nextStep(job, canEdit);
	if (saving) {
		return (
			<span className="ka-jo-saving" role="status" aria-busy="true">
				<span className="ka-jo-spin" aria-hidden="true" />
				กำลังบันทึก…
			</span>
		);
	}
	return (
		<>
			{showError && error && (
				<span role="alert" className="ka-jo-move-err ka-jo-move-err--inline">
					<span>{error.text}</span>
					<button type="button" className="ka-btn ka-btn--sm" onClick={error.retry}>ลองอีกครั้ง</button>
				</span>
			)}
			{step && (
				<button type="button" className="ka-jo-next" aria-label={`${step.label} ${job.job_order_code}`} onClick={() => onMove(job, step.status)}>
					{step.label}
					<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M13 6l6 6-6 6" /></svg>
				</button>
			)}
		</>
	);
}

/**
 * A board card (C1–C4), memoised so a keystroke in the search box, or a drag entering a column, does not
 * rebuild every card. The title opens the job's drawer (a click elsewhere on the card does too); the
 * forward-step button and the "⋯" menu are the keyboard and touch alternatives to dragging (WCAG 2.5.7).
 * "ผลิตเสร็จ" here opens the completion block inside the card, unless the job's drawer is open.
 */
const JobCard = memo(function JobCard({
	job,
	canAdd,
	canEdit,
	canDelete,
	isDragging,
	selected = false,
	dimmed = false,
	completion = null,
	actions,
}: {
	job: JobOrder;
	/** A copy is a new job, so it needs the add permission, not edit. */
	canAdd: boolean;
	canEdit: boolean;
	canDelete: boolean;
	isDragging: boolean;
	/** The job's drawer is open (C3 "เลือกอยู่"). */
	selected?: boolean;
	/** Faded by the "เลยกำหนด" tab (B5). */
	dimmed?: boolean;
	/** This job's completion block, when the card shows it (C4). */
	completion?: CompletionDraft | null;
	actions: JobCardActions;
}) {
	const assignee = getAssigneeName(job);
	const hasAssignee = assignee !== '-';
	const { saving, error } = useJobMoveState(job.job_order_id);
	const jobStatus = normalizeStatus(job.job_order_status);
	const canMove = canEdit && ALLOWED_TRANSITIONS[jobStatus].length > 0 && !saving && !completion;
	const due = getDueInfo(job);
	const { title, pills } = getVariantLabel(job);
	const finishHere = actions.onFinishHere;
	const onMove: JobCardActions['onMove'] = (moved, status) => (status === 'completed' && finishHere ? finishHere(moved) : actions.onMove(moved, status));
	const onAction: JobCardActions['onAction'] = (key, acted) => (key === 'finish' && finishHere ? finishHere(acted) : actions.onAction(key, acted));
	const rootRef = useRef<HTMLElement>(null);
	const hadBlock = useRef(false);

	// When the card's completion block closes, focus goes to the card's forward step (or its title once the
	// job is finished) instead of the page. A confirmed block moves the card to another column, where a new
	// card mounts: `cardFocus` carries the hand-off to it.
	useEffect(() => {
		if (completion) {
			hadBlock.current = true;
			return;
		}
		if (hadBlock.current) {
			hadBlock.current = false;
			cardFocus.id = job.job_order_id;
		}
		if (cardFocus.id !== job.job_order_id) return;
		cardFocus.id = null;
		const root = rootRef.current;
		const active = document.activeElement;
		if (!root || (active && active !== document.body && !root.contains(active))) return;
		(root.querySelector<HTMLElement>('.ka-jo-next') ?? root.querySelector<HTMLElement>('.ka-kc__title'))?.focus({ preventScroll: true });
		root.scrollIntoView({ block: 'nearest' });
	}, [completion, job.job_order_id]);

	return (
		<article
			ref={rootRef}
			draggable={canMove}
			onDragStart={(event) => {
				if (!canMove) {
					event.preventDefault();
					return;
				}
				event.dataTransfer.effectAllowed = 'move';
				event.dataTransfer.setData('text/plain', job.job_order_id);
				// The browser takes the drag image after this handler; the placeholder look comes a tick later.
				window.setTimeout(() => actions.onDragStart(job.job_order_id), 0);
			}}
			onDragEnd={actions.onDragEnd}
			onClick={(event) => {
				// Buttons, the menu and the completion block do their own thing; anywhere else on the card opens the job.
				if ((event.target as HTMLElement).closest('button, a, input, label, [role="menu"], [role="dialog"], .ka-jo-done')) return;
				actions.onView(job);
			}}
			className={`ka-kc ka-jo-card ${canMove ? 'ka-kc--grab' : ''} ${isDragging ? 'ka-kc--dragging' : ''}`}
			data-selected={selected || undefined}
			data-dimmed={dimmed || undefined}
			data-failed={error ? true : undefined}
			data-job={job.job_order_id}
			aria-label={`${job.job_order_code} ${job.job_order_name}${due.late ? ' · เลยกำหนด' : ''}`}
			aria-busy={saving || undefined}
		>
			<div className="ka-jo-card__top">
				<span className="ka-jo-card__code numeric">{job.job_order_code}</span>
				<span className="ka-jo-type">{TYPE_LABEL[String(job.job_order_type)] ?? String(job.job_order_type)}</span>
			</div>
			<button type="button" className="ka-kc__title" onClick={() => actions.onView(job)}>
				{title}
				<span className="sr-only"> · ดูรายละเอียด {job.job_order_code}</span>
			</button>
			<div className="ka-jo-card__qty">
				{pills.map((pill) => <span key={pill} className="ka-jo-pill">{pill}</span>)}
				<span className="ka-jo-card__n numeric">{cardQuantity(job)}</span>
			</div>
			{job.custom_request && (
				<span className="ka-jo-card__refs numeric">{[job.custom_request.code, job.custom_request.sale_order_code].filter(Boolean).join(' · ')}</span>
			)}
			<span className="ka-jo-due numeric" data-tone={due.tone}>{due.text}</span>
			<div className="ka-jo-card__foot">
				<span className="ka-jo-card__who">
					<span className="ka-jo-card__av" data-none={hasAssignee ? undefined : true} aria-hidden="true">{hasAssignee ? initial(assignee) : '?'}</span>
					<span>{hasAssignee ? assignee : 'ยังไม่มอบหมาย'}</span>
				</span>
				{/* The step button and the menu wrap to the next line together, never the menu alone. */}
				<span className="ka-jo-card__acts">
					{!completion && <NextStepButton job={job} canEdit={canEdit} onMove={onMove} showError={false} />}
					<RowMenu label={`จัดการ ${job.job_order_code}`} items={jobMenuItems(job, { canAdd, canEdit, canDelete }, onAction, { saving })} triggerClassName="ka-btn ka-btn--ghost ka-btn--icon ka-jo-card__menu" />
				</span>
			</div>
			{error && (
				<div role="alert" className="ka-jo-card__err">
					<span>{error.text}</span>
					<button type="button" className="ka-jo-card__retry" onClick={error.retry}>ลองอีกครั้ง</button>
				</div>
			)}
			{completion && actions.onCompletionChange && actions.onCompletionConfirm && actions.onCompletionCancel && (
				<CompletionBlock draft={completion} onChange={actions.onCompletionChange} onConfirm={actions.onCompletionConfirm} onCancel={actions.onCompletionCancel} compact />
			)}
		</article>
	);
});

export default JobCard;
