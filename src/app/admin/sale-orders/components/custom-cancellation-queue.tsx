"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import axios from "@/lib/axios";
import { usePermissions } from "@/hooks/usePermissions";
import StatusBadge from "@/components/StatusBadge";
import type { CustomCancellationQueue } from "@/types/custom-cancellation";
import { formatBaht } from "../lib/so-display";

const SHOWN = 5;
// "ดูทั้งหมด" opens the whole queue in the card, up to this many rows (TASK-0384 Q2).
const MOST = 50;

export const CANCEL_ICON =
  "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9 9l6 6M15 9l-6 6";
export const FOLD_CHEVRON = "m19.5 8.25-7.5 7.5-7.5-7.5";

interface Props {
  refreshKey?: number;
  /** Phones only: the card is a fold row, closed until opened here or from the summary card. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** How many requests wait, 0 while the card is not drawn; the page's summary card counts them. */
  onTotal?: (total: number) => void;
}

/**
 * TASK-0217, TASK-0384 R3: Custom cancellation work that waits for staff - a
 * request to decide, or an approved one whose transfer is not recorded - as a
 * card in the list page's "ต้องจัดการ" row. Drawn only when there is some; a
 * failed load leaves the page as if there were none.
 */
export default function CustomCancellationQueueCard({
  refreshKey = 0,
  open = false,
  onOpenChange,
  onTotal,
}: Props) {
  const { can } = usePermissions();
  // The queue carries customers' bank accounts: the API gives it only to
  // someone who may cancel a sale order (owner decision D7). The card never
  // shows an account.
  const canView = can("sale_orders", "reject");
  const [queue, setQueue] = useState<CustomCancellationQueue | null>(null);
  const [expanded, setExpanded] = useState(false);
  const known = queue?.meta?.total ?? 0;
  const limit = expanded ? Math.min(Math.max(known, SHOWN), MOST) : SHOWN;

  useEffect(() => {
    if (!canView) return;
    let active = true;
    axios
      .get<CustomCancellationQueue>("/custom-cancellation", {
        params: { queue: "open", limit },
      })
      .then((response) => {
        if (active) setQueue(response.data);
      })
      .catch(() => {
        if (active) setQueue(null);
      });
    return () => {
      active = false;
    };
  }, [canView, refreshKey, limit]);

  const rows = queue?.data ?? [];
  const total = Math.max(queue?.meta?.total ?? rows.length, rows.length);
  const visible = canView && rows.length > 0;

  useEffect(() => {
    onTotal?.(visible ? total : 0);
  }, [onTotal, visible, total]);

  if (!visible) return null;
  const shown = rows.slice(0, expanded ? MOST : SHOWN);
  const n = total.toLocaleString("th-TH");

  return (
    <section
      id="cancel-queue"
      className="ka-so-card ka-so-wc ka-so-queue"
      data-open={open || undefined}
      aria-labelledby="cancel-queue-title"
    >
      <button
        type="button"
        className="ka-so-tg"
        aria-expanded={open}
        aria-controls="cancel-queue-body"
        onClick={() => onOpenChange?.(!open)}
      >
        <span
          className="ka-so-tone ka-so-tg__ic"
          data-tone="warning"
          aria-hidden="true"
        >
          <svg
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              d={CANCEL_ICON}
            />
          </svg>
        </span>
        <span className="ka-so-tg__t">
          <span className="ka-so-tg__name">คำขอยกเลิก Custom</span>
          <span className="ka-so-cap">รอพิจารณาหรือรอโอนคืนเงิน</span>
        </span>
        <span className="ka-so-pill ka-so-pill--warning">{n}</span>
        <svg
          className="ka-so-tg__chev"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path strokeLinecap="round" strokeLinejoin="round" d={FOLD_CHEVRON} />
        </svg>
      </button>
      <div className="ka-so-chd ka-so-wc__head">
        <h2 id="cancel-queue-title" tabIndex={-1} className="ka-so-h2">
          คำขอยกเลิก Custom ที่ต้องจัดการ
        </h2>
        <span className="ka-so-pill ka-so-pill--warning">{n} รายการ</span>
      </div>
      <div id="cancel-queue-body" className="ka-so-wc__body">
        <ul className="ka-so-q" aria-label="คำขอยกเลิก Custom">
          {shown.map((item) => {
            const href = `/admin/sale-orders/${encodeURIComponent(item.saleOrderId)}`;
            const pending = item.status === "pending";
            const action = pending ? "พิจารณาคำขอ" : "บันทึกการโอนคืน";
            return (
              <li key={item.id}>
                <span className="ka-so-q__ids">
                  <Link className="ka-so-code" href={href}>
                    {item.saleOrderCode}
                  </Link>
                  <span className="ka-so-cap">
                    คำขอ {item.customRequestCode}
                  </span>
                </span>
                <span className="ka-so-q__st">
                  <StatusBadge tone={pending ? "warning" : "info"}>
                    {pending ? "รอพิจารณา" : "อนุมัติแล้ว · รอโอนคืน"}
                  </StatusBadge>
                  {!pending && (
                    <span className="ka-so-q__amt">
                      {formatBaht(item.refundAmount ?? 0)}
                    </span>
                  )}
                </span>
                <span className="ka-so-q__act">
                  <Link
                    className="ka-btn ka-btn--sm"
                    href={href}
                    aria-label={`${action} ${item.saleOrderCode}`}
                  >
                    {action}
                  </Link>
                </span>
              </li>
            );
          })}
        </ul>
        <div className="ka-so-cfoot">
          <span className="ka-so-cap" role="status">
            แสดง {shown.length.toLocaleString("th-TH")} จาก {n} รายการ
            เรียงจากคำขอเก่าสุด
          </span>
          {total > SHOWN && (
            <button
              type="button"
              className="ka-so-link"
              aria-expanded={expanded}
              aria-controls="cancel-queue-body"
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "แสดงน้อยลง" : "ดูทั้งหมด"}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
