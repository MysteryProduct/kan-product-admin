import type { RowMenuItem } from '@/components/RowMenu';
import type { JobOrder } from '@/types/job-order';
import { JOB_ACTION_LABEL, jobMenuActions, type JobActionKey, type JobPermissions } from '../job-helpers';

const ICON: Record<JobActionKey, NonNullable<RowMenuItem['icon']>> = {
	view: 'view',
	start: 'status',
	finish: 'status',
	copy: 'copy',
	edit: 'edit',
	cancel: 'cancel',
	delete: 'delete',
};

/**
 * M1 as `RowMenu` items: one list for the card, the list row, the calendar's day panel and the drawer.
 * The drawer leaves out "ดูรายละเอียด", which is what it already shows. While the job's move is saving only
 * "ดูรายละเอียด" and "ทำสำเนา" remain, so a cancel or delete cannot race the pending save.
 */
export function jobMenuItems(job: JobOrder, perms: JobPermissions, onAction: (key: JobActionKey, job: JobOrder) => void, options: { omitView?: boolean; saving?: boolean } = {}): RowMenuItem[] {
	return jobMenuActions(job, perms)
		.filter((key) => !(options.omitView && key === 'view'))
		.filter((key) => !options.saving || key === 'view' || key === 'copy')
		.map((key) => ({
			label: JOB_ACTION_LABEL[key],
			icon: ICON[key],
			...(key === 'cancel' || key === 'delete' ? { tone: 'danger' as const } : {}),
			onSelect: () => onAction(key, job),
		}));
}
