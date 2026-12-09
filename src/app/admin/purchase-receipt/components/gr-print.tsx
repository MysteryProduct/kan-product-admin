"use client";

import { formatThaiDate, formatThaiDateTime } from "@/lib/date-format";
import PrintDocument, {
  PrintLetterhead,
  PrintStamp,
  type PrintColumn,
  type PrintRow,
} from "@/components/print/PrintDocument";
import type { PurchaseOrder } from "@/types/purchase-order";
import { formatMoney } from "../../purchase-orders/lib/po-display";
import {
  PrintFacts,
  PrintListHead,
  PurchaseClosing,
  SupplierBlock,
  stampToneOf,
} from "../../purchase-orders/components/po-print";
import {
  Receipt,
  receiptLines,
  receiptLineTotal,
  receiptStatusLabel,
  receiptStatusTone,
  receiptVatRate,
  receiptVatSummary,
  stockEffect,
  vatTypeText,
} from "../lib/pr-display";

/*
 * TASK-0412: the goods receipt's A4 sheet, board Doc-GR-1 (canvas Kicp3N9HMnAANn1Y3ShCav, page "เอกสาร A4").
 */

const COLUMNS: PrintColumn[] = [
  { label: "#", width: 28 },
  { label: "วัตถุดิบ", wrap: true },
  { label: "จำนวนรับ", width: 72, end: true },
  { label: "หน่วย", width: 52 },
  { label: "ราคา/หน่วย", width: 80, end: true },
  { label: "รวม (บาท)", width: 96, end: true },
  { label: "ผลต่อสต็อก", width: 120 },
];

export default function GoodsReceiptPrint({
  receipt,
  order,
  settingsRate,
  title,
  approval,
  cancelled,
  onReady,
}: {
  receipt: Receipt;
  order: PurchaseOrder | null;
  settingsRate: number;
  /** The screen's heading for the receipt. */
  title: string;
  /** "8 ต.ค. 2569 โดย …" when the receipt is approved. */
  approval?: string;
  /** Set when the receipt is cancelled: reason, actor and date ("" when the history has none). */
  cancelled?: string;
  onReady?: () => void;
}) {
  const code = receipt.purchase_receipt_code ?? "";
  const status = receipt.purchase_receipt_status;
  const lines = receiptLines(receipt);
  const vatRate = receiptVatRate(receipt, settingsRate);
  const vat = receiptVatSummary(receipt, settingsRate);
  const poCode =
    receipt.purchaseOrder?.purchase_order_code ??
    order?.purchase_order_code ??
    "";

  const rows: PrintRow[] = lines.map((line, index) => {
    const unit = line.productUnit?.product_unit_name ?? "";
    const qty = Number(line.purchase_receipt_list_qty);
    return {
      key: String(line.purchase_receipt_list_id ?? index),
      cells: [
        index + 1,
        line.material?.material_name ??
          line.purchaseOrderList?.material?.material_name ??
          "-",
        qty.toLocaleString("th-TH"),
        unit || "-",
        formatMoney(Number(line.purchase_receipt_list_price)),
        formatMoney(receiptLineTotal(line)),
        stockEffect(status, qty, unit).text,
      ],
    };
  });

  const meta: [string, string][] = [
    ["วันที่รับ", formatThaiDate(receipt.entry_date)],
  ];
  if (poCode) meta.push(["อ้างอิงใบสั่งซื้อ", poCode]);
  if (receipt.legacy_code) meta.push(["เลขเดิม", receipt.legacy_code]);
  const facts: [string, string][] = [
    ["รูปแบบ VAT", vatTypeText(receipt.vat_type, vatRate)],
    ["ยอดรวมทั้งสิ้น", formatMoney(vat.total)],
  ];
  if (approval) facts.push(["อนุมัติเมื่อ", approval]);
  const note = receipt.purchase_receipt_detail?.trim();
  if (note) facts.push(["หมายเหตุ", note]);

  const head = (
    <>
      <PrintLetterhead
        shop={receipt.shop}
        title="ใบรับสินค้า"
        code={code}
        meta={meta}
      />
      <div className="ka-print-titlerow">
        <p className="ka-print-titlerow__t">{title}</p>
        <div className="ka-print-chips">
          <PrintStamp tone={stampToneOf(receiptStatusTone(status))}>
            {receiptStatusLabel(status)}
          </PrintStamp>
        </div>
      </div>
      <div className="ka-print-parties ka-print-parties--2">
        <SupplierBlock supplier={receipt.supplier ?? order?.supplier} />
        <PrintFacts items={facts} />
      </div>
      {cancelled !== undefined ? (
        <p className="ka-print-banner ka-print-banner--danger">
          ใบรับสินค้านี้ถูกยกเลิก{cancelled ? ` · ${cancelled}` : ""}
        </p>
      ) : null}
      <PrintListHead title="รายการที่รับ" count={lines.length} />
    </>
  );

  return (
    <PrintDocument
      title="ใบรับสินค้า"
      code={code}
      head={head}
      columns={COLUMNS}
      rows={rows}
      closing={
        <PurchaseClosing
          vatType={receipt.vat_type}
          vatRate={vatRate}
          summary={vat}
          signatures={["ผู้รับสินค้า", "ผู้ตรวจรับ"]}
        />
      }
      footer={`พิมพ์เมื่อ ${formatThaiDateTime(new Date())} · ใบรับสินค้า ${code}`}
      onReady={onReady}
    />
  );
}
