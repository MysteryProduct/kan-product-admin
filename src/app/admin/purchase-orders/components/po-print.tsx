"use client";

import { formatThaiDate, formatThaiDateTime } from "@/lib/date-format";
import PrintDocument, {
  PrintAmountWords,
  PrintGroupHead,
  PrintLetterhead,
  PrintSignatures,
  PrintStamp,
  PrintTotals,
  type PrintColumn,
  type PrintRow,
} from "@/components/print/PrintDocument";
import type { BadgeTone } from "@/components/StatusBadge";
import type { PurchaseOrder } from "@/types/purchase-order";
import {
  formatMoney,
  hasBalances,
  lineReceipt,
  lineTotal,
  orderLines,
  orderVatSummary,
  statusLabel,
  statusTone,
  vatTypeText,
} from "../lib/po-display";

/*
 * TASK-0412: the purchase order's A4 sheet, board Doc-PO-1 (canvas Kicp3N9HMnAANn1Y3ShCav, page "เอกสาร A4").
 * The supplier block and the closing parts are shared with the goods-receipt sheet.
 */

type Supplier = PurchaseOrder["supplier"];

export function stampToneOf(tone: BadgeTone) {
  return tone === "success" || tone === "warning" || tone === "danger"
    ? tone
    : "neutral";
}

/** ผู้จำหน่าย: name, address, then tax id · phone · contact; an empty value prints nothing (TASK-0410 Q1). */
export function SupplierBlock({ supplier }: { supplier?: Supplier }) {
  const text = (value?: string | null) => value?.trim() || "";
  const contact = [
    text(supplier?.tax_id) && `เลขผู้เสียภาษี ${text(supplier?.tax_id)}`,
    text(supplier?.supplier_phone) && `โทร ${text(supplier?.supplier_phone)}`,
    text(supplier?.supplier_contact) &&
      `ติดต่อ ${text(supplier?.supplier_contact)}`,
  ].filter(Boolean) as string[];
  const address = text(supplier?.supplier_address);
  return (
    <div className="ka-print-col">
      <PrintGroupHead>ผู้จำหน่าย</PrintGroupHead>
      <p className="ka-print-strong">{text(supplier?.supplier_name) || "—"}</p>
      {address ? <p className="ka-print-pre">{address}</p> : null}
      {contact.length > 0 ? (
        <p>
          {/* Each item stays whole; the line breaks between them (short text never splits). */}
          {contact.map((item, index) => (
            <span key={item}>
              {index > 0 ? " · " : null}
              <span className="ka-print-nowrap">{item}</span>
            </span>
          ))}
        </p>
      ) : null}
    </div>
  );
}

