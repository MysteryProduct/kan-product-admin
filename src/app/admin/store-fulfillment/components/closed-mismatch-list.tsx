import type { ReactNode } from 'react';
import { formatThaiDateTime } from '@/lib/date-format';
import type { StoreAmountMismatch } from '@/types/store-fulfillment';
import { formatBaht } from '../lib/sf-display';
import SfIcon from './sf-icon';

const scopeText = (row: StoreAmountMismatch) => (row.scope === 'order' ? 'ยอดคำสั่งซื้อ' : 'ค่าจัดส่ง');
const held = (row: StoreAmountMismatch) => {
  const amount = row.closed?.amount ?? null;
  return amount === null ? 'ดูใน Omise' : formatBaht(amount);
};
const closer = (row: StoreAmountMismatch) => row.closed?.by ?? 'ไม่ทราบชื่อ';

/** TASK-0498: money staff closed without returning it, latest first; the shop still holds it. */
export default function ClosedMismatchList({
  rows,
  codeLink,
  refundButton,
  canEdit,
}: {
  rows: StoreAmountMismatch[];
  codeLink: (row: StoreAmountMismatch) => ReactNode;
  refundButton: (row: StoreAmountMismatch, full?: boolean) => ReactNode;
  canEdit: boolean;
}) {
  if (rows.length === 0) {
    return (
      <div className="ka-sf-empty">
        <span className="ka-sf-empty__icon">
          <SfIcon name="check" />
        </span>
        <h3>ไม่มีรายการที่ปิดโดยไม่คืนเงิน</h3>
      </div>
    );
  }
  return (
    <>
      <table className="ka-sf-hc-table">
        <thead>
          <tr>
            <th scope="col">คำสั่งซื้อ / จ่ายเมื่อ</th>
            <th scope="col">ชำระ</th>
            <th scope="col" className="ka-sf-hc-num">
              ยังไม่คืน (บาท)
            </th>
            <th scope="col">เหตุผลที่ปิด</th>
            <th scope="col">ปิดโดย</th>
            {canEdit && (
              <th scope="col" className="ka-sf-hc-num">
                ทำรายการ
              </th>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.attemptId}>
              <td>
                {codeLink(row)}
                <span className="ka-sf-cap ka-sf-hc-when">
                  <span>{formatThaiDateTime(row.createdAt)}</span>
                </span>
              </td>
              <td className="ka-sf-hc-scope">{scopeText(row)}</td>
              <td className="ka-sf-hc-num ka-sf-num">{held(row).replace('฿', '')}</td>
              <td>
                <span className="ka-sf-hc-why">{row.closed?.reason}</span>
              </td>
              <td>
                <span>{closer(row)}</span>
                <span className="ka-sf-cap ka-sf-hc-when">
                  <span>{row.closed && formatThaiDateTime(row.closed.at)}</span>
                </span>
              </td>
              {canEdit && <td className="ka-sf-hc-num">{refundButton(row)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="ka-sf-hc-cards">
        {rows.map((row) => (
          <li key={row.attemptId} className="ka-sf-rowcard">
            <div className="ka-sf-row ka-sf-row--between">
              {codeLink(row)}
              <span className="ka-sf-num font-semibold">{held(row)}</span>
            </div>
            <div>
              <p className="ka-sf-hc-why">{row.closed?.reason}</p>
              <p className="ka-sf-cap">
                {scopeText(row)} · จ่าย {formatThaiDateTime(row.createdAt)}
              </p>
              <p className="ka-sf-cap">
                ปิดโดย {closer(row)} · {row.closed && formatThaiDateTime(row.closed.at)}
              </p>
            </div>
            {refundButton(row, true)}
          </li>
        ))}
      </ul>
    </>
  );
}
