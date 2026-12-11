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
import type { SaleOrder } from "@/types/sale-order";
import {
  beforeVat,
  formatBaht,
  formatMoney,
  lineTotal,
  orderLines,
  payable,
  statusLabel,
  statusTone,
  typeLabel,
  variantText,
  vatAmount,
} from "../lib/so-display";

/*
 * TASK-0411: the sale order's A4 sheet, boards Doc-SO-1 / Doc-SO-2 (canvas Kicp3N9HMnAANn1Y3ShCav,
 * page "เอกสาร A4"). Every value comes from what the detail page already shows; no carried rows (Q4).
 */

const COLUMNS: PrintColumn[] = [
  { label: "#", width: 28 },
  { label: "สินค้า", wrap: true },
  { label: "จำนวน", width: 76, end: true },
  { label: "คืนแล้ว", width: 64, end: true },
  { label: "ราคา/หน่วย", width: 88, end: true },
  { label: "รวม (บาท)", width: 104, end: true },
];

export interface SalePrintFacts {
  /** "ราคารวม VAT 7%" and so on, as the screen words it. */
  vatText: string;
  /** "รับชำระแล้ว" value as the screen shows it; absent when the screen shows none. */
  received?: string;
  /** "ตัดแล้ว 26 ก.ย. 2569"; absent when the screen shows no stock line. */
  stock?: string;
  /** "สินค้าพร้อมขาย" for an order of ready-to-sell goods, which cuts no stock (TASK-0418). */
  source?: string;
  creator?: string;
  /** Returned pieces, sold pieces and the refunded amount when the order has returns. */
  returns?: { returned: number; sold: number; refunded: number | null };
  /** Set when the order is cancelled: its reason, actor and date ("" when the history has none). */
  cancelled?: string;
}

function stampTone(order: SaleOrder) {
  const tone = statusTone(order.sale_order_status);
  return tone === "success" || tone === "warning" || tone === "danger"
    ? tone
    : "neutral";
}

const count = (value: number) => value.toLocaleString("th-TH");

