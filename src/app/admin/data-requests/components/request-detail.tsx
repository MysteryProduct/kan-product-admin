'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import ConfirmDialog from '@/components/ConfirmDialog';
import LoadErrorBanner from '@/components/LoadErrorBanner';
import StatusBadge from '@/components/StatusBadge';
import { useNow } from '@/hooks/useNow';
import { usePermissions } from '@/hooks/usePermissions';
import { getApiErrorMessage } from '@/lib/api-error';
import {
  dataRequestBadge,
  dataRequestKindLabel,
  dataRequestName,
  dataRequestSteps,
  dueLabel,
  type DataRequestStepState,
} from '@/lib/data-request';
import { formatThaiDate, formatThaiDateTime } from '@/lib/date-format';
import DataRequestModel from '@/models/data-request';
import type { DataRequestDetail, GuestDataCopy, RecipientDataCopy } from '@/types/data-request';
import GuestData from './guest-data';
import RejectDialog from './reject-dialog';

const dataRequestModel = new DataRequestModel();

type Command = 'link' | 'callback' | 'open' | 'close' | 'check';

const STEP_WORD: Record<DataRequestStepState, string> = {
  done: 'เสร็จแล้ว',
  now: 'ขั้นตอนนี้',
  idle: 'ยังไม่ถึง',
  refused: 'ไม่สำเร็จ',
};

/** The API's answer when the mail did not go out (503); being too busy is a 503 as well. */
const MAIL_FAILED = 'ส่งอีเมลไม่สำเร็จ';

