'use client';

import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import Button from '@/components/Button';
import { checkCompletion } from '../job-helpers';
import type { CompletionDraft } from '../use-status-moves';

const ERROR_ICON = 'M12 8v5m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z';

/**
 * "ยืนยันปิดงานผลิต" (S3, S4): the produced and damaged quantities, checked at the fields instead of in
 * dialogs. Enter confirms, Esc closes the block only. A refused save keeps what was entered and says why.
 * The drawer shows it; the board card (TASK-0379) shows the same block with `compact`.
 */
export default function CompletionBlock({ draft, onChange, onConfirm, onCancel, compact = false }: {
	draft: CompletionDraft;
	onChange: (patch: { made?: string; defect?: string }) => void;
	onConfirm: () => void;
	onCancel: () => void;
	/** 32px buttons, for a card on desktop. */
	compact?: boolean;
}) {
	const id = useId();
	const madeRef = useRef<HTMLInputElement>(null);
	const defectRef = useRef<HTMLInputElement>(null);
	const made = draft.locked ? String(draft.job.job_order_qty ?? '') : draft.made;
	const check = checkCompletion(made, draft.defect);
	const showErrors = draft.tried && check.messages.length > 0;
	const errorId = `${id}-errors`;
	const noteId = `${id}-note`;
	const note = draft.locked
		? 'งานจากคำขอ Custom ปิดด้วยจำนวนเดิมเท่านั้น'
		: showErrors || draft.serverError
			? 'ค่าที่กรอกยังอยู่ แก้แล้วกดยืนยันได้เลย'
			: 'หลังยืนยัน งานจะเป็น “ผลิตเสร็จแล้ว” และย้ายไปสถานะอื่นไม่ได้';
	const describedBy = [showErrors || draft.serverError ? errorId : '', noteId].filter(Boolean).join(' ');

	const rootRef = useRef<HTMLDivElement>(null);
	const focusField = () => (draft.locked ? defectRef.current : madeRef.current)?.focus({ preventScroll: true });

	// The first field that can be typed in takes focus as the block opens, and the whole block, buttons
	// included, scrolls into view. It waits a tick: when the block opens with the drawer, the drawer's own
	// open focus runs after this effect.
	useEffect(() => {
		const timer = window.setTimeout(() => {
			(draft.locked ? defectRef.current : madeRef.current)?.focus({ preventScroll: true });
			rootRef.current?.scrollIntoView({ block: 'nearest' });
		}, 0);
		return () => window.clearTimeout(timer);
	}, [draft.job.job_order_id, draft.locked]);

	const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
		if (event.key === 'Escape') {
			// The block closes; the drawer around it stays.
			event.preventDefault();
			event.stopPropagation();
			onCancel();
		} else if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') {
			event.preventDefault();
			onConfirm();
		}
	};

	return (
		<div
			ref={rootRef}
			role="group"
			aria-label={`ปิดงาน ${draft.job.job_order_code}`}
			className="ka-jo-done"
			data-compact={compact || undefined}
			onKeyDown={onKeyDown}
			onBlur={(event) => {
				// A click on the scrim keeps the drawer open while the block is, but moves focus to the page;
				// focus comes back to the block's field instead.
				if (event.relatedTarget) return;
				window.setTimeout(() => {
					if (document.activeElement === document.body && rootRef.current?.isConnected) focusField();
				}, 0);
			}}
		>
			<span className="ka-jo-done__title">ยืนยันปิดงานผลิต</span>
			<div className="ka-jo-done__fields">
				<label className="ka-jo-done__field">
					{draft.locked ? 'ผลิตได้จริง · ล็อก' : 'ผลิตได้จริง'}
					<input
						ref={madeRef}
						type="number"
						inputMode="numeric"
						min={1}
						step={1}
						className="ka-input numeric"
						value={made}
						disabled={draft.locked || draft.busy}
						aria-invalid={draft.tried && check.madeInvalid ? true : undefined}
						aria-describedby={describedBy}
						onChange={(event) => onChange({ made: event.target.value })}
					/>
				</label>
				<label className="ka-jo-done__field">
					เสียหาย
					<input
						ref={defectRef}
						type="number"
						inputMode="numeric"
						min={0}
						step={1}
						className="ka-input numeric"
						value={draft.defect}
						disabled={draft.busy}
						aria-invalid={draft.tried && check.defectInvalid ? true : undefined}
						aria-describedby={describedBy}
						onChange={(event) => onChange({ defect: event.target.value })}
					/>
				</label>
			</div>
			{(showErrors || draft.serverError) && (
				<div id={errorId} role="alert" className="ka-jo-done__errors">
					{(showErrors ? check.messages : [draft.serverError as string]).map((message) => (
						<span key={message}>
							<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" d={ERROR_ICON} /></svg>
							{message}
						</span>
					))}
				</div>
			)}
			<span id={noteId} className="ka-jo-done__note">{note}</span>
			<div className="ka-jo-done__acts">
				<Button variant="ghost" size={compact ? 'sm' : 'md'} disabled={draft.busy} onClick={onCancel}>ยกเลิก</Button>
				<Button variant="action" size={compact ? 'sm' : 'md'} loading={draft.busy} onClick={onConfirm}>ยืนยันปิดงาน</Button>
			</div>
		</div>
	);
}
