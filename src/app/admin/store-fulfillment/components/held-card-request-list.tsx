'use client';
import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import LoadErrorBanner from '@/components/LoadErrorBanner';
import Modal from '@/components/Modal';
import StatusBadge from '@/components/StatusBadge';
import { useIsPhone } from '@/hooks/useMediaQuery';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatThaiDateTime } from '@/lib/date-format';
import StoreFulfillmentModel from '@/models/store-fulfillment';
import type { StoreHeldCardRequest } from '@/types/store-fulfillment';
import { formatBaht } from '../lib/sf-display';
import SfIcon from './sf-icon';

const storeFulfillmentModel = new StoreFulfillmentModel();
const REASON_MAX = 500;

const code = (row: StoreHeldCardRequest) => row.saleOrderCode ?? 'ไม่มีเลขใบสั่งขาย';

/** How long ago the payment started, in hours or days (the list is for staff, not a countdown). */
function age(createdAt: string, now: number): string {
  const hours = Math.max(0, Math.floor((now - new Date(createdAt).getTime()) / 3_600_000));
  return hours < 48 ? `ค้าง ${hours} ชม.` : `ค้าง ${Math.floor(hours / 24)} วัน`;
}

const reasonBadge = (row: StoreHeldCardRequest) =>
  row.reason === 'amount_mismatch' ? (
    <StatusBadge tone="danger">ยอดไม่ตรง</StatusBadge>
  ) : row.reason === 'refunded' ? (
    <StatusBadge tone="danger">คืนเงินแล้ว</StatusBadge>
  ) : (
    <StatusBadge tone="warning">ค้างเกิน 6 ชม.</StatusBadge>
  );

/** What staff do in Omise before closing, by what the system found (review M2, M3). */
function closeHint(row: StoreHeldCardRequest): string {
  if (row.reason === 'amount_mismatch') {
    return 'ถ้า charge นี้ตัดเงินลูกค้าไปแล้ว ให้คืนเงินเต็มจำนวนใน Omise ก่อน ระบบจะไม่ยอมปิดจนกว่าจะคืนครบ';
  }
  if (row.reason === 'refunded') {
    return 'charge ยอดเท่าค่าจัดส่งนี้ถูกคืนเงินแล้ว ปิดได้เมื่อคืนครบเต็มจำนวน ถ้ายังคืนไม่ครบ ให้คืนส่วนที่เหลือใน Omise ก่อน';
  }
  return 'ค้นใน Omise dashboard ด้วยเลขค่าจัดส่งด้านบน ถ้าพบ charge ยอดเท่าค่าจัดส่ง ไม่ต้องคืนเงิน ระบบจะผูกเข้ากับคำสั่งซื้อให้เมื่อกดปุ่ม ถ้าพบ charge ยอดอื่นที่ตัดเงินแล้ว ให้คืนเงินเต็มจำนวนก่อน';
}

/** What the last Omise search found, in words staff can check in the Omise dashboard. */
function lastCheck(row: StoreHeldCardRequest): string {
  if (row.providerCheck === 'amount_mismatch') {
    return `พบ ${row.providerChargeId ?? 'charge'} ยอดไม่ตรงกับค่าจัดส่ง`;
  }
  if (row.providerCheck === 'refunded') {
    return `พบ ${row.providerChargeId ?? 'charge'} ยอดตรงแต่ถูกคืนเงินแล้ว`;
  }
  if (row.providerCheck === 'not_found') return 'ไม่พบการชำระใน Omise';
  return 'ยังไม่ได้ตรวจ';
}

const checkedAt = (row: StoreHeldCardRequest) =>
  row.providerCheckedAt ? `ตรวจล่าสุด ${formatThaiDateTime(row.providerCheckedAt)}` : 'ระบบจะตรวจในรอบถัดไป';

type Notice = { tone: 'success' | 'info'; text: string } | null;

/**
 * TASK-0436: shipping charges paid by card whose outcome the system cannot
 * settle by itself. The customer cannot pay that charge again until staff
 * close the request here; the API searches Omise once more before it closes,
 * and links the charge instead when it finds one of the right amount.
 */
