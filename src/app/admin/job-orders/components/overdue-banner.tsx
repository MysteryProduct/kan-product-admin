'use client';

import { count } from '../board-model';

/** Shown while jobs are past their target day; its button switches the "เลยกำหนด" tab on and off (TASK-0379 B5). */
export default function OverdueBanner({ overdue, pressed, onShow }: { overdue: number; pressed: boolean; onShow: () => void }) {
	if (overdue <= 0) return null;
	return (
		<div className="ka-banner ka-banner--warning ka-jo-alert" role="status">
			<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4l9 16H3zM12 10v4M12 17h.01" /></svg>
			<span className="ka-jo-alert__text"><b>เลยกำหนด {count(overdue)} งาน</b> · ควรอัปเดตสถานะหรือเลื่อนวันเป้าหมาย</span>
			<button type="button" className="ka-btn ka-btn--sm" aria-pressed={pressed} onClick={onShow}>ดูงานที่เลยกำหนด</button>
		</div>
	);
}
