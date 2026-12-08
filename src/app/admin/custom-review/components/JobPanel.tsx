'use client';

import Link from 'next/link';
import { useState } from 'react';
import Modal from '@/components/Modal';
import Button from '@/components/Button';
import DateField from '@/components/DateField';
import { todayLocalIso } from '@/lib/date-format';
import type { ReviewDetail } from '@/types/custom-review';
import RecipeRefreshDialog from './RecipeRefreshDialog';

const JOB_LABEL: Record<string, string> = {
  pending: 'รอเริ่มผลิต',
  in_progress: 'กำลังผลิต',
  completed: 'ผลิตเสร็จแล้ว',
  cancelled: 'ยกเลิกแล้ว',
};

export type JobAct = 'create' | 'cancel';

/**
 * TASK-0211: what comes after approval. A request with the deposit paid gets
 * its Job Order here (made by the signed-in employee); the job can be given up
 * from here only before it starts. Once started it is followed on the job page.
 */
export default function JobPanel({
  detail,
  canCreate,
  canCancel,
  busy,
  onJob,
  onRecipeRefreshed,
}: {
  detail: ReviewDetail;
  canCreate: boolean;
  canCancel: boolean;
  busy: JobAct | null;
  /** `text` is the target date (YYYY-MM-DD) for create and the reason for cancel. */
  onJob: (act: JobAct, text?: string) => Promise<boolean>;
  /** TASK-0390: the request after its materials were read again from the recipe. */
  onRecipeRefreshed: (next: ReviewDetail) => void;
}) {
  const [dialog, setDialog] = useState<JobAct | 'recipe' | null>(null);
  const [reason, setReason] = useState('');
  const [reasonErr, setReasonErr] = useState(false);
  const [targetDate, setTargetDate] = useState('');
  const [dateErr, setDateErr] = useState(false);
  const job = detail.jobOrder;
  const approvedHere = detail.status === 'approved_for_production';

  const close = () => {
    setDialog(null);
    setReason('');
    setReasonErr(false);
    setDateErr(false);
  };
  const confirmCreate = async () => {
    if (!targetDate) {
      setDateErr(true);
      return;
    }
    if (await onJob('create', targetDate)) close();
  };
  const confirmCancel = async () => {
    if (!reason.trim()) {
      setReasonErr(true);
      return;
    }
    if (await onJob('cancel', reason.trim())) close();
  };

  return (
    <div className="ka-cr-job" aria-label="งานผลิต">
      {job ? (
        <>
          {/* TASK-0395: a one-line title over a one-line detail; the "·" between items is drawn by .ka-cr-dots. */}
          <div className="ka-cr-bar__p">
            <b>
              งานผลิต <span className="ka-cr-u">{job.code ?? ''}</span>
            </b>
            <span className="ka-cr-cap ka-cr-dots">
              <span>
                <span className="ka-cr-u">{JOB_LABEL[job.status ?? ''] ?? job.status}</span>
                <span className="ka-cr-u">
                  {/* Opens this job itself: the job page lists by target date, which may be outside the month it shows. */}
                  <Link href={`/admin/job-orders?jobId=${encodeURIComponent(job.id)}`}>เปิดหน้าใบผลิต</Link>
                </span>
              </span>
            </span>
          </div>
          {job.status === 'pending' && approvedHere && canCancel && (
            <Button variant="ghost" onClick={() => setDialog('cancel')}>ยกเลิกงานผลิต</Button>
          )}
        </>
      ) : approvedHere ? (
        <>
          <div className="ka-cr-bar__p">
            <b>ขั้นต่อไป: สร้างงานผลิต</b>
            <span className="ka-cr-cap">
              {detail.depositCovered
                ? 'รับมัดจำครบแล้ว ระบบจะจองวัตถุดิบตามแบบที่อนุมัติ'
                : 'ยังรับมัดจำไม่ครบ สร้างงานผลิตไม่ได้'}
            </span>
          </div>
          {canCreate ? (
            <span className="ka-cr-job__acts">
              {/* TASK-0390: the way out when the job is refused for its recipe. */}
              <Button variant="ghost" disabled={busy !== null} onClick={() => setDialog('recipe')}>
                ดึงสูตรล่าสุด
              </Button>
              <Button
                variant="action"
                disabled={!detail.depositCovered}
                onClick={() => {
                  // Like the ordinary job form: today, for staff to move.
                  setTargetDate(todayLocalIso());
                  setDialog('create');
                }}
              >
                สร้างงานผลิต
              </Button>
            </span>
          ) : (
            <span className="ka-cr-cap">ไม่มีสิทธิ์สร้างงานผลิต</span>
          )}
        </>
      ) : null}

      <Modal
        isOpen={dialog === 'create'}
        onClose={() => {
          if (busy === null) close();
        }}
        title={`สร้างงานผลิตของ ${detail.code}?`}
        size="standard"
        closeOnBackdrop={busy === null}
        closeOnEscape={busy === null}
        className="ka-cr-dlg"
        footer={
          <>
            <Button onClick={close} disabled={busy !== null}>กลับ</Button>
            <Button variant="action" loading={busy === 'create'} onClick={confirmCreate}>
              สร้างงานผลิต
            </Button>
          </>
        }
      >
        <p className="ka-cr-dlg__d">
          ระบบจะสร้างใบผลิตชนิด Custom จากแบบฉบับ {detail.approvedRevision ?? detail.revision} และ<b>จองวัตถุดิบทันที</b>{' '}
          ถ้าวัตถุดิบไม่พอจะไม่สร้างงานและไม่จองอะไร · ผู้รับงานคือคุณ
        </p>
        <label htmlFor="ka-cr-job-date">
          วันเป้าหมาย <span className="ka-cr-req" aria-hidden="true">*</span>
        </label>
        <DateField
          id="ka-cr-job-date"
          label="วันเป้าหมาย"
          required
          disabled={busy !== null}
          aria-invalid={dateErr || undefined}
          aria-describedby={dateErr ? 'ka-cr-job-date-err' : undefined}
          value={targetDate}
          onChange={(value) => {
            setTargetDate(value);
            if (dateErr) setDateErr(false);
          }}
        />
        {dateErr && (
          <span id="ka-cr-job-date-err" className="ka-cr-ferr">
            เลือกวันเป้าหมายก่อนสร้างงานผลิต งานจะแสดงในหน้าใบผลิตตามวันนี้
          </span>
        )}
      </Modal>

      {canCreate && approvedHere && !job && (
        <RecipeRefreshDialog
          detail={detail}
          isOpen={dialog === 'recipe'}
          onClose={() => setDialog(null)}
          onRefreshed={onRecipeRefreshed}
        />
      )}

      <Modal
        isOpen={dialog === 'cancel'}
        onClose={() => {
          if (busy === null) close();
        }}
        title={`ยกเลิกงานผลิต ${job?.code ?? ''}?`}
        size="standard"
        closeOnBackdrop={busy === null}
        closeOnEscape={busy === null}
        className="ka-cr-dlg"
        footer={
          <>
            <Button onClick={close} disabled={busy !== null}>กลับ</Button>
            <Button variant="action" loading={busy === 'cancel'} onClick={confirmCancel}>ยกเลิกงานผลิต</Button>
          </>
        }
      >
        <p className="ka-cr-dlg__d">
          คืนวัตถุดิบที่จองไว้ และคำขอกลับไปรอสร้างงานผลิตใหม่ได้ · ยกเลิกได้เฉพาะงานที่ยังไม่เริ่มผลิต
        </p>
        <label htmlFor="ka-cr-job-reason">
          เหตุผล <span className="ka-cr-req" aria-hidden="true">*</span>
        </label>
        <textarea
          id="ka-cr-job-reason"
          className="ka-cr-in"
          maxLength={500}
          required
          aria-invalid={reasonErr || undefined}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            if (reasonErr) setReasonErr(false);
          }}
        />
        {reasonErr && <span className="ka-cr-ferr">กรอกเหตุผลก่อนยกเลิก</span>}
      </Modal>
    </div>
  );
}