/** A label-value list for the right of the supplier block. */
export function PrintFacts({ items }: { items: [string, string][] }) {
  return (
    <dl className="ka-print-kv">
      {items.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd className="ka-print-pre">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "รายการวัตถุดิบ · 5 รายการ" above the table. */
export function PrintListHead({
  title,
  count,
}: {
  title: string;
  count: number;
}) {
  return (
    <div className="ka-print-listhead">
      <PrintGroupHead>{title}</PrintGroupHead>
      <span className="ka-print-label ka-print-num">
        {count.toLocaleString("th-TH")} รายการ
      </span>
    </div>
  );
}

/** Totals as the screen words them, the words row and the signatures under it. */
export function PurchaseClosing({
  vatType,
  vatRate,
  summary,
  signatures,
}: {
  vatType?: string;
  vatRate: number;
  summary: { subtotal: number; vatAmount: number; total: number };
  signatures: string[];
}) {
  const vatLabel =
    vatType === "include"
      ? `VAT ${vatRate}% (รวมในราคาแล้ว)`
      : vatType === "exclude"
        ? `VAT ${vatRate}%`
        : "VAT";
  const vatValue =
    vatType === "include" || vatType === "exclude"
      ? formatMoney(summary.vatAmount)
      : "ไม่คิด";
  return (
    <>
      <PrintTotals
        items={[
          ["ยอดก่อน VAT", formatMoney(summary.subtotal)],
          [vatLabel, vatValue],
        ]}
        grand={["ยอดรวมทั้งสิ้น (บาท)", formatMoney(summary.total)]}
      />
      <PrintAmountWords amount={summary.total} />
      <div className="ka-print-sig-gap">
        <PrintSignatures labels={signatures} />
      </div>
    </>
  );
}

const COLUMNS: PrintColumn[] = [
  { label: "#", width: 28 },
  { label: "วัตถุดิบ", wrap: true },
  { label: "จำนวน", width: 64, end: true },
  { label: "หน่วย", width: 56 },
  { label: "ราคา/หน่วย", width: 88, end: true },
  { label: "รับแล้ว", width: 80, end: true },
  { label: "รวม (บาท)", width: 104, end: true },
];

export default function PurchaseOrderPrint({
  order,
  vatRate,
  cancelled,
  onReady,
}: {
  order: PurchaseOrder;
  vatRate: number;
  /** Set when the order is cancelled: reason, actor and date ("" when the history has none). */
  cancelled?: string;
  onReady?: () => void;
}) {
  const code = order.purchase_order_code;
  const status = order.purchase_order_status;
  const lines = orderLines(order);
  const vat = orderVatSummary(order, vatRate);
  // The screen's own rule: what came in is known once the order was approved and every line carries its balance.
  const receiving =
    (status === "active" || status === "partial" || status === "completed") &&
    hasBalances(lines);

  const rows: PrintRow[] = lines.map((line, index) => {
    const unit = line.productUnit?.product_unit_name ?? "";
    const got = receiving ? lineReceipt(line) : null;
    return {
      key: String(line.purchase_order_list_id ?? index),
      cells: [
        index + 1,
        line.material?.material_name ?? "-",
        Number(line.purchase_order_list_qty).toLocaleString("th-TH"),
        unit || "-",
        formatMoney(Number(line.purchase_order_list_price)),
        got ? got.text : "–",
        formatMoney(lineTotal(line)),
      ],
    };
  });

  const meta: [string, string][] = [
    ["วันที่สั่ง", formatThaiDate(order.purchase_date)],
  ];
  if (order.legacy_code) meta.push(["เลขเดิม", order.legacy_code]);
  const facts: [string, string][] = [
    ["รูปแบบ VAT", vatTypeText(order.vat_type, vatRate)],
    ["ยอดรวมทั้งสิ้น", formatMoney(vat.total)],
  ];
  const detail = order.purchase_order_detail?.trim();
  if (detail) facts.push(["รายละเอียด", detail]);

  const head = (
    <>
      <PrintLetterhead
        shop={order.shop}
        title="ใบสั่งซื้อ"
        code={code}
        meta={meta}
      />
      <div className="ka-print-titlerow">
        <p className="ka-print-titlerow__t">{order.purchase_order_name}</p>
        <div className="ka-print-chips">
          <PrintStamp tone={stampToneOf(statusTone(status))}>
            {statusLabel(status)}
          </PrintStamp>
        </div>
      </div>
      <div className="ka-print-parties ka-print-parties--2">
        <SupplierBlock supplier={order.supplier} />
        <PrintFacts items={facts} />
      </div>
      {cancelled !== undefined ? (
        <p className="ka-print-banner ka-print-banner--danger">
          ใบสั่งซื้อนี้ถูกยกเลิก{cancelled ? ` · ${cancelled}` : ""}
        </p>
      ) : null}
      <PrintListHead title="รายการวัตถุดิบ" count={lines.length} />
    </>
  );

  return (
    <PrintDocument
      title="ใบสั่งซื้อ"
      code={code}
      head={head}
      columns={COLUMNS}
      rows={rows}
      closing={
        <PurchaseClosing
          vatType={order.vat_type}
          vatRate={vatRate}
          summary={vat}
          signatures={["ผู้สั่งซื้อ", "ผู้อนุมัติ"]}
        />
      }
      footer={`พิมพ์เมื่อ ${formatThaiDateTime(new Date())} · ใบสั่งซื้อ ${code}`}
      onReady={onReady}
    />
  );
}
