import { createContext, useContext } from 'react';

export interface MoveError {
	/** "เริ่มผลิตไม่สำเร็จ {เหตุ} การ์ดกลับมาที่ “รอดำเนินการ” แล้ว" */
	text: string;
	retry: () => void;
}

export interface MoveState {
	/** Jobs whose status change is waiting for the server. */
	saving: ReadonlyMap<string, true>;
	/** Jobs whose last status change the server refused, with a way to try again. */
	errors: ReadonlyMap<string, MoveError>;
}

export const MoveStateContext = createContext<MoveState>({ saving: new Map(), errors: new Map() });

/**
 * The job whose board-card completion block just closed (C4). Confirming moves the card to another
 * column, which mounts a new card, so the card that renders next for this job takes focus from here.
 */
export const cardFocus: { id: string | null } = { id: null };

/** The save state of one job, read by its card, row and the drawer without passing it through every view. */
export function useJobMoveState(jobId: string) {
	const state = useContext(MoveStateContext);
	return { saving: state.saving.has(jobId), error: state.errors.get(jobId) ?? null };
}
