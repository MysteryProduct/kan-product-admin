"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { isAxiosError } from "axios";
import axios from "@/lib/axios";
import { refreshPendingWork } from "@/hooks/usePendingWork";
import { usePermissions } from "@/hooks/usePermissions";
import type { BankAccount } from "@/types/bank-account";
import CustomSelect from '@/components/CustomSelect';
import StatusBadge from "@/components/StatusBadge";
import { formatBaht, revealAndFocus } from "../lib/so-display";

/** What the sale order page needs from the request: its step and the figures in the header. */
export type CustomPaymentInfo = {
  /** The request's CU code, named in the header's created line. */
  code: string;
  status: string;
  depositRequired: number;
  depositPaid: boolean;
  outstanding: number;
};

type Info = {
  customRequestId?: string;
  code: string;
  status: string;
  depositRequired: number;
  depositPaid: boolean;
  outstanding: number;
  jobOrderId: string | null;
  storeOrderId: string | null;
  receivingAccount: BankAccount | null;
};

// The request statuses that come before production is finished.
const BEFORE_PRODUCED = [
  "awaiting_deposit",
  "awaiting_line_files",
  "reviewing",
  "needs_changes",
  "approved_for_production",
  "in_production",
];
const PRODUCED = ["produced", "awaiting_balance"];