export default function HeldCardRequestList({
  onOpen,
  canEdit,
  refreshKey = 0,
  onTotal,
  onChanged,
}: {
  onOpen: (storeOrderId: string) => void;
  /** Closing needs store_fulfillment edit (owner, Q2); viewers see the list only. */
  canEdit: boolean;
  refreshKey?: number;
  /** Told how many requests are held, for the number on the tab. */
  onTotal?: (total: number) => void;
  /** A request was closed or linked, so the order and the counts may have changed. */
  onChanged?: () => void;
}) {
  const phone = useIsPhone();
  const reasonId = useId();
  const reasonErrorId = useId();
  const [rows, setRows] = useState<StoreHeldCardRequest[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [reloads, setReloads] = useState(0);
  // Taken when the list arrives, so the ages read the same on every render.
  const [now, setNow] = useState(0);
  const [notice, setNotice] = useState<Notice>(null);
  const [current, setCurrent] = useState<StoreHeldCardRequest | null>(null);
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // State lands after a render; this stops a second press in the same moment.
  const inFlight = useRef(false);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);

  // The row that opened the dialog is gone after a close, so focus moves to the result instead of the page body.
  useEffect(() => {
    if (notice) noticeRef.current?.focus();
  }, [notice]);

  useEffect(() => {
    let active = true;
    storeFulfillmentModel
      .listHeldCardRequests()
      .then((next) => {
        if (!active) return;
        setRows(next);
        setNow(Date.now());
        setLoadError('');
        onTotal?.(next.length);
      })
      .catch((err) => {
        if (active) setLoadError(getApiErrorMessage(err));
      });
    return () => {
      active = false;
    };
    // `onTotal` only reports; a new function from the parent is no reason to read the list again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloads, refreshKey]);

  function open(row: StoreHeldCardRequest) {
    setCurrent(row);
    setReason('');
    setReasonError(false);
    setError(null);
  }

  function dismiss() {
    if (!busy) setCurrent(null);
  }

  async function submit() {
    if (!current || inFlight.current) return;
    const trimmed = reason.trim();
    if (!trimmed || trimmed.length > REASON_MAX) {
      setReasonError(true);
      reasonRef.current?.focus();
      return;
    }
    inFlight.current = true;
    setBusy(true);
    setError(null);
    try {
      const { outcome } = await storeFulfillmentModel.closeHeldCardRequest(current.requestId, trimmed);
      setNotice(
        outcome === 'linked'
          ? { tone: 'info', text: `พบการชำระยอดตรงกับค่าจัดส่งของ ${code(current)} ใน Omise ระบบผูกเข้ากับคำสั่งซื้อแล้ว ไม่ต้องปิดคำขอ` }
          : { tone: 'success', text: `ปิดคำขอของ ${code(current)} แล้ว ลูกค้าชำระค่าจัดส่งด้วยบัตรใหม่ได้` },
      );
      setCurrent(null);
      setReloads((count) => count + 1);
      onChanged?.();
    } catch (err) {
      // The API's 409 and 503 answers say what to do next (refund first, wait for the bank, try again).
      setError(getApiErrorMessage(err));
      // A 409 may mean the row changed meanwhile (closed elsewhere, taken over, marked again): read the list afresh.
      if (isAxiosError(err) && err.response?.status === 409) setReloads((count) => count + 1);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const closeButton = (row: StoreHeldCardRequest, full = false) =>
    canEdit ? (
      <button type="button" className={`ka-btn ${full ? 'ka-sf-hc-full' : ''}`} onClick={() => open(row)}>
        ตรวจและปิด
      </button>
    ) : null;

  const codeLink = (row: StoreHeldCardRequest) => (
    <button type="button" className="ka-sf-open ka-sf-hc-code" onClick={() => onOpen(row.storeOrderId)}>
      {code(row)}
    </button>
  );

  return (
    <div className="ka-sf-hc">
      <div className="ka-sf-hc-intro">
        <p>การชำระค่าจัดส่งด้วยบัตรที่ระบบยังไม่ทราบผล และตรวจซ้ำเองไม่ได้ ลูกค้าจะชำระค่าจัดส่งนั้นไม่ได้จนกว่าจะปิดคำขอ</p>
        <p className="ka-sf-cap">ระบบค้นใน Omise ให้ทุกชั่วโมง ถ้าพบการชำระที่ยอดตรง ระบบผูกให้เองและรายการจะหายไป</p>
      </div>
      {notice && (
        <p ref={noticeRef} tabIndex={-1} role="status" className={`ka-banner ka-banner--${notice.tone} ka-sf-hc-notice`}>
          {notice.text}
        </p>
      )}
      <LoadErrorBanner
        message={loadError ? `โหลดรายการไม่สำเร็จ: ${loadError}` : null}
        onRetry={() => setReloads((count) => count + 1)}
        className="m-4"
      />
      {!rows && !loadError && (
        <div className="ka-sf-hc-skel" role="status" aria-label="กำลังโหลดรายการ">
          <span className="ka-skel ka-skel--title" />
          <span className="ka-skel" />
          <span className="ka-skel" />
        </div>
      )}
      {rows && !loadError && rows.length === 0 && (
        <div className="ka-sf-empty">
          <span className="ka-sf-empty__icon">
            <SfIcon name="check" />
          </span>
          <h3>ไม่มีการชำระบัตรที่ค้าง</h3>
          <p className="ka-sf-sub">ลูกค้าทุกรายชำระค่าจัดส่งด้วยบัตรได้ตามปกติ</p>
        </div>
      )}
      {rows && !loadError && rows.length > 0 && (
        <>
          <table className="ka-sf-hc-table">
            <thead>
              <tr>
                <th scope="col">คำสั่งซื้อ / เริ่มชำระ</th>
                <th scope="col" className="ka-sf-hc-num">
                  ค่าจัดส่ง (บาท)
                </th>
                <th scope="col">สาเหตุที่ค้าง</th>
                <th scope="col">ผลตรวจกับ Omise ล่าสุด</th>
                {canEdit && (
                  <th scope="col" className="ka-sf-hc-num">
                    ทำรายการ
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.requestId}>
                  <td>
                    {codeLink(row)}
                    <span className="ka-sf-cap ka-sf-hc-when">
                      <span>{formatThaiDateTime(row.createdAt)}</span> <span>· {age(row.createdAt, now)}</span>
                    </span>
                  </td>
                  <td className="ka-sf-hc-num ka-sf-num">{formatBaht(row.shippingAmount).slice(1)}</td>
                  <td>{reasonBadge(row)}</td>
                  <td>
                    <span className="ka-sf-hc-check">{lastCheck(row)}</span>
                    <span className="ka-sf-cap">{checkedAt(row)}</span>
                  </td>
                  {canEdit && <td className="ka-sf-hc-num">{closeButton(row)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="ka-sf-hc-cards">
            {rows.map((row) => (
              <li key={row.requestId} className="ka-sf-rowcard">
                <div className="ka-sf-row ka-sf-row--between">
                  {codeLink(row)}
                  {reasonBadge(row)}
                </div>
                <p>
                  ค่าจัดส่ง <span className="ka-sf-num">{formatBaht(row.shippingAmount)}</span> · เริ่มชำระ{' '}
                  {formatThaiDateTime(row.createdAt)} ({age(row.createdAt, now)})
                </p>
                <p>
                  {lastCheck(row)} <span className="ka-sf-cap">· {checkedAt(row)}</span>
                </p>
                {closeButton(row, true)}
              </li>
            ))}
          </ul>
        </>
      )}

      <Modal
        isOpen={current !== null}
        onClose={dismiss}
        closeOnBackdrop={!busy}
        closeOnEscape={!busy}
        title="ปิดคำขอชำระค่าจัดส่งด้วยบัตร"
        size="standard"
        placement={phone ? 'sheet' : 'center'}
        className="ka-sf-hc-modal"
        footer={
          <>
            <button type="button" className="ka-btn min-h-11" onClick={dismiss} disabled={busy}>
              ยกเลิก
            </button>
            <button
              type="button"
              className="ka-btn ka-btn--primary min-h-11"
              onClick={() => void submit()}
              disabled={busy}
              aria-busy={busy}
            >
              {busy ? 'กำลังตรวจกับ Omise…' : 'ตรวจกับ Omise แล้วปิดคำขอ'}
            </button>
          </>
        }
      >
        {current && (
          <div className="ka-sf-hc-body">
            <dl className="ka-sf-hc-facts">
              <dt>คำสั่งซื้อ</dt>
              <dd className="font-semibold">{code(current)}</dd>
              <dt>ค่าจัดส่ง</dt>
              <dd className="ka-sf-num">{formatBaht(current.shippingAmount)}</dd>
              <dt>เริ่มชำระ</dt>
              <dd>
                {formatThaiDateTime(current.createdAt)} ({age(current.createdAt, now)})
              </dd>
              <dt>ผลตรวจล่าสุด</dt>
              <dd>{lastCheck(current)}</dd>
              {/* The charge carries this id in its metadata; the sale-order code is not there (review M3). */}
              <dt>ค้นใน Omise ด้วย</dt>
              <dd className="ka-sf-hc-search">
                <code>{current.shippingChargeId}</code>
                <button
                  type="button"
                  className="ka-sf-open"
                  onClick={() => void navigator.clipboard?.writeText(current.shippingChargeId)}
                >
                  คัดลอก
                </button>
              </dd>
            </dl>
            <div className="ka-sf-hc-explain">
              <p>เมื่อกดปุ่ม ระบบจะค้นใน Omise อีกครั้ง แล้วปิดคำขอเฉพาะเมื่อไม่มีการตัดเงินค้างอยู่</p>
              <p className="ka-sf-cap">{closeHint(current)}</p>
              <p className="ka-sf-cap">หลังปิด ลูกค้าชำระค่าจัดส่งด้วยบัตรใหม่ได้ และระบบจะไม่ตรวจคำขอนี้อีก</p>
            </div>
            {error && (
              <p role="alert" className="ka-banner ka-banner--danger break-words">
                {error}
              </p>
            )}
            <div className="ka-sf-hc-field">
              <label htmlFor={reasonId} className="ka-sf-d-label">
                เหตุผลที่ปิด (จำเป็น)
              </label>
              <textarea
                ref={reasonRef}
                id={reasonId}
                className="ka-textarea"
                rows={3}
                maxLength={REASON_MAX}
                value={reason}
                disabled={busy}
                placeholder="เช่น ตรวจใน Omise dashboard แล้ว ไม่พบการตัดเงิน"
                aria-invalid={reasonError || undefined}
                aria-describedby={reasonError ? reasonErrorId : undefined}
                onChange={(event) => {
                  setReason(event.target.value);
                  if (reasonError && event.target.value.trim()) setReasonError(false);
                }}
              />
              {reasonError && (
                <p id={reasonErrorId} className="ka-sf-error">
                  กรุณาระบุเหตุผล (ไม่เกิน {REASON_MAX} ตัวอักษร)
                </p>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
