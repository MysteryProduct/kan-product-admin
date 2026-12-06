import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import JobOrderModel from '@/models/job-order';
import type { JobOrder } from '@/types/job-order';
import { ALLOWED_TRANSITIONS, normalizeStatus, type BoardStatus } from './board-model';
import { checkCompletion, completionStart, moveFailedText } from './job-helpers';
import type { MoveError, MoveState } from './move-state';

interface StatusMoveDeps {
	jobOrderModel: JobOrderModel;
	jobOrders: JobOrder[];
	setJobOrders: Dispatch<SetStateAction<JobOrder[]>>;
	employeeId?: string;
	/** Opens the job's drawer, which shows the completion block unless the board card holds it (TASK-0379 C4). */
	openDetail: (job: JobOrder) => void;
	/** After the server accepted a move: say so and bring the job up to date (P5). */
	onSaved: (job: JobOrder, status: BoardStatus, result: unknown, quantities?: { qty: number; defectQty: number }) => void;
}

/** Where "ผลิตเสร็จ" opens the completion block: the job's drawer, or its board card (TASK-0379 C4). */
export type CompletionPlace = 'drawer' | 'card';

export interface CompletionDraft {
	job: JobOrder;
	made: string;
	defect: string;
	/** A job from a Custom request closes with its own quantity only (S4). */
	locked: boolean;
	/** "ยืนยันปิดงาน" was pressed once, so the field messages show. */
	tried: boolean;
	busy: boolean;
	/** Why the server refused, shown in the block with the entered values kept. */
	serverError: string | null;
}

