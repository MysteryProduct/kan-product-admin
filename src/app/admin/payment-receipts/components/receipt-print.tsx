"use client";

import { formatThaiDate, formatThaiDateTime } from "@/lib/date-format";
import PrintDocument, {
  PrintAmountWords,
  PrintGroupHead,
  PrintLetterhead,
  PrintSignatures,
  PrintStamp,
  PrintTotals,
} from "@/components/print/PrintDocument";
import type { PaymentReceipt } from "@/types/payment-receipt";
import {
  formatBaht,
  formatMoney,
  payable,
  valueKept,
} from "@/app/admin/sale-orders/lib/so-display";
import {
  accountText,
  hasSystemName,
  customerOf,
  netAfter,
  orderOf,
  owedAfter,
  paidBefore,
  receiptKind,
  storeMethod,
} from "../lib/receipt-display";

const ITEM_TEXT: Record<string, string> = {
  full: "รับชำระเต็มจำนวน",
  partial: "รับชำระบางส่วน",
  deposit: "รับชำระมัดจำ",
  online_gateway: "รับชำระผ่านหน้าร้าน",
};

interface ReceiptPrintProps {
  receipt: PaymentReceipt;
  /** Every receipt of the order, so the sheet can say what came before this one (R33). */
  receipts: PaymentReceipt[];
  /** Called once the pages are built, for `?print=1`. */
  onReady?: () => void;
}

/** TASK-0409 R7: the stamp beside the payer; a pending receipt has none. */
function stampOf(receipt: PaymentReceipt, refund: boolean) {
  if (receipt.payment_status === "cancelled")
    return <PrintStamp tone="danger">ยกเลิก</PrintStamp>;
  if (
    receipt.payment_status === "refunded" ||
    (refund && receipt.payment_status === "paid")
  )
    return <PrintStamp tone="neutral">คืนเงินแล้ว</PrintStamp>;
  if (receipt.payment_status === "paid")
    return <PrintStamp tone="success">ชำระแล้ว</PrintStamp>;
  return null;
}

/** The A4 sheet of `Print` (boards Doc-RE-1 and Doc-RE-refund). It takes no room on screen. */
export default function ReceiptPrint({
  receipt,
  receipts,
  onReady,
}: ReceiptPrintProps) {
  const kind = receiptKind(receipt);
  const refund = kind === "refund";
  const orderCode = receipt.saleOrder?.sale_order_code ?? "—";
  const amount = Math.abs(Number(receipt.amount_paid));
  const order = orderOf(receipt);
  // A receipt taken after a return is for what the customer kept, and says so; an earlier one is as it was issued.
  const afterReturn =
    order?.sale_order_status === "partially_returned" && !receipt.before_return;
  const total = !order ? 0 : afterReturn ? valueKept(order) : payable(order);
  const before = paidBefore(receipt, receipts);
  const remaining = owedAfter(receipt, receipts);
  const net = netAfter(receipt, receipts);
  const itemText = refund
    ? "คืนเงินตามใบสั่งขาย"
    : `${ITEM_TEXT[receipt.payment_receipt_type] ?? "รับชำระ"} ตามใบสั่งขาย`;
  const customer = customerOf(receipt);
  const shipName = receipt.saleOrder?.shipping_address_name;
  const stamp = stampOf(receipt, refund);

  const head = (
    <div className="ka-print-closing">
      <PrintLetterhead
        shop={receipt.shop}
        title={refund ? "ใบคืนเงิน" : "ใบเสร็จรับเงิน"}
        subtitle={refund ? "REFUND" : "RECEIPT"}
        code={receipt.payment_receipt_code}
        meta={[
          ["วันที่", formatThaiDate(receipt.payment_date)],
          ["อ้างอิงใบสั่งขาย", orderCode],
        ]}
      />
      <div className="ka-pr-print-party">
        <div className="ka-pr-print-col">
          <PrintGroupHead>{refund ? "คืนเงินให้" : "ได้รับเงินจาก"}</PrintGroupHead>
          <p className="ka-pr-print-strong">{customer}</p>
          {shipName && shipName !== customer ? <p>{shipName}</p> : null}
        </div>
        {stamp}
      </div>
    </div>
  );

  const closing = (
    <>
      {refund ? (
        <PrintTotals
          items={[["ยอดชำระสุทธิหลังคืนเงิน", formatMoney(net)]]}
          grand={["คืนเงินครั้งนี้ (บาท)", formatMoney(amount)]}
        />
      ) : (
        <PrintTotals
          items={[
            ["ชำระก่อนหน้านี้", formatMoney(before)],
            ...(remaining === null
              ? []
              : [
                  ["คงค้างหลังรับชำระ", formatMoney(remaining)] as [
                    string,
                    string,
                  ],
                ]),
          ]}
          grand={["รับชำระครั้งนี้ (บาท)", formatMoney(amount)]}
        />
      )}
      <PrintAmountWords amount={amount} />
      {!refund && (
        <div className="ka-pr-print-pay">
          <PrintGroupHead>ชำระโดย</PrintGroupHead>
          {kind === "store" ? (
            <p>
              {storeMethod(receipt)} · เลขอ้างอิง{" "}
              <span className="ka-print-num">{receipt.gateway_reference}</span>
            </p>
          ) : (
            <p className="ka-pr-print-methods">
              <span className="ka-pr-print-cb">
                <i>{receipt.payment_method === "cash" ? "✓" : ""}</i>เงินสด
              </span>
              <span className="ka-pr-print-cb">
                <i>{receipt.payment_method === "bank" ? "✓" : ""}</i>
                โอนผ่านธนาคาร
              </span>
              {receipt.payment_method === "bank" && (
                <>
                  <span className="ka-print-num">{accountText(receipt)}</span>
                  <span className="ka-print-num">
                    วันที่โอน {formatThaiDate(receipt.payment_date)}
                  </span>
                </>
              )}
            </p>
          )}
        </div>
      )}
      {receipt.payment_receipt_remark && (
        <div className="ka-pr-print-col">
          <PrintGroupHead>หมายเหตุ</PrintGroupHead>
          <p className="ka-pr-print-note">{receipt.payment_receipt_remark}</p>
        </div>
      )}
    </>
  );

  return (
    <PrintDocument
      title={refund ? "ใบคืนเงิน" : "ใบเสร็จรับเงิน"}
      code={receipt.payment_receipt_code}
      head={head}
      columns={[
        { label: "#", width: 28 },
        { label: "รายการ", wrap: true },
        { label: "จำนวนเงิน (บาท)", width: 150, end: true },
      ]}
      rows={[
        {
          key: receipt.payment_receipt_id,
          cells: [
            <span key="n" className="ka-print-num">
              1
            </span>,
            <>
              {itemText} {orderCode}
              <span className="ka-print-sub">
                {hasSystemName(receipt)
                  ? ""
                  : `${receipt.saleOrder?.sale_order_name} · `}
                ยอดใบสั่งขาย{afterReturn ? "หลังคืนสินค้า" : ""}{" "}
                {formatBaht(total)}
              </span>
            </>,
            formatMoney(amount),
          ],
        },
      ]}
      closing={closing}
      bottom={
        <PrintSignatures
          labels={refund ? ["ผู้จ่ายเงิน", "ผู้รับเงิน"] : ["ผู้รับเงิน", "ผู้จ่ายเงิน"]}
        />
      }
      footer={`เอกสารนี้ไม่ใช่ใบกำกับภาษี · พิมพ์เมื่อ ${formatThaiDateTime(new Date())}`}
      onReady={onReady}
    />
  );
}
