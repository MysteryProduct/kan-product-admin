'use client';

import type { ReactNode } from 'react';
import { JobOrder } from '@/types/job-order';
import { formatThaiDate } from '@/lib/date-format';
import DocumentHistoryPanel from '@/components/document-history/DocumentHistoryPanel';
import Modal from '@/components/Modal';
import StatusBadge from '@/components/StatusBadge';
import Button from '@/components/Button';
import ApprovedDesign from './approved-design';
import { BOARD_COLUMNS, count, getAssigneeName, getDueInfo, getVariantLabel, mapStatusToLabel, normalizeStatus } from '../board-model';

const STEPS = ['รอดำเนินการ', 'กำลังผลิต', 'เสร็จแล้ว'];
const STEP_INDEX = { pending: 0, in_progress: 1, completed: 3, cancelled: -1 } as const;

const typeLabel = (type?: string) => (type === 'website' ? 'ขายบน Website' : type === 'purchase' ? 'ตามคำสั่งซื้อ' : type === 'custom' ? 'สินค้า Custom' : type || '-');

function Fact({ label, children }: { label: string; children: ReactNode }) {
	return (
		<div className="ka-jo-detail__fact">
			<dt>{label}</dt>
			<dd className="numeric">{children}</dd>
		</div>
	);
}

/**
 * One job in full (R2): its status, target-day label and progress (or that it was cancelled), the Custom
 * note, the facts, the approved design of a Custom job, the materials and the history. Each status has
 * one badge tone everywhere (R4): pending warning, in progress info, completed success, cancelled neutral.
 * `alert` sits under the progress (a refused move); `after` follows the history (the completion block).
 */