const reasonOf = (error: unknown) => (error instanceof Error && error.message ? error.message : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');

/**
 * Status changes of the job order page without dialogs (D2, D4): starting moves the job at once and
 * rolls it back with a message at the job when the server refuses (S1, S2); finishing opens the
 * completion block in the drawer (S3, S4); cancelling opens the reason dialog (S5). A drop on a
 * column takes the same paths (S8).
 */
export function useStatusMoves({ jobOrderModel, jobOrders, setJobOrders, employeeId, openDetail, onSaved }: StatusMoveDeps) {
	const [draggingJobId, setDraggingJobId] = useState<string | null>(null);
	const [dragOverColumn, setDragOverColumn] = useState<BoardStatus | null>(null);
	const [saving, setSaving] = useState<ReadonlyMap<string, true>>(new Map());
	const [errors, setErrors] = useState<ReadonlyMap<string, MoveError>>(new Map());
	const [completion, setCompletion] = useState<CompletionDraft | null>(null);
	const [pendingCancelJob, setPendingCancelJob] = useState<JobOrder | null>(null);
	// Read synchronously, so a second click in the same frame cannot send the move twice.
	const savingIds = useRef(new Set<string>());
	const latest = useRef({ jobOrders, onSaved, openDetail });

	useEffect(() => {
		latest.current = { jobOrders, onSaved, openDetail };
	});

	const withKey = <T,>(map: ReadonlyMap<string, T>, key: string, value: T | null) => {
		const next = new Map(map);
		if (value === null) next.delete(key);
		else next.set(key, value);
		return next;
	};

	/** Moves the job on screen, sends the change and puts the job back if the server refuses; resolves to the reason or null. */
	const save = async (job: JobOrder, target: BoardStatus, quantities?: { qty: number; defectQty: number }): Promise<string | null> => {
		const id = job.job_order_id;
		if (savingIds.current.has(id)) return null;
		savingIds.current.add(id);
		const original = latest.current.jobOrders.find((item) => item.job_order_id === id) ?? job;
		setSaving((map) => withKey(map, id, true));
		setErrors((map) => withKey(map, id, null));
		setJobOrders((prev) =>
			prev.map((item) =>
				item.job_order_id === id
					? {
							...item,
							job_order_status: target,
							...(quantities ? { job_order_qty: quantities.qty, job_order_defect_qty: quantities.defectQty } : {}),
							...(target === 'completed' ? { finish_date: new Date().toISOString() } : {}),
						}
					: item,
			),
		);
		try {
			const result = await jobOrderModel.updateJobOrderStatus(id, target, employeeId, quantities?.qty, quantities?.defectQty);
			latest.current.onSaved(original, target, result, quantities);
			return null;
		} catch (error) {
			setJobOrders((prev) => prev.map((item) => (item.job_order_id === id ? original : item)));
			return reasonOf(error);
		} finally {
			savingIds.current.delete(id);
			setSaving((map) => withKey(map, id, null));
		}
	};

	const start = async (job: JobOrder) => {
		const from = normalizeStatus(job.job_order_status);
		const reason = await save(job, 'in_progress');
		if (reason) {
			setErrors((map) => withKey(map, job.job_order_id, {
				text: moveFailedText('in_progress', from, reason),
				retry: () => {
					const current = latest.current.jobOrders.find((item) => item.job_order_id === job.job_order_id) ?? job;
					void start(current);
				},
			}));
		}
	};

	/** The completion block opens in the drawer, or in the board card that asked for it (C4). */
	const openCompletion = (job: JobOrder, place: CompletionPlace) => {
		if (savingIds.current.has(job.job_order_id)) return;
		const begin = completionStart(job);
		setCompletion({ job, made: begin.made, defect: begin.defect, locked: begin.locked, tried: false, busy: false, serverError: null });
		if (place === 'drawer') latest.current.openDetail(job);
	};

	const updateCompletion = (patch: Partial<Pick<CompletionDraft, 'made' | 'defect'>>) => {
		setCompletion((draft) => (draft && !draft.busy ? { ...draft, ...patch, serverError: null } : draft));
	};

	const cancelCompletion = () => setCompletion((draft) => (draft?.busy ? draft : null));

	const confirmCompletion = async () => {
		const draft = completion;
		if (!draft || draft.busy) return;
		const made = draft.locked ? String(draft.job.job_order_qty ?? '') : draft.made;
		const { values } = checkCompletion(made, draft.defect);
		if (!values) {
			setCompletion({ ...draft, tried: true });
			return;
		}
		setCompletion({ ...draft, tried: true, busy: true, serverError: null });
		const job = latest.current.jobOrders.find((item) => item.job_order_id === draft.job.job_order_id) ?? draft.job;
		const reason = await save(job, 'completed', values);
		// Refused: the block stays with what was entered, and says why.
		setCompletion((current) => (current && current.job.job_order_id === draft.job.job_order_id ? (reason ? { ...current, busy: false, serverError: reason } : null) : current));
	};

	/** The reason dialog's confirm; it throws so the dialog keeps the reason and shows the error. */
	const cancelJob = async (job: JobOrder, reason: string) => {
		const result = await jobOrderModel.updateJobOrderStatus(job.job_order_id, 'cancelled', employeeId, undefined, undefined, reason);
		setErrors((map) => withKey(map, job.job_order_id, null));
		// A cancelled job cannot be finished: its completion block goes with it.
		setCompletion((draft) => (draft && draft.job.job_order_id === job.job_order_id ? null : draft));
		latest.current.onSaved(job, 'cancelled', result);
	};

	/**
	 * The card button, the menus, the drawer and a drop all move a job through here. A finish from the
	 * board card or a drop on the board opens the block in that card; from anywhere else in the drawer.
	 */
	const moveJob = (job: JobOrder, status: BoardStatus, place: CompletionPlace = 'drawer') => {
		// A job waits for its pending save before anything else moves it.
		if (savingIds.current.has(job.job_order_id)) return;
		if (status === 'completed') openCompletion(job, place);
		else if (status === 'cancelled') setPendingCancelJob(job);
		else if (status === 'in_progress') void start(job);
	};

	const handleDrop = (column: BoardStatus) => {
		if (!draggingJobId) return;
		const current = jobOrders.find((item) => item.job_order_id === draggingJobId);
		setDraggingJobId(null);
		setDragOverColumn(null);
		if (!current) return;
		const currentStatus = normalizeStatus(current.job_order_status);
		if (currentStatus === column || !ALLOWED_TRANSITIONS[currentStatus].includes(column)) return;
		moveJob(current, column, 'card');
	};

	const moveState = useMemo<MoveState>(() => ({ saving, errors }), [saving, errors]);

	return {
		draggingJobId,
		setDraggingJobId,
		dragOverColumn,
		setDragOverColumn,
		moveState,
		isSaving: saving.size > 0,
		completion,
		updateCompletion,
		cancelCompletion,
		confirmCompletion,
		pendingCancelJob,
		setPendingCancelJob,
		cancelJob,
		moveJob,
		handleDrop,
		/** The job's move is waiting for the server. */
		isJobSaving: (jobId: string) => savingIds.current.has(jobId),
	};
}