export default function RequestDetail({ requestId }: { requestId: string }) {
  const { can } = usePermissions();
  const canEdit = can('data_requests', 'edit');
  const now = useNow();
  const [request, setRequest] = useState<DataRequestDetail | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reloads, setReloads] = useState(0);
  const [busy, setBusy] = useState<Command | null>(null);
  const [failure, setFailure] = useState('');
  /** What a check that changed nothing says, so the press is seen to have worked. */
  const [notice, setNotice] = useState('');
  const [asking, setAsking] = useState<'callback' | 'reject' | null>(null);
  // Kept on this page only, and gone with it: opening it again is logged again.
  const [copy, setCopy] = useState<GuestDataCopy | RecipientDataCopy | null>(null);
  const [focusOn, setFocusOn] = useState<{ part: 'title' | 'data' | 'message' } | null>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const dataHeading = useRef<HTMLHeadingElement>(null);
  const message = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    let current = true;
    dataRequestModel
      .get(requestId)
      .then((next) => {
        if (!current) return;
        setRequest(next);
        setLoadError('');
        setFocusOn({ part: 'title' });
      })
      .catch((err: unknown) => {
        if (current) setLoadError(getApiErrorMessage(err));
      });
    return () => {
      current = false;
    };
  }, [requestId, reloads]);

  // The button that was pressed is gone or was disabled meanwhile, so the result takes the focus.
  useEffect(() => {
    if (focusOn) ({ title, data: dataHeading, message })[focusOn.part].current?.focus();
  }, [focusOn]);

  /** Reads the request again. Awaited while `busy`, so an older answer never lands on top of a newer step. */
  async function refresh(): Promise<DataRequestDetail | null> {
    try {
      const next = await dataRequestModel.get(requestId);
      setRequest(next);
      setLoadError('');
      return next;
    } catch (err) {
      setLoadError(getApiErrorMessage(err));
      return null;
    }
  }

  function start(command: Command) {
    setBusy(command);
    setFailure('');
    setNotice('');
  }

  async function check() {
    if (busy) return;
    start('check');
    const next = await refresh();
    const blocked = !!next && next.status !== 'closed' && next.blockedBy.length > 0;
    if (blocked) setNotice(`ยังมีรายการค้าง ตรวจเมื่อ ${formatThaiDateTime(new Date().toISOString())}`);
    setBusy(null);
    setFocusOn({ part: blocked ? 'message' : 'title' });
  }

  function show(next: DataRequestDetail) {
    setRequest(next);
    setAsking(null);
    setCopy(null);
    setFailure('');
    setNotice('');
    setFocusOn({ part: 'title' });
  }

  async function run(command: Command, send: () => Promise<DataRequestDetail>) {
    if (busy) return;
    start(command);
    try {
      show(await send());
    } catch (err) {
      const text = getApiErrorMessage(err);
      setAsking(null);
      setFailure(text.startsWith(MAIL_FAILED) ? `${MAIL_FAILED} ลูกค้ายังไม่ได้รับลิงก์` : text);
      // Someone else may have moved the request on, and a failed mail voids the link before it.
      await refresh();
      setFocusOn({ part: 'message' });
    }
    setBusy(null);
  }

  async function openData() {
    if (busy) return;
    start('open');
    let part: 'data' | 'message' = 'data';
    try {
      setCopy(await dataRequestModel.openGuestCopy(requestId));
    } catch (err) {
      setFailure(getApiErrorMessage(err));
      part = 'message';
    }
    await refresh();
    setBusy(null);
    setFocusOn({ part });
  }

  function hideData() {
    setCopy(null);
    setFocusOn({ part: 'title' });
  }

  async function reject(reason: string) {
    setNotice('');
    setFailure('');
    try {
      show(await dataRequestModel.close(requestId, { outcome: 'rejected', reason }));
    } catch (err) {
      await refresh();
      throw err;
    }
  }

  if (!request) {
    return loadError ? (
      <LoadErrorBanner message={`โหลดคำขอไม่สำเร็จ: ${loadError}`} onRetry={() => setReloads((count) => count + 1)} />
    ) : (
      <div className="ka-sf-card ka-sf-skel" role="status" aria-label="กำลังโหลดคำขอ">
        <span className="ka-skel ka-skel--title" />
        <span className="ka-skel" />
      </div>
    );
  }

  const { member, order, closed, kind, blockedBy, callback, dataShown, linkSent, linkUsable } = request;
  const badge = dataRequestBadge(request);
  const due = closed ? null : dueLabel(request, now);
  const toRecipient = order?.phoneOf === 'recipient';
  const messageBanner = (failure || notice) && (
    <p
      ref={message}
      tabIndex={-1}
      role={failure ? 'alert' : undefined}
      className={`ka-banner ${failure ? 'ka-banner--danger' : 'ka-banner--info'}`}
    >
      {failure || notice}
    </p>
  );

  const action = (command: Command, label: string, busyLabel: string, onClick: () => void, primary = true) => (
    <button
      type="button"
      className={`ka-btn ${primary ? 'ka-btn--primary' : ''}`}
      disabled={busy !== null}
      onClick={onClick}
    >
      {busy === command ? busyLabel : label}
    </button>
  );
  const sendLink = (label: string, primary = true) =>
    action('link', label, 'กำลังส่ง...', () => void run('link', () => dataRequestModel.sendLink(requestId)), primary);
  const complete = (label: string) =>
    action(
      'close',
      label,
      'กำลังบันทึก...',
      () => void run('close', () => dataRequestModel.close(requestId, { outcome: 'completed' })),
    );

  const card = (heading: string, body: ReactNode) => (
    <section className="ka-sf-card ka-sf-card--clip">
      <div className="ka-sf-d-bar">
        <h2>{heading}</h2>
      </div>
      <div className="ka-dr-work">{body}</div>
    </section>
  );
  /** The next thing to do, with its buttons for those who may do it. */
  const work = (heading: string, body: ReactNode, actions?: ReactNode) =>
    card(
      heading,
      <>
        {body}
        {messageBanner}
        {canEdit && (
          <div className="ka-dr-acts">
            {actions}
            <button
              type="button"
              className="ka-btn ka-btn--ghost"
              disabled={busy !== null}
              onClick={() => setAsking('reject')}
            >
              ปฏิเสธคำขอ
            </button>
          </div>
        )}
      </>,
    );

  function memberWork() {
    if (blockedBy.length > 0) {
      const payments = blockedBy.some((reason) => reason.code === 'payments');
      // Also money taken at another amount, which a refund in Omise may have settled already (TASK-0498).
      const refunds = blockedBy.some((reason) => reason.code === 'refunds');
      return work(
        'ยังส่งลิงก์ไม่ได้',
        <>
          <p>ลูกค้ามีรายการค้าง ต้องจัดการให้เสร็จก่อน</p>
          <ul>
            {blockedBy.map((reason) => (
              <li key={reason.code}>{reason.message}</li>
            ))}
          </ul>
          {payments && <p>ถ้าตรวจแล้วยังไม่ทราบผล ให้ดูแท็บ &quot;การชำระที่ค้าง&quot; ในหน้าจัดส่งพัสดุ</p>}
          {refunds && (
            <>
              <p>ดูเงินคืนได้ที่</p>
              <ul>
                <li>จัดส่งพัสดุ &quot;เงินคืนที่ยังไม่เสร็จ&quot;</li>
                <li>จัดส่งพัสดุ แท็บ &quot;การชำระที่ค้าง&quot;</li>
                <li>ใบสั่งขาย กล่อง &quot;คำขอยกเลิก Custom&quot;</li>
              </ul>
            </>
          )}
        </>,
        // Sending asks the provider how an unfinished payment ended and whether a card was refunded; reading again would not. A held card
        // request is not asked about here: staff close it in its own tab.
        payments || refunds ? sendLink('ตรวจและส่งลิงก์') : action('check', 'ตรวจอีกครั้ง', 'กำลังตรวจ...', () => void check(), false),
      );
    }
    if (!linkSent) {
      return kind === 'deletion'
        ? work('ส่งลิงก์ลบบัญชี', <p>ลูกค้าต้องกดลิงก์ในอีเมลเอง บัญชีจึงถูกลบ ลิงก์ใช้ได้ 60 นาที</p>, sendLink('ส่งลิงก์'))
        : work('ส่งลิงก์ดาวน์โหลด', <p>ลูกค้าดาวน์โหลดเองจากลิงก์ในอีเมล ใช้ได้ครั้งเดียวภายใน 60 นาที</p>, sendLink('ส่งลิงก์'));
    }
    if (!linkUsable) {
      return work('ลิงก์ใช้ไม่ได้แล้ว', <p>นัดเวลากับลูกค้า แล้วส่งลิงก์ใหม่</p>, sendLink('ส่งลิงก์ใหม่'));
    }
    return work(
      'รอลูกค้ากดลิงก์',
      <>
        <p>ลิงก์อยู่ในอีเมลของลูกค้า ใช้ได้ 60 นาทีหลังส่ง</p>
        <p>ถ้าไม่ได้รับ ส่งใหม่ได้ ลิงก์เดิมจะใช้ไม่ได้</p>
      </>,
      sendLink('ส่งลิงก์ใหม่', false),
    );
  }

  function guestWork() {
    // Nobody to call back, or the API refuses to show the order.
    if (!order?.phone && kind === 'copy' && dataShown) {
      return work(
        'อ่านข้อมูลให้ลูกค้าฟังแล้ว',
        <p>เปิดข้อมูลอีกไม่ได้ เพราะคำสั่งซื้อเข้าบัญชีสมาชิกแล้วหรือไม่มีในระบบแล้ว</p>,
        complete('อ่านครบแล้ว ปิดคำขอ'),
      );
    }
    if (!order?.phone && (!callback || kind === 'copy')) {
      return work(
        'ทำต่อแบบ Guest ไม่ได้',
        <p>คำสั่งซื้อนี้เข้าบัญชีสมาชิกแล้วหรือไม่มีในระบบแล้ว ถ้าลูกค้ามีบัญชี ให้รับคำขอใหม่ด้วยอีเมลของบัญชี</p>,
      );
    }
    if (!callback) {
      return work(
        toRecipient ? 'โทรกลับเบอร์ผู้รับ' : 'โทรกลับเบอร์ผู้สั่ง',
        <>
          <p className="ka-dr-phone">{order?.phone}</p>
          <p>โทรหาลูกค้าที่เบอร์นี้เท่านั้น ถ้าลูกค้าโทรเข้ามา ให้วางสายแล้วโทรกลับ</p>
          {toRecipient && kind === 'copy' && <p>ผู้รับอาจไม่ใช่ผู้สั่ง ระบบจึงเปิดเฉพาะข้อมูลผู้รับและรายการสินค้า</p>}
        </>,
        action('callback', 'บันทึกว่าโทรยืนยันแล้ว', 'กำลังบันทึก...', () => setAsking('callback')),
      );
    }
    if (kind === 'deletion') {
      return work(
        'แจ้งลูกค้าตามนี้',
        <p>ร้านต้องเก็บข้อมูลคำสั่งซื้ออย่างน้อย 5 ปี เพื่อเป็นหลักฐานบัญชีและภาษี จึงยังลบให้ไม่ได้</p>,
        complete('แจ้งแล้ว ปิดคำขอ'),
      );
    }
    if (copy) {
      return (
        <>
          <GuestData copy={copy} headingRef={dataHeading} onHide={hideData} />
          {work('อ่านข้อมูลให้ลูกค้าฟังครบแล้ว', <p>ปิดคำขอแล้วเปิดข้อมูลอีกไม่ได้</p>, complete('ปิดคำขอ'))}
        </>
      );
    }
    return work(
      'อ่านข้อมูลให้ลูกค้าฟัง',
      <p>เปิดข้อมูลตอนที่คุยกับลูกค้าอยู่ ระบบบันทึกชื่อผู้เปิดทุกครั้ง</p>,
      <>
        {dataShown && complete('อ่านครบแล้ว ปิดคำขอ')}
        {action('open', dataShown ? 'เปิดข้อมูลอีกครั้ง' : 'เปิดข้อมูล', 'กำลังเปิด...', () => void openData(), !dataShown)}
      </>,
    );
  }

  function result() {
    if (closed?.outcome === 'rejected') {
      // Refused without an employee: the customer deleted the account first.
      return card(closed.by ? 'เหตุผลที่แจ้งลูกค้า' : 'เหตุผล', <p>{closed.reason}</p>);
    }
    if (closed?.outcome === 'order_data_retained') {
      return card('ผลที่แจ้งลูกค้า', <p>ร้านต้องเก็บข้อมูลคำสั่งซื้ออย่างน้อย 5 ปี จึงยังลบให้ไม่ได้</p>);
    }
    return null;
  }

  return (
    <div className="ka-sf-order ka-sf-d">
      {loadError && <LoadErrorBanner message={`โหลดคำขอไม่สำเร็จ: ${loadError}`} onRetry={() => void check()} />}
      <section className="ka-sf-card ka-sf-d-doc">
        <div className="ka-sf-d-doc__top">
          <div className="ka-sf-d-badges">
            <StatusBadge tone={badge.tone} live={badge.live}>
              {badge.label}
            </StatusBadge>
            {due?.tone && <StatusBadge tone={due.tone}>{due.text}</StatusBadge>}
          </div>
          <h1 ref={title} tabIndex={-1} className="ka-sf-d-title">
            ขอ{dataRequestKindLabel(request)}
          </h1>
        </div>
        <dl className="ka-sf-d-facts ka-dr-facts">
          <div>
            <dt>{member ? 'อีเมลบัญชี' : 'คำสั่งซื้อ'}</dt>
            <dd className="ka-sf-d-strong">{dataRequestName(request)}</dd>
          </div>
          <div>
            <dt>ลูกค้า</dt>
            <dd>{member ? 'สมาชิก' : order?.ownerDeleted ? 'ลบบัญชีแล้ว' : 'Guest'}</dd>
          </div>
          <div>
            <dt>วันที่รับ</dt>
            <dd>{formatThaiDate(request.receivedAt)}</dd>
          </div>
          <div>
            <dt>ครบกำหนดตอบ</dt>
            <dd>{formatThaiDate(request.dueAt)}</dd>
          </div>
        </dl>
        <ol className="ka-dr-steps" aria-label="ขั้นตอนของคำขอ">
          {dataRequestSteps(request).map((step) => (
            <li key={step.label} data-state={step.state} aria-current={step.state === 'now' ? 'step' : undefined}>
              <span className="ka-dr-steps__bar" aria-hidden="true" />
              <span className="ka-dr-steps__label">
                {step.label}
                <span className="sr-only"> ({STEP_WORD[step.state]})</span>
              </span>
              {step.notes.map((note) => (
                <span key={note} className="ka-sf-cap">
                  {note}
                </span>
              ))}
            </li>
          ))}
        </ol>
      </section>

      {closed && messageBanner}
      {closed ? result() : member ? memberWork() : guestWork()}

      <ConfirmDialog
        isOpen={asking === 'callback'}
        title="บันทึกการโทรยืนยัน"
        description=""
        message={toRecipient ? 'คุยกับลูกค้าที่เบอร์ผู้รับแล้ว' : 'คุยกับเจ้าของคำสั่งซื้อที่เบอร์ผู้สั่งแล้ว'}
        confirmLabel="บันทึก"
        tone="neutral"
        closeOnConfirm={false}
        busy={busy === 'callback'}
        busyLabel="กำลังบันทึก..."
        onCancel={() => setAsking(null)}
        onConfirm={() => void run('callback', () => dataRequestModel.recordCallback(requestId))}
      />
      {asking === 'reject' && (
        <RejectDialog
          linkSent={linkSent !== null}
          onClose={() => {
            setAsking(null);
            // Closed by someone else meanwhile, so the button the dialog would go back to is gone.
            if (closed) setFocusOn({ part: 'title' });
          }}
          onReject={reject}
        />
      )}
    </div>
  );
}
