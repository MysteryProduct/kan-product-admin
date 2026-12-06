'use client';

import { memo } from 'react';
import RowMenu from '@/components/RowMenu';
import StatusBadge from '@/components/StatusBadge';
import type { JobOrder } from '@/types/job-order';
import { BOARD_COLUMNS, count, getAssigneeName, getDueInfo, getVariantLabel, initial, mapStatusToLabel, normalizeStatus, TYPE_LABEL, type BoardColumn, type StatusTab } from '../board-model';
import { useJobMoveState } from '../move-state';
import { NextStepButton, type JobCardActions } from './job-card';
import { jobMenuItems } from './job-menu';

/** L1: the status groups in board order. "ทั้งหมด" keeps every group, empty ones too; another tab only the groups holding its jobs. */
export const listGroups = (jobs: JobOrder[], statusTab: StatusTab): { column: BoardColumn; jobs: JobOrder[] }[] =>
	BOARD_COLUMNS.map((column) => ({ column, jobs: jobs.filter((job) => normalizeStatus(job.job_order_status) === column.key) })).filter(
		(group) => statusTab === 'all' || group.jobs.length > 0,
	);

/**
 * The text of one list row (L2–L4). `meta` is the line under the name: code, Custom request and sale order, size and
 * colour. `extra` (type, assignee) joins that line where the Medium table hides those two columns (L3). The quantity
 * reads "{n} ชิ้น", with "เสีย {n}" for a finished job's defects (TASK-0378 Q7): below it in the table, after " · " on
 * the phone card, as the board card shows it.
 */
export const listRowText = (job: JobOrder) => {
	const { title, pills } = getVariantLabel(job);
	const assignee = getAssigneeName(job);
	const assigned = assignee !== '-';
	const type = TYPE_LABEL[String(job.job_order_type)] ?? String(job.job_order_type);
	const who = assigned ? assignee : 'ยังไม่มอบหมาย';
	const defect = Number(job.job_order_defect_qty) || 0;
	const finished = normalizeStatus(job.job_order_status) === 'completed';
	return {
		title,
		meta: [job.job_order_code, job.custom_request?.code, job.custom_request?.sale_order_code, ...pills].filter((part): part is string => Boolean(part)),
		extra: [type, who],
		type,
		who,
		assigned,
		qtyMain: `${count(Number(job.job_order_qty) || 0)} ชิ้น`,
		qtySub: finished && defect > 0 ? `เสีย ${count(defect)}` : null,
	};
};

/** A refused move under the row's text, with "ลองอีกครั้ง" (TASK-0378 S2). */
function MoveError({ jobId }: { jobId: string }) {
	const { error } = useJobMoveState(jobId);
	if (!error) return null;
	return (
		<div role="alert" className="ka-jo-card__err ka-jo-lt__err">
			<span>{error.text}</span>
			<button type="button" className="ka-jo-card__retry" onClick={error.retry}>ลองอีกครั้ง</button>
		</div>
	);
}

/** Clicks on the row's buttons, menu or error do their own thing; anywhere else opens the job's drawer. */
const opensJob = (target: EventTarget) => !(target as HTMLElement).closest('button, a, [role="menu"], [role="dialog"], [role="alert"]');

/**
 * One job: name and meta, type, quantity, due label, assignee, status, then the next step and "⋯". The same row at
 * every width, so crossing a breakpoint never remounts it; below 640px CSS lays it out as the `ScrList` vw=375 card.
 */