export function JobDetailContent({ job, alert, after }: { job: JobOrder; alert?: ReactNode; after?: ReactNode }) {
	const status = normalizeStatus(job.job_order_status);
	const tone = BOARD_COLUMNS.find((column) => column.key === status)?.tone ?? 'neutral';
	const step = STEP_INDEX[status];
	// Completed: every step is done and the last one is where the job is.
	const current = status === 'completed' ? STEPS.length - 1 : step;
	const due = getDueInfo(job);
	const { pills } = getVariantLabel(job);
	const assignee = getAssigneeName(job);
	const materials = job.jobOrderMaterials || job.job_order_materials || [];
	const qty = job.job_order_qty ?? 0;
	const defect = job.job_order_defect_qty ?? 0;

	return (
		<>
			<section className="ka-jo-detail__sec ka-jo-detail__status" aria-label="สถานะ">
				<div className="ka-jo-detail__badges">
					<StatusBadge tone={tone}>{mapStatusToLabel(status)}</StatusBadge>
					<span className="ka-jo-due numeric" data-tone={due.tone}>{due.text}</span>
					{pills.length > 0 && <span className="ka-jo-detail__pills">{pills.join(' · ')}</span>}
				</div>
				{step >= 0 ? (
					<ol className="ka-jo-steps" aria-label="ความคืบหน้า">
						{STEPS.map((label, index) => (
							<li key={label} data-state={index < step ? 'done' : index === step ? 'now' : 'todo'} aria-current={index === current ? 'step' : undefined}>
								<i aria-hidden="true" />
								<span>
									{label}
									{index < step && index !== current && <span className="sr-only"> (ผ่านแล้ว)</span>}
								</span>
							</li>
						))}
					</ol>
				) : (
					<p className="ka-jo-detail__cancelled">งานนี้ถูกยกเลิกแล้ว ดูเหตุผลในประวัติด้านล่าง</p>
				)}
				{alert}
			</section>

			{job.custom_request && (
				<div className="ka-jo-detail__sec ka-jo-detail__sec--flush">
					<p role="note" className="ka-banner m-0">
						<span><strong>งานจากคำขอ Custom</strong> แก้จำนวนและวัตถุดิบไม่ได้ ปิดงานด้วยจำนวนเดิมเท่านั้น</span>
					</p>
				</div>
			)}

			<dl className="ka-jo-detail__sec ka-jo-detail__facts">
				<Fact label="ประเภท">{typeLabel(job.job_order_type)}</Fact>
				{status === 'completed' ? (
					<>
						<Fact label="ผลิตได้">{count(qty)} ชิ้น</Fact>
						<Fact label="เสียหาย">{count(defect)} ชิ้น</Fact>
					</>
				) : (
					<Fact label="จำนวน">{count(qty)} ชิ้น</Fact>
				)}
				<Fact label="วันเป้าหมาย">{job.target_date ? formatThaiDate(job.target_date) : 'ไม่ระบุวัน'}</Fact>
				<Fact label="ผู้รับผิดชอบ">{assignee === '-' ? 'ยังไม่มอบหมาย' : assignee}</Fact>
				<Fact label="สร้างเมื่อ">{formatThaiDate(job.create_date)}</Fact>
				{job.custom_request && (
					<>
						<Fact label="คำขอ Custom">{job.custom_request.code}</Fact>
						<Fact label="ใบสั่งขาย">{job.custom_request.sale_order_code}</Fact>
					</>
				)}
				{job.job_order_description && (
					<div className="ka-jo-detail__fact ka-jo-detail__fact--wide">
						<dt>รายละเอียด</dt>
						<dd className="whitespace-pre-wrap">{job.job_order_description}</dd>
					</div>
				)}
			</dl>

			{job.custom_request && (
				<div className="ka-jo-detail__sec">
					<ApprovedDesign job={job} />
				</div>
			)}

			<div className="ka-jo-detail__sec">
				<h3 className="ka-jo-detail__h">วัตถุดิบที่ใช้</h3>
				{materials.length === 0 ? (
					<p className="ka-panel__note m-0">ไม่มีข้อมูลวัตถุดิบ</p>
				) : (
					<table className="ka-jo-detail__mats">
						<thead>
							<tr>
								<th scope="col">วัตถุดิบ</th>
								<th scope="col">ต่อชิ้น</th>
								<th scope="col" className="numeric">รวม × {count(qty)}</th>
							</tr>
						</thead>
						<tbody>
							{materials.map((item, index) => (
								<tr key={item.job_order_material_id || `${item.material_id}-${index}`}>
									<td>{item.material?.material_name || item.material_id || '-'}</td>
									<td className="numeric">{count(item.material_qty)}</td>
									<td className="numeric">{count(item.material_qty * qty)}</td>
								</tr>
							))}
						</tbody>
					</table>
				)}
			</div>

			<div className="ka-jo-detail__sec">
				<DocumentHistoryPanel endpoint={`/job-order/${job.job_order_id}/history`} documentLabel={[job.job_order_code, job.job_order_name].filter(Boolean).join(' · ')} />
			</div>

			{after && <div className="ka-jo-detail__sec">{after}</div>}
		</>
	);
}

interface JobOrderDetailModalProps {
	isOpen: boolean;
	onClose: () => void;
	jobOrder: JobOrder | null;
	/** Read-only; kept so the dashboard's caller compiles unchanged. */
	mode?: 'view';
}

/**
 * The job read-only in a centred dialog, as the dashboard opens it. The job order page shows the same
 * content in its drawer (`detail-drawer.tsx`), with the commands.
 */
export default function JobOrderDetailModal({ isOpen, onClose, jobOrder }: JobOrderDetailModalProps) {
	if (!isOpen || !jobOrder) return null;
	return (
		<Modal
			isOpen={isOpen}
			onClose={onClose}
			title={jobOrder.job_order_name || 'รายละเอียดงานผลิต'}
			eyebrow={<p className="ka-jo-detail__code numeric">{jobOrder.job_order_code}</p>}
			size="wide"
			className="ka-jo-detail"
			footer={<Button variant="action" onClick={onClose}>ปิด</Button>}
		>
			<JobDetailContent job={jobOrder} />
		</Modal>
	);
}
