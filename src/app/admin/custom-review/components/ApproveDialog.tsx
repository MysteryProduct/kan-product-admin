'use client';

import { useState } from 'react';
import Modal from '@/components/Modal';
import Button from '@/components/Button';
import type { ReviewDetail } from '@/types/custom-review';
import { FIRST_DATE_HELP, FinishDateField, fieldHasOwnError } from './FinishDate';

/**
 * The page's one dialog (v2 brief): approval cannot be undone (Q5). A 409 keeps
 * the dialog open with the conflict and offers to load the latest record. Below
 * 640px the shared Modal rises from the bottom as a sheet.
 */
export default function ApproveDialog({
  detail,
  originals,
  open,
  pending,
  conflict,
  onClose,
  onApprove,
  onReload,
}: {
  detail: ReviewDetail;
  originals: number;
  open: boolean;
  pending: boolean;
  conflict: string | null;
  onClose: () => void;
  /** With the finish date told to the customer (YYYY-MM-DD, TASK-0459). */
  onApprove: (finishDate: string) => void;
  onReload: () => void;
}) {
  const [date, setDate] = useState('');
  const [error, setError] = useState('');
  const dateId = 'ka-cr-approve-date';
  const approve = () => {
    if (date) {
      onApprove(date);
      return;
    }
    if (!fieldHasOwnError(dateId)) setError('เลือกกำหนดผลิตเสร็จ');
    document.getElementById(dateId)?.focus();
  };
  const units = new Set(detail.items.map((i) => i.saleUnit));
  const quantity = detail.items.reduce((sum, i) => sum + i.quantity, 0);
  const itemsText =
    units.size === 1 ? `${detail.items.length} รายการ · ${quantity} ${[...units][0]}` : `${detail.items.length} รายการ`;

  return (
    <Modal
      isOpen={open}
      onClose={() => {
        if (!pending) onClose();
      }}
      title={`อนุมัติแบบฉบับ ${detail.revision} ให้ผลิต?`}
      size="standard"
      closeOnBackdrop={!pending}
      closeOnEscape={!pending}
      className="ka-cr-dlg"
      footer={
        conflict ? (
          <>
            <Button variant="ghost" onClick={onClose}>ปิด</Button>
            <Button variant="action" onClick={onReload}>โหลดข้อมูลล่าสุด</Button>
          </>
        ) : (
          <>
            <Button onClick={onClose} disabled={pending}>กลับไปตรวจ</Button>
            <Button variant="action" loading={pending} onClick={approve}>อนุมัติให้ผลิต</Button>
          </>
        )
      }
    >
      {conflict && (
        <div className="ka-cr-ban" role="alert">
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9l-6 6M9 9l6 6" /></svg>
          <span>
            <b>อนุมัติไม่สำเร็จ</b> {conflict} โหลดข้อมูลล่าสุดแล้วตรวจอีกครั้ง
          </span>
        </div>
      )}
      <dl className="ka-cr-sum">
        <div><dt>คำขอ</dt><dd className="ka-cr-code">{detail.code}</dd></div>
        <div><dt>ผู้สั่งซื้อ</dt><dd>{detail.buyer.name}</dd></div>
        <div><dt>ใบสั่งขาย</dt><dd className="ka-cr-code">{detail.saleOrderCode}</dd></div>
        <div><dt>รายการ</dt><dd>{itemsText}</dd></div>
        <div><dt>ภาพต้นฉบับ</dt><dd>{originals ? `${originals} ไฟล์` : 'ไม่มี (ข้อความล้วน)'}</dd></div>
      </dl>
      <FinishDateField
        id={dateId}
        label="กำหนดผลิตเสร็จที่แจ้งลูกค้า"
        value={date}
        error={error}
        help={FIRST_DATE_HELP}
        disabled={pending || !!conflict}
        onChange={(value) => {
          setDate(value);
          setError('');
        }}
      />
      <p className="ka-cr-dlg__d">
        อนุมัติแล้ว<b>ย้อนกลับไม่ได้</b>
      </p>
    </Modal>
  );
}
