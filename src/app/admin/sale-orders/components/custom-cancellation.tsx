"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import axios from "@/lib/axios";
import { refreshPendingWork } from "@/hooks/usePendingWork";
import { usePermissions } from "@/hooks/usePermissions";
import { getApiErrorMessage } from "@/lib/api-error";
import { formatThaiDate, todayLocalIso } from "@/lib/date-format";
import ConfirmDialog from "@/components/ConfirmDialog";
import DateField, { type DatePreset } from "@/components/DateField";
import Modal from "@/components/Modal";
import StatusBadge from "@/components/StatusBadge";
import { revealAndFocus } from "../lib/so-display";
import type {
  CustomCancellation as Cancellation,
  CustomCancellationView,
  RequestCustomCancellationDto,
} from "@/types/custom-cancellation";

type Loaded = {
  // The request's CU code and the job it has now, from the sale order.
  code: string;
  jobOrderId: string | null;
  // Its order on the parcel page, once it is there.
  storeOrderId: string | null;
  view: CustomCancellationView;
};
type Action = "" | "request" | "approve" | "reject" | "refund";

const baht = (value: number) =>
  value.toLocaleString("th-TH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const REQUESTED_BY: Record<Cancellation["requestedBy"], string> = {
  employee: "ลูกค้า (พนักงานบันทึกแทน)",
  customer: "ลูกค้า",
  guest: "ลูกค้า (ไม่ได้เข้าสู่ระบบ)",
};

// How the API's refusal starts when the job's stage is not the one approved on.
const STAGE_CHANGED = "สถานะงานผลิตเปลี่ยนไปแล้ว";
// The API's refusal while a parcel is prepared; staff cancel that parcel first.
const PARCEL_FIRST = "ต้องยกเลิกพัสดุที่เตรียมไว้ก่อน";
const LATE_LABEL = {
  production: "ร้านช้ากว่าวันที่แจ้ง",
  dispatch: "ร้านส่งช้าเกิน 7 วัน",
} as const;
const RECORD_DATE_PRESETS: DatePreset[] = [{ label: "วันนี้", days: 0 }, { label: "เมื่อวาน", days: -1 }];

const BTN = "ka-btn max-sm:min-h-11";
const MUTED = "text-sm text-[var(--ink-muted)]";
const AMOUNT = "text-xl font-semibold tabular-nums";

/**
 * TASK-0217: cancelling a Custom request from its sale order. Staff file the
 * request a customer made on LINE, decide it, and record the transfer the
 * shop then makes. Every figure comes from the API; nothing here sends one.
 */
/** What the sale order page shows about the cancellation outside this block (TASK-0383). */
export type CancellationState = {
  /** A request waits for a decision. */
  pending: boolean;
  /** Approved, and the transfer back is not recorded yet. */
  refundDue: boolean;
  /** A request may be filed now. */
  canRequest: boolean;
};