export default function SaleOrderPrint({
  order,
  facts,
  onReady,
}: {
  order: SaleOrder;
  facts: SalePrintFacts;
  onReady?: () => void;
}) {
  const code = order.sale_order_code ?? order.sale_order_name;
  const lines = orderLines(order);
  const shipping = Number(order.sale_order_shipping_fee) || 0;
  const linesSum = lines.reduce((sum, line) => sum + lineTotal(line), 0);
  const pieces = lines.reduce(
    (sum, line) => sum + Number(line.sale_order_list_qty),
    0,
  );
  const recipient = order.print_recipient;
  const address = order.shipping_address_name?.trim();
  const vatLabel =
    order.vat_type === "include"
      ? `VAT ${Number(order.vat_rate) || 0}% (รวมในราคา)`
      : order.vat_type === "exclude"
        ? `VAT ${Number(order.vat_rate) || 0}%`
        : "VAT";
  const vatValue =
    order.vat_type === "include" || order.vat_type === "exclude"
      ? formatMoney(vatAmount(order))
      : "ไม่คิด";
  const updated =
    order.update_date && order.update_date !== order.create_date
      ? formatThaiDate(order.update_date)
      : null;

  const rows: PrintRow[] = lines.map((line, index) => {
    const returned = Number(line.returned_qty ?? 0);
    const unit = line.productVariant?.productUnit?.product_unit_name;
    const sub = [
      variantText(line),
      returned > 0 ? `คืนแล้ว ${count(returned)}` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      key: line.sale_order_list_id ?? `${index}`,
      cells: [
        index + 1,
        <>
          {line.product_name}
          {sub ? <span className="ka-print-sub">{sub}</span> : null}
        </>,
        `${count(Number(line.sale_order_list_qty))}${unit ? ` ${unit}` : ""}`,
        returned > 0 ? `${count(returned)}${unit ? ` ${unit}` : ""}` : "–",
        formatMoney(Number(line.sale_order_list_price)),
        formatMoney(lineTotal(line)),
      ],
    };
  });

  const factList: [string, string][] = [["รูปแบบ VAT", facts.vatText]];
  if (facts.received) factList.push(["รับชำระแล้ว", facts.received]);
  if (facts.stock) factList.push(["ตัดสต็อก", facts.stock]);
  if (facts.source) factList.push(["ที่มาสินค้า", facts.source]);
  if (facts.creator) factList.push(["ผู้สร้าง", facts.creator]);
  if (updated) factList.push(["แก้ไขล่าสุด", updated]);
  if (order.legacy_code) factList.push(["เลขเดิม", order.legacy_code]);

  const head = (
    <>
      <PrintLetterhead
        shop={order.shop}
        title="ใบสั่งขาย"
        code={code}
        meta={
          order.create_date
            ? [["วันที่สร้าง", formatThaiDate(order.create_date)]]
            : []
        }
      />
      <div className="ka-print-titlerow">
        <p className="ka-print-titlerow__t">{order.sale_order_name}</p>
        <div className="ka-print-chips">
          <PrintStamp tone="neutral">
            {typeLabel(order.sale_order_type)}
          </PrintStamp>
          <PrintStamp tone={stampTone(order)}>
            {statusLabel(order.sale_order_status)}
          </PrintStamp>
        </div>
      </div>
      <div className="ka-print-parties">
        <div className="ka-print-col">
          <PrintGroupHead>ลูกค้า</PrintGroupHead>
          {recipient ? (
            <>
              <p className="ka-print-strong">{recipient.name}</p>
              {recipient.phone ? (
                <p className="ka-print-num">โทร {recipient.phone}</p>
              ) : null}
            </>
          ) : (
            <p>—</p>
          )}
        </div>
        <div className="ka-print-col">
          <PrintGroupHead>ที่อยู่จัดส่ง</PrintGroupHead>
          <p className="ka-print-pre">{address || "—"}</p>
        </div>
        <dl className="ka-print-kv">
          {factList.map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      {facts.cancelled !== undefined ? (
        <p className="ka-print-banner ka-print-banner--danger">
          ใบสั่งขายนี้ถูกยกเลิก
          {facts.cancelled ? ` · ${facts.cancelled}` : ""}
        </p>
      ) : null}
      {facts.returns ? (
        <p className="ka-print-banner ka-print-banner--warning">
          {order.sale_order_status === "returned"
            ? "คืนสินค้าทั้งหมดแล้ว"
            : "คืนสินค้าบางส่วนแล้ว"}{" "}
          · คืน {count(facts.returns.returned)} จาก {count(facts.returns.sold)}{" "}
          ชิ้น
          {facts.returns.refunded ? (
            <>
              {" "}
              · คืนเงิน{" "}
              <span className="ka-print-num">
                {formatBaht(facts.returns.refunded)}
              </span>
            </>
          ) : null}
        </p>
      ) : null}
    </>
  );

  const totals: [string, string][] = [];
  if (shipping > 0) {
    totals.push(["ยอดสินค้า", formatMoney(linesSum)]);
    totals.push(["ค่าจัดส่ง (รวมในราคาแล้ว)", formatMoney(shipping)]);
  }
  totals.push(["ยอดก่อน VAT", formatMoney(beforeVat(order))]);
  totals.push([vatLabel, vatValue]);
  const detail = order.sale_order_detail?.trim();

  const closing = (
    <>
      <div className="ka-print-split">
        {detail ? (
          <div className="ka-print-col">
            <PrintGroupHead>รายละเอียด</PrintGroupHead>
            <p className="ka-print-pre">{detail}</p>
          </div>
        ) : null}
        <PrintTotals
          items={totals}
          grand={["ยอดสุทธิ (บาท)", formatMoney(payable(order))]}
        />
      </div>
      <PrintAmountWords amount={payable(order)} />
      <div className="ka-print-sig-gap">
        <PrintSignatures labels={["ผู้จัดทำ", "ผู้อนุมัติ"]} />
      </div>
    </>
  );

  const printed = `พิมพ์เมื่อ ${formatThaiDateTime(new Date())} · ใบสั่งขาย ${code}`;
  return (
    <PrintDocument
      title="ใบสั่งขาย"
      code={code}
      head={head}
      columns={COLUMNS}
      rows={rows}
      closing={closing}
      footer={printed}
      footerLast={`${printed} · ${count(lines.length)} รายการ · ${count(pieces)} ชิ้น`}
      onReady={onReady}
    />
  );
}
