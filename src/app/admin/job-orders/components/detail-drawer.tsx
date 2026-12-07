'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import Drawer from '@/components/Drawer';
import Button from '@/components/Button';
import RowMenu from '@/components/RowMenu';
import type { JobOrder } from '@/types/job-order';
import { drawerFooterActions, JOB_ACTION_LABEL, type JobActionKey, type JobPermissions } from '../job-helpers';
import { useJobMoveState } from '../move-state';
import type { CompletionDraft } from '../use-status-moves';
import CompletionBlock from './completion-block';
import { JobDetailContent } from './detail';
import { jobMenuItems } from './job-menu';

interface JobDetailDrawerProps {
	job: JobOrder | null;
	onClose: () => void;
	perms: JobPermissions;
	completion: CompletionDraft | null;
	onCompletionChange: (patch: { made?: string; defect?: string }) => void;
	onCompletionConfirm: () => void;
	onCompletionCancel: () => void;
	onAction: (key: JobActionKey, job: JobOrder) => void;
	/** TASK-0381 K3: the calendar's day, shown while no job is open in the drawer. */
	day?: DayPanel | null;
	/** K5: a job opened from the day shows "กลับไปวันที่ {วัน}" in the head. */
	back?: { label: string; onBack: () => void } | null;
}

export interface DayPanel {
	title: string;
	/** "{n} งาน · {pieces} ชิ้น" under the title. */
	summary: string;
	body: ReactNode;
	footer?: ReactNode;
}

/**
 * R1–R3: a job opened from the board, the list, the calendar or a menu, as a 520px drawer on the right
 * (a full-screen sheet below 640px) that is closed until a job is chosen. ×, Esc and the scrim close it
 * and focus returns to what opened it (Modal). The footer holds what the job's status and the user's
 * rights allow; "ผลิตเสร็จ" opens the completion block inside.
 * The calendar's day (TASK-0381) uses the same drawer: both modes render the one `Drawer` element, so moving
 * between the day and one of its jobs keeps the panel open, without a new slide-in or a focus return to the page.
 */
export default function JobDetailDrawer({ job, onClose, perms, completion, onCompletionChange, onCompletionConfirm, onCompletionCancel, onAction, day = null, back = null }: JobDetailDrawerProps) {
	const { saving, error } = useJobMoveState(job?.job_order_id ?? '');
	const block = job && completion && completion.job.job_order_id === job.job_order_id ? completion : null;
	const hadBlock = useRef(false);

	// When the completion block closes, focus goes back to "ผลิตเสร็จ" (or the first footer command once the
	// job is finished) instead of falling to the page.
	useEffect(() => {
		if (hadBlock.current && !block) {
			const target = document.querySelector<HTMLElement>('[data-jo-finish]') ?? document.querySelector<HTMLElement>('.ka-jo-detail--drawer .ka-modal__foot button');
			target?.focus();
		}
		hadBlock.current = Boolean(block);
	}, [block]);

	// K5: a job opened from its day starts at "กลับไปวันที่ …", since the name that opened it is gone with the list.
	// A completion block that took focus for its field keeps it.
	const backRef = useRef<HTMLButtonElement | null>(null);
	const jobId = job?.job_order_id ?? null;
	const hasBack = back !== null;
	useEffect(() => {
		if (!jobId || !hasBack) return;
		const active = document.activeElement;
		if (!active || active === document.body || !active.closest('[role="dialog"]')) backRef.current?.focus();
	}, [jobId, hasBack]);

	if (!job) {
		if (!day) return null;
		return (
			<Drawer
				isOpen
				onClose={onClose}
				title={day.title}
				description={day.summary}
				size="standard"
				className="ka-jo-detail ka-jo-detail--drawer ka-jo-detail--day"
				closeLabel="ปิดรายละเอียด"
				footer={day.footer}
			>
				{day.body}
			</Drawer>
		);
	}
	const footer = drawerFooterActions(job, perms);
	const act = (key: JobActionKey) => () => onAction(key, job);
	const menu = jobMenuItems(job, perms, onAction, { omitView: true, saving });

	return (
		<Drawer
			isOpen
			onClose={() => {
				if (!block?.busy) onClose();
			}}
			title={job.job_order_name}
			eyebrow={
				<>
					{back && (
						<button
							ref={backRef}
							type="button"
							className="ka-jo-detail__back"
							onClick={() => {
								if (!block?.busy) back.onBack();
							}}
						>
							<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M19 12H5m6-6l-6 6 6 6" /></svg>
							{back.label}
						</button>
					)}
					<p className="ka-jo-detail__code numeric">{job.job_order_code}</p>
				</>
			}
			size="standard"
			className="ka-jo-detail ka-jo-detail--drawer"
			closeLabel="ปิดรายละเอียด"
			// An open completion block takes Esc for itself and keeps its values from a stray click on the scrim.
			closeOnEscape={!block}
			closeOnBackdrop={!block}
			headerActions={menu.length > 0 ? <RowMenu label={`จัดการ ${job.job_order_code}`} items={menu} triggerClassName="ka-btn ka-btn--ghost ka-btn--icon shrink-0" /> : undefined}
			footer={
				<>
					{saving && (
						<span className="ka-jo-saving" role="status">
							<span className="ka-jo-spin" aria-hidden="true" />
							กำลังบันทึก…
						</span>
					)}
					{!saving && footer.primary === 'start' && <Button variant="action" onClick={act('start')}>{JOB_ACTION_LABEL.start}</Button>}
					{!saving && footer.primary === 'finish' && !block && <Button variant="action" data-jo-finish onClick={act('finish')}>{JOB_ACTION_LABEL.finish}</Button>}
					{!saving && footer.secondary.includes('edit') && <Button onClick={act('edit')}>แก้ไขงาน</Button>}
					{footer.secondary.includes('copy') && <Button variant="ghost" onClick={act('copy')}>ทำสำเนา</Button>}
					<span className="ka-jo-detail__spacer" />
					{!saving && footer.danger.map((key) => (
						<Button key={key} variant="danger" onClick={act(key)}>{JOB_ACTION_LABEL[key]}</Button>
					))}
					{!saving && footer.more.length > 0 && (
						<RowMenu
							label={`คำสั่งอื่นของ ${job.job_order_code}`}
							items={jobMenuItems(job, perms, onAction).filter((item) => footer.more.some((key) => JOB_ACTION_LABEL[key] === item.label))}
							triggerClassName="ka-btn ka-btn--ghost ka-btn--icon"
						/>
					)}
				</>
			}
		>
			<div aria-busy={saving || undefined}>
				<JobDetailContent
					job={job}
					alert={error && (
						<div role="alert" className="ka-banner ka-banner--danger ka-jo-move-err">
							<span>{error.text}</span>
							<button type="button" className="ka-btn ka-btn--sm" onClick={error.retry}>ลองอีกครั้ง</button>
						</div>
					)}
					after={block && <CompletionBlock draft={block} onChange={onCompletionChange} onConfirm={onCompletionConfirm} onCancel={onCompletionCancel} />}
				/>
			</div>
		</Drawer>
	);
}