export default function CustomCancellation({
  orderId,
  onSuccess,
  actionSlot = null,
  onState,
  requestInDialog = false,
  openRequest = 0,
  refresh = 0,
}: {
  orderId: string;
  onSuccess?: () => void;
  /** TASK-0383 Q1: a decision or a transfer to record is drawn in the page's top card. */
  actionSlot?: HTMLElement | null;
  /** Called with the request's state once read, and with null when it could not be read. */
  onState?: (state: CancellationState | null) => void;
  /** TASK-0383 Q2: the request form opens in a dialog from the page's ⋯ menu, not from a button here. */
  requestInDialog?: boolean;
  /** Raised by the page to open that dialog. */
  openRequest?: number;
  /**
   * Raised by the page when money was received for the order elsewhere on it (review F1): the refund a
   * cancellation would bring and whether a refund account is needed are read again.
   */
  refresh?: number;
}) {
  const { can } = usePermissions();
  // Reading a cancellation shows the customer's bank account, so the API
  // gives it only to someone who may cancel a sale order (owner decision D7):
  // without that permission nothing is asked for and nothing is drawn.
  const canView = can("sale_orders", "reject");
  const canRefund = canView && can("payment_receipts", "add");
  const canSeeReceipts = can("payment_receipts", "view");
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState("");
  const [reload, setReload] = useState(0);
  const [formOpen, setFormOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [account, setAccount] = useState({ name: "", bank: "", number: "" });
  const [note, setNote] = useState("");
  const [transfer, setTransfer] = useState(() => ({
    reference: "",
    date: todayLocalIso(),
  }));
  // Fields are judged only after a real attempt to save them.
  const [tried, setTried] = useState<"" | "request" | "refund">("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<Action>("");
  const [confirming, setConfirming] = useState(false);
  // A second click lands before the disabled button is drawn.
  const busyNow = useRef(false);
  const openButton = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // After a saved action its controls are gone; focus moves to the heading.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const focusHeading = useRef(false);
  const uid = useId();
  const openedFor = useRef(openRequest);

  useEffect(() => {
    if (openRequest === openedFor.current) return;
    openedFor.current = openRequest;
    setError("");
    setFormOpen(true);
  }, [openRequest]);

  useEffect(() => {
    if (!onState) return;
    if (!data) {
      if (loadError) onState(null);
      return;
    }
    const now = data.view.current;
    onState({
      pending: now?.status === "pending",
      refundDue: now?.status === "approved" && !!now.refundDue,
      canRequest: data.view.canRequest,
    });
  }, [data, loadError, onState]);

  useEffect(() => {
    if (!canView) return;
    let active = true;
    const load = async () => {
      try {
        const info = await axios.get<{
          customRequestId?: string;
          code: string;
          jobOrderId: string | null;
          storeOrderId?: string | null;
        }>(`/sale-order/${orderId}/custom`);
        const { customRequestId, code, jobOrderId, storeOrderId } = info.data;
        if (!customRequestId) throw new Error("ไม่พบรหัสคำขอ Custom ของใบขายนี้");
        const view = await axios.get<CustomCancellationView>(
          `/custom-cancellation/requests/${customRequestId}`,
        );
        if (!active) return;
        setData({
          code,
          jobOrderId,
          storeOrderId: storeOrderId ?? null,
          view: view.data,
        });
        setLoadError("");
      } catch (e) {
        if (active) setLoadError(getApiErrorMessage(e));
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [orderId, canView, reload, refresh]);

  // Closing the form hands focus back to the button that opened it.
  useEffect(() => {
    if (wasOpen.current && !formOpen) openButton.current?.focus();
    wasOpen.current = formOpen;
  }, [formOpen]);

  useEffect(() => {
    if (!focusHeading.current) return;
    focusHeading.current = false;
    // A decided request leaves the page's top card for the Custom card, which a phone keeps folded (review F3).
    revealAndFocus(headingRef.current);
  }, [data]);

  async function run(kind: Exclude<Action, "">, action: () => Promise<unknown>) {
    if (busyNow.current) return;
    busyNow.current = true;
    setBusy(kind);
    setError("");
    try {
      await action();
      setTried("");
      if (kind === "request") {
        setFormOpen(false);
        setReason("");
        setAccount({ name: "", bank: "", number: "" });
      }
      if (kind === "approve" || kind === "reject") setNote("");
      if (kind === "refund") setTransfer({ reference: "", date: todayLocalIso() });
      // The request's state, the sale order's status and the work counts moved.
      focusHeading.current = true;
      setReload((n) => n + 1);
      refreshPendingWork();
      onSuccess?.();
    } catch (e) {
      // What was typed stays, so it can be corrected and sent again.
      const message = getApiErrorMessage(e);
      setError(message);
      // Production moved on between the dialog and the approval: the figure
      // shown is stale, so the card is read again and must be confirmed again.
      if (message.includes(STAGE_CHANGED)) setReload((n) => n + 1);
    } finally {
      busyNow.current = false;
      setBusy("");
    }
  }

  if (!canView) return null;

  const view = data?.view;
  const current = view?.current ?? null;
  const latest = view?.history[0] ?? null;
  const preview = view?.preview;
  const paid = preview?.paidAmount ?? 0;
  const refundNow = preview?.refundAmount ?? 0;
  const started = preview?.productionStage === "in_progress";
  const made = preview?.productionStage === "produced";
  const late = preview?.lateReason ?? null;
  const needAccount = paid > 0;
  const pending = busy !== "";

  // Nothing to say about a sale order cancelled some other way.
  if (view && !current && !latest && preview?.blocked === "cancelled")
    return null;

  const requestErrors = {
    reason: reason.trim() ? "" : "กรุณากรอกเหตุผลที่ลูกค้าขอยกเลิก",
    name: !needAccount || account.name.trim() ? "" : "กรุณากรอกชื่อบัญชี",
    bank:
      !needAccount || account.bank.trim() ? "" : "กรุณากรอกธนาคาร / พร้อมเพย์",
    number:
      !needAccount || account.number.trim() ? "" : "กรุณากรอกเลขที่บัญชี",
  };
  const refundErrors = {
    reference: transfer.reference.trim()
      ? ""
      : "กรุณากรอกเลขอ้างอิงการโอนจากสลิป",
    date: transfer.date ? "" : "กรุณาเลือกวันที่โอน",
  };
  const shown = <T extends Record<string, string>>(
    form: "request" | "refund",
    errors: T,
  ): T =>
    tried === form
      ? errors
      : (Object.fromEntries(Object.keys(errors).map((k) => [k, ""])) as T);
  const requestShown = shown("request", requestErrors);
  const refundShown = shown("refund", refundErrors);

  function submitRequest(event: React.FormEvent) {
    event.preventDefault();
    if (!view) return;
    setTried("request");
    const first = (
      ["reason", "name", "bank", "number"] as const
    ).find((key) => requestErrors[key]);
    if (first) {
      document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    const body: RequestCustomCancellationDto = { reason: reason.trim() };
    if (needAccount) {
      body.refund_account_name = account.name.trim();
      body.refund_account_bank = account.bank.trim();
      body.refund_account_number = account.number.trim();
    }
    void run("request", () =>
      axios.post(`/custom-cancellation/requests/${view.customRequestId}`, body),
    );
  }

  function decide(decision: "approve" | "reject") {
    if (!current) return;
    void run(decision, () =>
      axios.post(`/custom-cancellation/${current.id}/decision`, {
        decision,
        note: note.trim() || undefined,
        // The stage the dialog's figure was worked out from; the API refuses
        // the approval if the job has moved on since. Never an amount.
        ...(decision === "approve" &&
          preview?.productionStage && {
            expected_stage: preview.productionStage,
          }),
      }),
    );
  }

  function submitRefund(event: React.FormEvent) {
    event.preventDefault();
    if (!current) return;
    setTried("refund");
    const first = (["reference", "date"] as const).find(
      (key) => refundErrors[key],
    );
    if (first) {
      document.getElementById(`${uid}-${first}`)?.focus();
      return;
    }
    void run("refund", () =>
      axios.post(`/custom-cancellation/${current.id}/refund`, {
        // The bank's own reference: a repeat with it records nothing twice.
        reference: transfer.reference.trim(),
        transferred_at: new Date(transfer.date).toISOString(),
      }),
    );
  }

  const field = (
    key: string,
    label: string,
    message: string,
    control: (props: {
      id: string;
      "aria-invalid": true | undefined;
      "aria-describedby": string | undefined;
    }) => React.ReactNode,
    required = true,
  ) => (
    <div className="ka-field" data-invalid={message ? "" : undefined}>
      <label className="ka-label" htmlFor={`${uid}-${key}`}>
        {label}
        {required && (
          <span className="ka-req" aria-hidden="true">
            *
          </span>
        )}
      </label>
      {control({
        id: `${uid}-${key}`,
        "aria-invalid": message ? true : undefined,
        "aria-describedby": message ? `${uid}-${key}-error` : undefined,
      })}
      {message && (
        <p id={`${uid}-${key}-error`} className="ka-error m-0">
          {message}
        </p>
      )}
    </div>
  );

  // The number is copied into a transfer, so it never breaks at its hyphens.
  const accountText = (a: NonNullable<Cancellation["refundAccount"]>) => (
    <>
      {[a.name, a.bank].filter(Boolean).map((part) => `${part} · `)}
      <span className="whitespace-nowrap">{a.number}</span>
    </>
  );

  const closeForm = () => {
    setFormOpen(false);
    setTried("");
    setError("");
  };
  const openForm = requestInDialog ? null : (
    <div className="flex flex-wrap gap-2">
      <button
        ref={openButton}
        type="button"
        className={BTN}
        onClick={() => {
          setError("");
          setFormOpen(true);
        }}
      >
        บันทึกคำขอยกเลิกแทนลูกค้า
      </button>
    </div>
  );
  const actionError = error && (
    <p role="alert" className="whitespace-pre-line text-[var(--danger)]">
      {error}
      {error === PARCEL_FIRST && data?.storeOrderId && (
        <>
          {" "}
          <Link
            className="underline"
            href={`/admin/store-fulfillment?orderId=${encodeURIComponent(data.storeOrderId)}`}
          >
            ไปหน้าจัดส่ง
          </Link>
        </>
      )}
    </p>
  );
  const produced = (
    <>
      <p>งานนี้ผลิตเสร็จแล้ว ยกเลิกไม่ได้</p>
      <p className={MUTED}>
        หลังจัดส่ง รับคืนได้เฉพาะสินค้าชำรุดหรือผลิตไม่ตรงแบบ
        ที่หน้าจัดส่งพัสดุ
      </p>
    </>
  );

  // TASK-0383 Q1: a decision or a transfer to record is the page's work now.
  const actionable =
    current?.status === "pending" ||
    (current?.status === "approved" && !!current.refundDue);
  const inSlot = !!actionSlot && !!view && actionable;

  const headingId = `${uid}-heading`;
  const heading = (
    title: string,
    badges?: React.ReactNode,
    slotTitle?: string,
    hint?: string,
  ) =>
    inSlot ? (
      <div
        className="ka-so-act__head"
        data-tone={current?.status === "pending" ? "warning" : undefined}
      >
        {current?.status === "pending" && (
          <svg
            className="ka-so-act__ic"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
            />
          </svg>
        )}
        <h2
          ref={headingRef}
          id={headingId}
          tabIndex={-1}
          className="ka-so-act__t outline-none"
        >
          {slotTitle ?? title}
        </h2>
        {badges}
        {hint && <p className="ka-so-act__hint">{hint}</p>}
      </div>
    ) : (
      <div className="flex flex-wrap items-center gap-2">
        <h3
          ref={headingRef}
          id={headingId}
          tabIndex={-1}
          className="text-base font-semibold outline-none"
        >
          {title}
        </h3>
        {badges}
      </div>
    );

  let head: React.ReactNode = null;
  let content: React.ReactNode = null;
  let formShown = false;
  if (!view) {
    head = heading("การยกเลิกคำขอ");
    content = !loadError && <p role="status">กำลังโหลดข้อมูลการยกเลิก…</p>;
  } else if (current?.status === "pending") {
    // ก3: decide the request. Once the goods are made, only a late shop may approve (TASK-0459).
    const blocked = preview?.blocked ?? null;
    head = heading(
      "การยกเลิกคำขอ",
      <StatusBadge tone="warning">รอพิจารณา</StatusBadge>,
      "ลูกค้าขอยกเลิก รอคุณอนุมัติ",
      "ระหว่างนี้รับเงิน ผลิต และส่งของไม่ได้",
    );
    content = (
      <div className="ka-so-cc">
        <div className="ka-so-cc__col">
          <p className="ka-so-cc__k">คำขอจากลูกค้า</p>
          <dl className="ka-so-kv ka-so-kv--stack">
            <div>
              <dt>ผู้ขอ</dt>
              <dd className="break-words">
                {REQUESTED_BY[current.requestedBy] ?? "ลูกค้า"} ·{" "}
                {formatThaiDate(current.createdAt)}
              </dd>
            </div>
            <div>
              <dt>เหตุผล</dt>
              <dd className="whitespace-pre-line break-words">
                {current.reason}
              </dd>
            </div>
            {current.refundAccount && (
              <div>
                <dt>บัญชีรับเงินคืน</dt>
                <dd className="break-words tabular-nums">
                  {accountText(current.refundAccount)}
                </dd>
              </div>
            )}
          </dl>
        </div>
        <div className="ka-so-cc__col ka-so-cc__col--calc">
          <p className="ka-so-cc__k">ถ้าอนุมัติ</p>
          {blocked ? (
            <p>
              {blocked === "cancelled"
                ? "ใบสั่งขายนี้ถูกยกเลิกแล้ว"
                : preview?.promisedDate
                  ? "ผลิตเสร็จทันกำหนด"
                  : "ผลิตเสร็จแล้ว"}{" "}
              <span className="whitespace-nowrap">อนุมัติยกเลิกไม่ได้</span>
            </p>
          ) : (
            <>
              {late && (
                <span>
                  <StatusBadge tone="danger">{LATE_LABEL[late]}</StatusBadge>
                </span>
              )}
              {late === "production" ? (
                <p>
                  <span className="whitespace-nowrap">
                    แจ้งครั้งแรก {formatThaiDate(preview?.promisedDate)}
                  </span>
                  <br />
                  <span className="whitespace-nowrap">
                    ลูกค้าขอยกเลิก {formatThaiDate(current.createdAt)}
                  </span>
                </p>
              ) : late === "dispatch" ? (
                <p>
                  ชำระครบ {formatThaiDate(preview?.paidDate)}{" "}
                  <span className="whitespace-nowrap">ยังไม่ได้ส่ง</span>
                </p>
              ) : (
                <p>{started ? "เริ่มผลิตแล้ว" : "ยังไม่เริ่มผลิต"}</p>
              )}
              {refundNow > 0 ? (
                <div>
                  <p className={MUTED}>
                    {started && !late
                      ? `โอนคืน 50% ของ ${baht(paid)} บาท`
                      : "โอนคืนเต็มจำนวน"}
                  </p>
                  <p className={AMOUNT}>{baht(refundNow)} บาท</p>
                </div>
              ) : (
                <p>ยังไม่ได้รับชำระ ไม่มียอดคืน</p>
              )}
            </>
          )}
        </div>
        <div className="ka-so-cc__col">
          <div className="ka-field">
            <label className="ka-label" htmlFor={`${uid}-note`}>
              หมายเหตุถึงลูกค้า (ไม่บังคับ)
            </label>
            <textarea
              id={`${uid}-note`}
              className="ka-textarea"
              rows={2}
              maxLength={500}
              value={note}
              disabled={pending}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <div className="ka-so-cc__acts">
            {!blocked && (
              <button
                type="button"
                className={`${BTN} ka-btn--danger`}
                disabled={pending}
                aria-busy={busy === "approve" || undefined}
                onClick={() => setConfirming(true)}
              >
                อนุมัติยกเลิก
              </button>
            )}
            <button
              type="button"
              className={BTN}
              disabled={pending}
              aria-busy={busy === "reject" || undefined}
              onClick={() => decide("reject")}
            >
              ปฏิเสธคำขอ
            </button>
          </div>
          {actionError}
        </div>
      </div>
    );
  } else if (current?.status === "approved") {
    const amount = current.refundAmount ?? 0;
    // TASK-0373 R5 (D21): a job the approval left running (TASK-0217 D3)
    // still holds its material until staff close or cancel it. Said for as
    // long as the job is open now, whatever the refund's state; an API that
    // does not send the job's status keeps the earlier rule.
    const jobOpen =
      current.productionStage === "in_progress" &&
      !!current.jobOrderId &&
      (current.jobOrderStatus === undefined ||
        current.jobOrderStatus === "in_progress");
    const jobOpenLine = jobOpen && (
      <p className="text-sm text-[var(--warning)]">
        งานผลิต {current.jobOrderCode ?? ""} ยังเปิดอยู่และถือยอดจองวัตถุดิบ{" "}
        <Link
          className="underline"
          href={`/admin/job-orders?jobId=${encodeURIComponent(current.jobOrderId ?? "")}`}
        >
          ไปปิดงานหรือยกเลิกที่หน้างานผลิต
        </Link>
      </p>
    );
    head = heading(
      "การยกเลิกคำขอ",
      <>
        <StatusBadge tone="danger">ยกเลิกแล้ว</StatusBadge>
        {current.refundDue && (
          <StatusBadge tone="warning">รอโอนคืน</StatusBadge>
        )}
        {current.refund && (
          <StatusBadge tone="success">โอนคืนแล้ว</StatusBadge>
        )}
      </>,
      "รอบันทึกการโอนคืนให้ลูกค้า",
    );
    content = (
      <>
        {current.refundDue ? (
          // ก5: the transfer is still owed.
          <>
            <p className={AMOUNT}>โอนคืน {baht(amount)} บาท</p>
            <p className="break-words tabular-nums">
              {current.refundAccount ? (
                <>เข้าบัญชี {accountText(current.refundAccount)}</>
              ) : (
                "คำขอนี้ไม่มีบัญชีรับเงินคืน"
              )}
            </p>
            {canRefund ? (
              <form
                className="space-y-4 border-t border-[var(--border)] pt-4"
                noValidate
                onSubmit={submitRefund}
              >
                <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
                  {field(
                    "reference",
                    "เลขอ้างอิงการโอน",
                    refundShown.reference,
                    (props) => (
                      <input
                        {...props}
                        className="ka-input"
                        placeholder="เลขอ้างอิงจากสลิป"
                        maxLength={120}
                        autoComplete="off"
                        required
                        value={transfer.reference}
                        disabled={pending}
                        onChange={(e) =>
                          setTransfer({ ...transfer, reference: e.target.value })
                        }
                      />
                    ),
                  )}
                  {field("date", "วันที่โอน", refundShown.date, (props) => (
                    <DateField
                      {...props}
                      label="วันที่โอน"
                      // The API takes a day from the approval up to today.
                      max={todayLocalIso()}
                      required
                      presets={RECORD_DATE_PRESETS}
                      value={transfer.date}
                      disabled={pending}
                      onChange={(value) =>
                        setTransfer({ ...transfer, date: value })
                      }
                    />
                  ))}
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    className={`${BTN} ka-btn--primary`}
                    disabled={pending}
                    aria-busy={busy === "refund" || undefined}
                  >
                    บันทึกการโอนคืน {baht(amount)} บาท
                  </button>
                </div>
                {actionError}
                <p className={MUTED}>
                  บันทึกแล้วระบบออกใบเสร็จคืนเงิน (ยอดติดลบ) ให้ใบขายนี้
                  บันทึกซ้ำด้วยเลขอ้างอิงเดิมไม่ออกใบซ้ำ
                </p>
              </form>
            ) : (
              <p className={MUTED}>
                ต้องมีสิทธิ์ยกเลิกในเมนูใบสั่งขาย
                และสิทธิ์เพิ่มในเมนูใบเสร็จรับเงิน จึงจะบันทึกการโอนคืนได้
              </p>
            )}
          </>
        ) : current.refund ? (
          // ก6: the money went back.
          <p className="break-words">
            โอนคืน {baht(amount)} บาท เมื่อ{" "}
            {formatThaiDate(current.refund.transferredAt)} · อ้างอิง{" "}
            {current.refund.reference}
            {canSeeReceipts && (
              <>
                {" · "}
                <Link className="underline" href="/admin/payment-receipts">
                  ดูใบเสร็จคืนเงิน
                </Link>
              </>
            )}
          </p>
        ) : (
          <p>ไม่มียอดที่ต้องคืน</p>
        )}
        {jobOpenLine}
      </>
    );
  } else if (formOpen && view.canRequest && !requestInDialog) {
    // ก2: the customer asked on LINE; staff file it for them.
    head = heading("บันทึกคำขอยกเลิกแทนลูกค้า");
    formShown = true;
  } else if (latest?.status === "rejected") {
    // ก6: the last request was turned down; another may be filed.
    head = heading(
      "การยกเลิกคำขอ",
      <StatusBadge>ปฏิเสธคำขอแล้ว</StatusBadge>,
    );
    content = (
      <>
        <p className="break-words">
          ปฏิเสธเมื่อ{" "}
          {latest.decidedAt ? formatThaiDate(latest.decidedAt) : "-"}
          {latest.decisionNote ? ` · หมายเหตุ: ${latest.decisionNote}` : ""}
        </p>
        {preview?.blocked === "produced" && produced}
        {view.canRequest && openForm}
        {view.canRequest && requestInDialog && (
          <p className={MUTED}>บันทึกคำขอแทนลูกค้าได้จากเมนู ⋯ ด้านบน</p>
        )}
      </>
    );
  } else if (view.canRequest) {
    // ก1: nothing asked yet; what cancelling now would return.
    head = heading("การยกเลิกคำขอ");
    content = (
      <>
        {late ? (
          <p>
            {LATE_LABEL[late]} ถ้ายกเลิกคืนเต็ม{" "}
            <strong className="whitespace-nowrap">{baht(refundNow)} บาท</strong>
          </p>
        ) : paid > 0 ? (
          <p>
            ยกเลิกตอนนี้ร้านคืนเงิน <strong>{baht(refundNow)} บาท</strong> (
            {started
              ? `50% ของยอดที่รับชำระ ${baht(paid)} บาท เพราะเริ่มผลิตแล้ว`
              : "เต็มจำนวนที่รับชำระ เพราะยังไม่เริ่มผลิต"}
            )
          </p>
        ) : (
          <p>ยังไม่ได้รับชำระ ยกเลิกตอนนี้ไม่มียอดที่ต้องคืน</p>
        )}
        {!late && (
          <p className={MUTED}>
            เริ่มผลิตแล้วคืน 50% ของยอดที่รับชำระ ผลิตเสร็จแล้วยกเลิกไม่ได้
            เว้นแต่ร้านช้า
          </p>
        )}
        {openForm}
        {requestInDialog && (
          <p className={MUTED}>บันทึกคำขอแทนลูกค้าได้จากเมนู ⋯ ด้านบน</p>
        )}
      </>
    );
  } else {
    head = heading("การยกเลิกคำขอ");
    content = produced;
  }

  // ก2: the request form, in place of the block or in a dialog (TASK-0383 Q2).
  const requestForm = (formShown ||
    (requestInDialog && !!view?.canRequest && formOpen)) && (
    <form className="space-y-4" noValidate onSubmit={submitRequest}>
      {!requestInDialog && head}
      {field(
        "reason",
        "เหตุผลที่ลูกค้าขอยกเลิก",
        requestShown.reason,
        (props) => (
          <textarea
            {...props}
            className="ka-textarea"
            rows={3}
            maxLength={500}
            required
            autoFocus
            value={reason}
            disabled={pending}
            onChange={(e) => setReason(e.target.value)}
          />
        ),
      )}
      {needAccount && (
        <>
          <p className={MUTED}>
            บัญชีรับเงินคืนของลูกค้า (ต้องระบุเมื่อรับชำระแล้ว)
          </p>
          <div className="grid gap-4 [grid-template-columns:repeat(auto-fit,minmax(200px,1fr))]">
            {(
              [
                ["name", "ชื่อบัญชี", 120],
                ["bank", "ธนาคาร / พร้อมเพย์", 120],
                ["number", "เลขที่บัญชี", 40],
              ] as const
            ).map(([key, label, max]) => (
              <div key={key} className="min-w-0">
                {field(key, label, requestShown[key], (props) => (
                  <input
                    {...props}
                    className="ka-input"
                    maxLength={max}
                    autoComplete="off"
                    required
                    value={account[key]}
                    disabled={pending}
                    onChange={(e) =>
                      setAccount({ ...account, [key]: e.target.value })
                    }
                  />
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className={`${BTN} ka-btn--primary`}
          disabled={pending}
          aria-busy={busy === "request" || undefined}
        >
          บันทึกคำขอยกเลิก
        </button>
        <button
          type="button"
          className={BTN}
          disabled={pending}
          onClick={closeForm}
        >
          ไม่บันทึก
        </button>
      </div>
      {actionError}
      <p className={MUTED}>
        บันทึกแล้วคำขอยังไม่ถูกยกเลิก ต้องอนุมัติในขั้นถัดไป ระหว่างรอ
        ระบบไม่ให้รับชำระ สร้างงานผลิต หรือส่งเข้าหน้าจัดส่ง
      </p>
    </form>
  );
  const inlineForm = !requestInDialog && requestForm;

  // ก4: what approving does, by where production stands right now.
  const dialogs = (
    <>
      {requestInDialog && (
        <Modal
          isOpen={!!requestForm}
          onClose={() => {
            if (!pending) closeForm();
          }}
          title={`บันทึกคำขอยกเลิกแทนลูกค้า ${data?.code ?? ""}`}
          description="บันทึกตามที่ลูกค้าแจ้งทาง LINE ระบบคำนวณยอดคืนให้เอง"
          size="standard"
          guardUnsaved={!pending}
          closeOnBackdrop={!pending}
          closeOnEscape={!pending}
        >
          {paid > 0 && (
            <p className="mb-4">
              ยกเลิกตอนนี้ร้านคืนเงิน <strong>{baht(refundNow)} บาท</strong>
            </p>
          )}
          {requestForm}
        </Modal>
      )}
      <ConfirmDialog
        isOpen={confirming}
        title={`อนุมัติยกเลิก ${data?.code ?? ""}?`}
        description=""
        message="ใบสั่งขายถูกยกเลิกทันที ย้อนกลับไม่ได้"
        confirmLabel="อนุมัติยกเลิก"
        cancelLabel="กลับไปตรวจ"
        onConfirm={() => decide("approve")}
        onCancel={() => setConfirming(false)}
      >
        <ul className="mt-3 list-disc space-y-1 pl-5">
          <li>
            {refundNow > 0 ? (
              <>
                โอนคืน{" "}
                <strong className="whitespace-nowrap">
                  {baht(refundNow)} บาท
                </strong>{" "}
                แล้วมาบันทึกที่นี่
              </>
            ) : (
              "ไม่มียอดคืน"
            )}
          </li>
          {started ? (
            <li>ต้องไปปิดงานที่เมนูผลิตสินค้า</li>
          ) : made ? (
            <li>วัตถุดิบที่ใช้ไปแล้วไม่คืนสต็อก</li>
          ) : (
            data?.jobOrderId && (
              <li>งานผลิตถูกยกเลิกและคืนยอดจองวัตถุดิบ</li>
            )
          )}
        </ul>
      </ConfirmDialog>
    </>
  );
  const failure = loadError && (
    <div role="alert" className="space-y-2">
      <p className="text-[var(--danger)]">{loadError}</p>
      <button
        type="button"
        className={BTN}
        onClick={() => {
          setLoadError("");
          setReload((n) => n + 1);
        }}
      >
        โหลดใหม่
      </button>
    </div>
  );

  if (inSlot && actionSlot) {
    return (
      <>
        {createPortal(
          <section
            className="ka-so-card ka-so-act ka-so-noprint"
            aria-labelledby={headingId}
          >
            {head}
            <div className="ka-so-act__body">
              {content}
              {/* A failed reload keeps the last card; it still says so and offers another try (review F9). */}
              {failure}
            </div>
          </section>,
          actionSlot,
        )}
        {dialogs}
      </>
    );
  }
  return (
    <section
      className="relative space-y-4 border-t border-[var(--border)] pt-5"
      aria-labelledby={headingId}
    >
      {inlineForm || (
        <>
          {head}
          {content}
        </>
      )}
      {failure}
      {dialogs}
    </section>
  );
}