export default function CustomPayment({
  orderId,
  status,
  onSuccess,
  actionSlot = null,
  held = false,
  onInfo,
  titled = true,
}: {
  orderId: string;
  status: string;
  onSuccess?: () => void;
  /**
   * TASK-0383: where the page keeps its "waiting for you" card. The payment
   * form and the send button are drawn there; without it they stay here.
   */
  actionSlot?: HTMLElement | null;
  /** A cancellation request waits for a decision: nothing may be received or sent. */
  held?: boolean;
  onInfo?: (info: CustomPaymentInfo | null) => void;
  /** False when the page already titles this block (TASK-0383 folding card). */
  titled?: boolean;
}) {
  const { can } = usePermissions();
  const allowed =
    can("sale_orders", "approve") && can("payment_receipts", "add");
  const canSend = can("store_fulfillment", "add");
  const canReview = can("job_orders", "view");
  const [info, setInfo] = useState<Info | null>(null);
  const [accounts, setAccounts] = useState<BankAccount[]>([]);
  const [account, setAccount] = useState("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [reload, setReload] = useState(0);
  // Retried submissions keep their reference, including a timeout after commit.
  const attempt = useRef<{ payload: string; reference: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  // A second click lands before the disabled button is drawn.
  const sendingNow = useRef(false);
  // Review F4: after a save the top card may be gone, and on a phone this block is folded shut. Focus goes to
  // the line that says what was done, wherever it is drawn, with its fold opened.
  const messageRef = useRef<HTMLParagraphElement>(null);
  const sentRef = useRef<HTMLParagraphElement>(null);
  const focusNext = useRef<"message" | "sent" | null>(null);
  // TASK-0372 R7: the next load follows a refused save and keeps its message.
  const keepError = useRef(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        if (keepError.current) keepError.current = false;
        else setError("");
        const response = await axios.get<Info>(`/sale-order/${orderId}/custom`);
        if (!active) return;
        setInfo(response.data);
        setAccounts(
          response.data.receivingAccount
            ? [response.data.receivingAccount]
            : [],
        );
        setAccount(response.data.receivingAccount?.account_id ?? "");
        setAmount(
          String(
            response.data.depositPaid
              ? response.data.outstanding
              : response.data.depositRequired,
          ),
        );
      } catch (e) {
        if (active)
          setError(
            e instanceof Error ? e.message : "โหลดข้อมูล Custom ไม่สำเร็จ",
          );
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [orderId, allowed, reload]);

  useEffect(() => {
    const target =
      focusNext.current === "message"
        ? messageRef.current
        : focusNext.current === "sent"
          ? sentRef.current
          : null;
    if (!target) return;
    focusNext.current = null;
    revealAndFocus(target);
  });

  useEffect(() => {
    onInfo?.(
      info
        ? {
            code: info.code,
            status: info.status,
            depositRequired: info.depositRequired,
            depositPaid: info.depositPaid,
            outstanding: info.outstanding,
          }
        : null,
    );
  }, [info, onInfo]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!info || pending) return;
    const payload = {
      kind: info.depositPaid ? "balance" : "deposit",
      amount: Number(amount),
      account_id: account,
    };
    const canonical = JSON.stringify(payload);
    if (!attempt.current || attempt.current.payload !== canonical) {
      attempt.current = { payload: canonical, reference: crypto.randomUUID() };
    }
    setPending(true);
    setError("");
    setMessage("");
    try {
      const response = await axios.post<Info>(
        `/sale-order/${orderId}/custom-payments`,
        {
          ...payload,
          reference: attempt.current.reference,
        },
      );
      setInfo(response.data);
      setAmount(String(response.data.outstanding));
      setMessage("บันทึกรับชำระแล้ว ใบเสร็จอยู่ในหน้าใบเสร็จรับเงิน");
      focusNext.current = "message";
      attempt.current = null;
      onSuccess?.();
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "บันทึกไม่สำเร็จ กรุณาลองใหม่ด้วยรายการเดิม",
      );
      // TASK-0372 R7: 409 means the request moved on elsewhere (a deposit
      // recorded from another tab): load the request here, and the sale order,
      // receipts and history through the page, so it shows what is true now.
      if (isAxiosError(e) && e.response?.status === 409) {
        keepError.current = true;
        attempt.current = null;
        setReload((n) => n + 1);
        onSuccess?.();
      }
    } finally {
      setPending(false);
    }
  }

  // Opens the order in the parcel page. The API answers the same for a repeat.
  async function sendToFulfillment() {
    if (!info || sendingNow.current) return;
    sendingNow.current = true;
    setSending(true);
    setSendError("");
    try {
      const response = await axios.post<{ storeOrderId: string }>(
        `/fulfillment/custom/${orderId}/ready`,
      );
      const { storeOrderId } = response.data;
      setInfo((current) => (current ? { ...current, storeOrderId } : current));
      focusNext.current = "sent";
      // The request's status changed with it; the order joined the to-ship queue.
      setReload((n) => n + 1);
      refreshPendingWork();
      onSuccess?.();
    } catch (e) {
      const refused =
        isAxiosError<{ message?: unknown }>(e) &&
        !!e.response &&
        (e.response.status === 401 ||
          e.response.status === 403 ||
          !!e.response.data?.message);
      setSendError(
        refused && e.message
          ? e.message
          : "ส่งเข้าหน้าจัดส่งไม่สำเร็จ กรุณาลองใหม่",
      );
    } finally {
      sendingNow.current = false;
      setSending(false);
    }
  }

  const sent = !!info?.storeOrderId;
  const produced = !!info && PRODUCED.includes(info.status);
  const open = !!info && !sent && status !== "cancelled";
  const readyToSend = open && produced && info.outstanding <= 0;
  const showForm =
    !held &&
    allowed &&
    !!info &&
    info.outstanding > 0 &&
    status !== "cancelled" &&
    (!info.depositPaid || PRODUCED.includes(info.status));
  const showSend = !held && readyToSend && canSend;
  // TASK-0383 Q1: what staff can do now goes to the page's top card.
  const inSlot = !!actionSlot && (showForm || showSend);

  const failure = error && (
    <div role="alert" className="space-y-2">
      <p className="m-0 text-[var(--danger)]">{error}</p>
      {!info && (
        <button
          type="button"
          className="ka-btn"
          onClick={() => setReload((n) => n + 1)}
        >
          โหลดใหม่
        </button>
      )}
    </div>
  );

  const action = (
    <>
      {message && (
        <p ref={messageRef} role="status" tabIndex={-1} className="m-0 ka-so-ok outline-none">
          {message}
        </p>
      )}
      {inSlot && info && failure}
      {showForm && info && (
        <form className="ka-so-cpay__form" onSubmit={submit}>
          {!accounts.length && (
            <p role="status" className="m-0">
              ร้านยังไม่ได้ตั้งบัญชีรับเงิน กรุณาตรวจการตั้งค่าก่อนบันทึก
            </p>
          )}
          <p className="m-0">
            ตรวจสอบเงินโอนเข้าบัญชีก่อนบันทึก
            {info.depositPaid ? "ยอดคงเหลือ" : "มัดจำ"}
          </p>
          <label className="ka-so-cpay__field">
            ยอดรับชำระ (บาท)
            <input
              className="ka-input w-full"
              type="number"
              min="0.01"
              max={info.outstanding}
              step="0.01"
              required
              value={amount}
              readOnly={!info.depositPaid}
              onChange={(e) => setAmount(e.target.value)}
            />
          </label>
          <label className="ka-so-cpay__field">
            บัญชีรับเงิน
            <CustomSelect
              value={account}
              onChange={(value) => setAccount(value)}
              options={accounts.map((a) => ({ value: a.account_id, label: `${a.bank_name}· ${a.account_number}· ${a.account_name}` }))}
              placeholder="เลือกบัญชีรับเงิน"
              required
            />
          </label>
          <button
            className="ka-btn ka-btn--primary ka-so-cpay__go"
            type="submit"
            disabled={pending || accounts.length === 0}
          >
            {pending
              ? "กำลังบันทึก…"
              : info.depositPaid
                ? "บันทึกรับยอดคงเหลือ"
                : "บันทึกรับมัดจำ 20%"}
          </button>
        </form>
      )}
      {readyToSend && !held && <p role="status" className="m-0">ชำระครบและผลิตเสร็จแล้ว</p>}
      {showSend && (
        <div className="flex flex-col items-start gap-2">
          <button
            type="button"
            className="ka-btn ka-btn--primary ka-so-cpay__go"
            disabled={sending}
            aria-busy={sending || undefined}
            onClick={() => void sendToFulfillment()}
          >
            {sending ? "กำลังส่งเข้าหน้าจัดส่ง…" : "ส่งเข้าหน้าจัดส่ง"}
          </button>
          {sendError ? (
            <p role="alert" className="m-0 text-[var(--danger)]">
              {sendError}
            </p>
          ) : (
            <p className="m-0 text-sm text-[var(--ink-muted)]">
              ระบบจะเปิดคำสั่งซื้อนี้ในหน้าจัดส่งพัสดุ โดยใช้ชื่อ ที่อยู่
              และเบอร์ผู้รับจากคำขอ
            </p>
          )}
        </div>
      )}
    </>
  );

  const actionTitle = showSend
    ? "พร้อมส่งเข้าหน้าจัดส่ง"
    : info?.depositPaid
      ? "รอบันทึกรับยอดคงเหลือ"
      : "รอบันทึกรับมัดจำ 20%";

  return (
    <>
      <section
        className="ka-so-cpay"
        aria-labelledby={titled ? "custom-payment-heading" : undefined}
        aria-label={titled ? undefined : "การรับชำระ Custom"}
      >
        {titled && (
          <h2 id="custom-payment-heading" className="ka-so-h2">
            การรับชำระ Custom
          </h2>
        )}
        {!info && !error && <p role="status" className="m-0">กำลังโหลดข้อมูลคำขอ…</p>}
        {!(inSlot && info) && failure}
        {info && (
          <>
            <dl className="ka-so-kv">
              <div>
                <dt>รหัสคำขอ</dt>
                <dd className="font-semibold break-words">{info.code}</dd>
              </div>
              <div>
                <dt>มัดจำ 20%</dt>
                <dd>
                  {formatBaht(info.depositRequired)}{" "}
                  <StatusBadge tone={info.depositPaid ? "success" : "warning"}>
                    {info.depositPaid ? "รับแล้ว" : "รอมัดจำ"}
                  </StatusBadge>
                </dd>
              </div>
              <div>
                <dt>ยอดคงเหลือ</dt>
                <dd className="font-semibold">{formatBaht(info.outstanding)}</dd>
              </div>
            </dl>
            {held && open && (
              <p className="m-0 text-sm text-[var(--warning)]">
                หยุดรอผลยกเลิก
              </p>
            )}
            {info.depositPaid &&
              info.outstanding > 0 &&
              !PRODUCED.includes(info.status) && (
                <p className="m-0 text-sm text-[var(--ink-muted)]">
                  บันทึกรับยอดคงเหลือได้หลังผลิตเสร็จแล้ว
                </p>
              )}
            {open && BEFORE_PRODUCED.includes(info.status) && (
              <p className="m-0 text-sm text-[var(--ink-muted)]">
                ส่งเข้าหน้าจัดส่งได้เมื่อผลิตเสร็จและชำระครบแล้ว
              </p>
            )}
            {open && produced && info.outstanding > 0 && (
              <p className="m-0 text-sm text-[var(--ink-muted)]">
                ชำระยอดคงเหลือให้ครบก่อน จึงส่งเข้าหน้าจัดส่งได้
              </p>
            )}
            {readyToSend && !canSend && (
              <p className="m-0 text-sm text-[var(--ink-muted)]">
                ต้องมีสิทธิ์เพิ่มในเมนูจัดส่งพัสดุจึงจะส่งเข้าหน้าจัดส่งได้
              </p>
            )}
            {sent && (
              <p ref={sentRef} className="m-0 ka-so-ok outline-none" role="status" tabIndex={-1}>
                ส่งเข้าหน้าจัดส่งแล้ว
              </p>
            )}
            {!inSlot && action}
            <div className="ka-so-cpay__links">
              {/* TASK-0459: once production starts the request leaves the review queue; this still reaches its finish date. */}
              {info.customRequestId && info.depositPaid && canReview && (
                <Link
                  href={`/admin/custom-review?id=${encodeURIComponent(info.customRequestId)}`}
                >
                  ดูคำขอ
                </Link>
              )}
              {info.jobOrderId && (
                <Link
                  href={`/admin/job-orders?jobId=${encodeURIComponent(info.jobOrderId)}`}
                >
                  ดูงานผลิต
                </Link>
              )}
              {info.storeOrderId && (
                <Link
                  href={`/admin/store-fulfillment?orderId=${encodeURIComponent(info.storeOrderId)}`}
                >
                  ดูพัสดุ
                </Link>
              )}
              <Link href="/admin/payment-receipts">ดูใบเสร็จรับเงิน</Link>
            </div>
          </>
        )}
      </section>
      {inSlot &&
        actionSlot &&
        createPortal(
          <section
            className="ka-so-card ka-so-act ka-so-noprint"
            aria-labelledby="custom-payment-action"
          >
            <div className="ka-so-act__head">
              <h2 id="custom-payment-action" className="ka-so-act__t">
                {actionTitle}
              </h2>
            </div>
            <div className="ka-so-act__body">{action}</div>
          </section>,
          actionSlot,
        )}
    </>
  );
}