const ListRow = memo(function ListRow({ job, canAdd, canEdit, canDelete, selected, actions }: {
	job: JobOrder;
	canAdd: boolean;
	canEdit: boolean;
	canDelete: boolean;
	/** The job's drawer is open (L6). */
	selected: boolean;
	actions: JobCardActions;
}) {
	const { saving } = useJobMoveState(job.job_order_id);
	const text = listRowText(job);
	const due = getDueInfo(job);
	const status = normalizeStatus(job.job_order_status);
	const tone = BOARD_COLUMNS.find((column) => column.key === status)?.tone ?? 'neutral';
	return (
		<tr
			role="row"
			className="ka-jo-lt__row"
			data-selected={selected || undefined}
			data-job={job.job_order_id}
			aria-busy={saving || undefined}
			onClick={(event) => opensJob(event.target) && actions.onView(job)}
		>
			<td role="cell" className="ka-jo-lt__job">
				<button type="button" className="ka-jo-lt__title" onClick={() => actions.onView(job)}>
					{text.title}
					<span className="sr-only"> · ดูรายละเอียด {job.job_order_code}</span>
				</button>
				<span className="ka-jo-lt__meta numeric">
					{text.meta.join(' · ')}
					<span className="ka-jo-lt__mx">{text.extra.map((part) => ` · ${part}`).join('')}</span>
				</span>
				{selected && <span className="sr-only">(เปิดอยู่ในแผงรายละเอียด)</span>}
				<MoveError jobId={job.job_order_id} />
			</td>
			<td role="cell" className="ka-jo-lt__wide ka-jo-lt__type"><span className="ka-jo-type">{text.type}</span></td>
			<td role="cell" className="ka-jo-lt__qty numeric">
				{text.qtyMain}
				{text.qtySub && (
					<span className="ka-jo-lt__sub">
						<span className="ka-jo-lt__sep"> · </span>
						{text.qtySub}
					</span>
				)}
			</td>
			<td role="cell" className="ka-jo-lt__due"><span className="ka-jo-due numeric" data-tone={due.tone}>{due.text}</span></td>
			<td role="cell" className="ka-jo-lt__wide ka-jo-lt__who" data-none={text.assigned ? undefined : true}>
				<span className="ka-jo-card__av ka-jo-lt__av" data-none={text.assigned ? undefined : true} aria-hidden="true">{text.assigned ? initial(text.who) : '?'}</span>
				<span>{text.who}</span>
			</td>
			<td role="cell" className="ka-jo-lt__status"><StatusBadge tone={tone}>{mapStatusToLabel(status)}</StatusBadge></td>
			<td role="cell" className="ka-jo-lt__acts">
				<span className="ka-jo-lt__btns">
					<NextStepButton job={job} canEdit={canEdit} onMove={actions.onMove} showError={false} />
					<RowMenu label={`จัดการ ${job.job_order_code}`} items={jobMenuItems(job, { canAdd, canEdit, canDelete }, actions.onAction, { saving })} triggerClassName="ka-btn ka-btn--ghost ka-btn--icon ka-jo-card__menu" />
				</span>
			</td>
		</tr>
	);
});

interface ListViewProps {
	isLoading: boolean;
	/** The jobs left after the filters and the status tab. */
	jobs: JobOrder[];
	statusTab: StatusTab;
	canAdd: boolean;
	canEdit: boolean;
	canDelete: boolean;
	/** The job whose drawer is open. */
	selectedJobId: string | null;
	actions: JobCardActions;
}

/**
 * The list view (TASK-0380): one table grouped by status. The Medium width folds the type and assignee columns into
 * the meta line, and below 640px each row is a card under its group's heading (`ScrList`), both in CSS. Every row has
 * the forward step and the M1 "⋯" menu; nothing scrolls sideways.
 * The explicit table roles keep the rows and cells for screen readers where the phone layout sets `display: block`.
 */
export default function ListView({ isLoading, jobs, statusTab, canAdd, canEdit, canDelete, selectedJobId, actions }: ListViewProps) {
	const groups = listGroups(jobs, statusTab);
	return (
		<section className="ka-card ka-jo-list ka-jo-list--table" aria-label="รายการงานผลิต" aria-busy={isLoading || undefined}>
			<table role="table" className="ka-jo-lt">
				<thead role="rowgroup">
					<tr role="row">
						<th role="columnheader" scope="col">งาน</th>
						<th role="columnheader" scope="col" className="ka-jo-lt__wide">ประเภท</th>
						<th role="columnheader" scope="col" className="ka-jo-lt__qty">จำนวน</th>
						<th role="columnheader" scope="col">วันเป้าหมาย</th>
						<th role="columnheader" scope="col" className="ka-jo-lt__wide">ผู้รับผิดชอบ</th>
						<th role="columnheader" scope="col">สถานะ</th>
						<th role="columnheader" scope="col"><span className="sr-only">คำสั่ง</span></th>
					</tr>
				</thead>
				{groups.map(({ column, jobs: groupJobs }) => (
					<tbody key={column.key} role="rowgroup">
						<tr role="row" className="ka-jo-lt__grouprow">
							<th role="rowheader" scope="rowgroup" colSpan={7} className="ka-jo-lt__group">
								<span className="ka-jo-lg__head">
									<span className="ka-jo-lg__dot" style={{ background: column.color }} aria-hidden="true" />
									{column.label}
									<span className="ka-jo-lg__n numeric">{count(groupJobs.length)} งาน</span>
								</span>
							</th>
						</tr>
						{groupJobs.length === 0 && (
							<tr role="row" className="ka-jo-lt__emptyrow">
								<td role="cell" colSpan={7} className="ka-jo-lt__empty">ไม่มีงานในสถานะนี้</td>
							</tr>
						)}
						{groupJobs.map((job) => (
							<ListRow key={job.job_order_id} job={job} canAdd={canAdd} canEdit={canEdit} canDelete={canDelete} selected={job.job_order_id === selectedJobId} actions={actions} />
						))}
					</tbody>
				))}
			</table>
		</section>
	);
}
