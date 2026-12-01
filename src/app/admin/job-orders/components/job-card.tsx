'use client';

import { memo } from 'react';
import RowMenu from '@/components/RowMenu';
import type { JobOrder } from '@/types/job-order';
import { ALLOWED_TRANSITIONS, count, getAssigneeName, getDueInfo, getVariantLabel, initial, normalizeStatus, TYPE_LABEL, type BoardStatus } from '../board-model';
import type { JobActionKey } from '../job-helpers';
import { useJobMoveState } from '../move-state';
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
export function NextStepButton({ job, canEdit, onMove }: { job: JobOrder; canEdit: boolean; onMove: JobCardActions['onMove'] }) {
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
			{error && (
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

// Memoised so a keystroke in the search box, or a drag entering a column, does not rebuild every card.
// The title opens the job (a click elsewhere on the card does too); the row menu holds the commands,
// including "เปลี่ยนสถานะ" for keyboards and touch screens.
const JobCard = memo(function JobCard({
	job,
	canAdd,
	canEdit,
	canDelete,
	isDragging,
	actions,
}: {
	job: JobOrder;
	/** A copy is a new job, so it needs the add permission, not edit. */
	canAdd: boolean;
	canEdit: boolean;
	canDelete: boolean;
	isDragging: boolean;
	actions: JobCardActions;
}) {
	const assignee = getAssigneeName(job);
	const hasAssignee = assignee !== '-';
	const { saving } = useJobMoveState(job.job_order_id);
	const jobStatus = normalizeStatus(job.job_order_status);
	const canMove = canEdit && ALLOWED_TRANSITIONS[jobStatus].length > 0 && !saving;
	const due = getDueInfo(job);
	const { title, pills } = getVariantLabel(job);

	return (
		<article
			draggable={canMove}
			onDragStart={(event) => {
				if (!canMove) {
					event.preventDefault();
					return;
				}
				event.dataTransfer.effectAllowed = 'move';
				event.dataTransfer.setData('text/plain', job.job_order_id);
				actions.onDragStart(job.job_order_id);
			}}
			onDragEnd={actions.onDragEnd}
			onClick={(event) => {
				// Buttons and the menu do their own thing; anywhere else on the card opens the job.
				if ((event.target as HTMLElement).closest('button, a, [role="menu"], [role="dialog"]')) return;
				actions.onView(job);
			}}
			className={`ka-kc ka-jo-card ${canMove ? 'ka-kc--grab' : ''} ${isDragging ? 'ka-kc--dragging' : ''} ${due.late ? 'ka-jo-card--late' : ''}`}
			aria-label={`${job.job_order_code} ${job.job_order_name}`}
			aria-busy={saving || undefined}
		>
			<div className="ka-jo-card__top">
				<button type="button" className="ka-kc__title" onClick={() => actions.onView(job)}>
					{title}
				</button>
				<span className="ka-jo-type">{TYPE_LABEL[String(job.job_order_type)] ?? String(job.job_order_type)}</span>
			</div>
			{pills.length > 0 && (
				<div className="ka-jo-pills">
					{pills.map((pill) => <span key={pill} className="ka-jo-pill">{pill}</span>)}
				</div>
			)}
			<div className="ka-kc__meta">
				<span className="numeric">{job.job_order_code}</span>
				{job.custom_request && (
					<>
						<span className="numeric">{job.custom_request.code}</span>
						<span className="numeric">{job.custom_request.sale_order_code}</span>
					</>
				)}
				<span>
					<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 3l8 4.5v9L12 21l-8-4.5v-9z" /></svg>
					<span className="numeric">{count(job.job_order_qty ?? 0)} ชิ้น</span>
				</span>
			</div>
			<span className="ka-jo-due" data-tone={due.tone}>{due.text}</span>
			<div className="ka-jo-card__foot">
				<span className="ka-kc__av" aria-hidden="true">{hasAssignee ? initial(assignee) : '?'}</span>
				<span className="ka-jo-card__who">{hasAssignee ? assignee : 'ยังไม่มอบหมาย'}</span>
				{/* The step button and the menu wrap to the next line together, never the menu alone. */}
				<span className="ka-jo-card__acts">
					<NextStepButton job={job} canEdit={canEdit} onMove={actions.onMove} />
					<RowMenu label={`จัดการ ${job.job_order_code}`} items={jobMenuItems(job, { canAdd, canEdit, canDelete }, actions.onAction, { saving })} />
				</span>
			</div>
		</article>
	);
});

export default JobCard;
