"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import StatusBadge from "@/components/StatusBadge";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsPhone } from "@/hooks/useMediaQuery";
import { STORE_ORDER_STATUS_TONE, STORE_PICKUP_STATUS_TONE } from "@/lib/status-tones";
import { formatThaiDate, formatThaiDateTime } from "@/lib/date-format";
import {
  STORE_CUSTOMER_TYPE_LABELS,
  STORE_ORDER_STATUS_LABELS,
  STORE_PICKUP_STATUS_LABELS,
} from "@/lib/store-order-list";
import { storeOrderSteps, type StoreOrderStep } from "@/lib/store-order-steps";
import { StoreOrderListStatus, StoreOrderWithParcels } from "@/types/store-fulfillment";
import { revealAndFocus } from "../../sale-orders/lib/so-display";
import {
  cancellationPlace,
  currentStepLine,
  deliveryProgress,
  deliveryWorkTitle,
  formatBaht,
  workKind,
  type SfFocusTarget,
} from "../lib/sf-display";
import CreateParcelModal from "./create-parcel-modal";
import ParcelCard from "./parcel-card";
import PickupWork, { PickupFollowUpCards, PickupWindow, usePickupAction } from "./pickup-card";
import CancellationCard from "./cancellation-card";
import LatePaymentCard from "./late-payment-card";
import DeliveryConversionCard from "./delivery-conversion-card";
import TaxInvoiceCard from "./tax-invoice-card";
import ReturnCard from "./return-card";
import SfFold from "./sf-fold";
import SfIcon from "./sf-icon";
import "../store-fulfillment.css";

// The same words as the order list, which keeps them (TASK-0088).
export const statusLabels: Record<string, string> = STORE_ORDER_STATUS_LABELS;

interface StoreOrderFulfillmentProps {
  order: StoreOrderWithParcels;
  /** Something about the order changed (parcel saved, cancellation decided, ...); reload it. */
  onChanged: () => void;
  /** Inside the Dashboard's modal, whose title is the page's heading. */
  embedded?: boolean;
}

/** One fact of the header card; `wide` takes the whole row. */
function Fact({ label, wide, children, strong }: { label: string; wide?: boolean; strong?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? "ka-sf-d-wide" : undefined}>
      <dt>{label}</dt>
      <dd className={strong ? "ka-sf-d-strong" : undefined}>{children}</dd>
    </div>
  );
}

/** The order's steps as three bars (R3); `brief` drops the line under each, as on a phone. */
function StepBars({ steps, brief = false }: { steps: StoreOrderStep[]; brief?: boolean }) {
  return (
    <ol className="ka-sf-d-steps" aria-label="ขั้นตอนคำสั่งซื้อ">
      {steps.map((step) => {
        const current = step.state === "now" || step.state === "warn";
        return (
          <li key={step.label} className={`ka-sf-d-step ka-sf-d-step--${step.state}`} aria-current={current ? "step" : undefined}>
            <span className="ka-sf-d-step__bar" aria-hidden="true" />
            <span className="ka-sf-d-step__label">{step.label}</span>
            {!brief && step.state !== "idle" && <span className="ka-sf-cap">{step.sub}</span>}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The fulfillment view of one store order: where it stands, items, parcels,
 * pickup, cancellation, returns, tax invoice and delivery conversion. Shared by
 * the fulfillment page and the dashboard's store-order modal so both show and
 * change the same thing. TASK-0388: one column - the header, the one thing to
 * do next, items, parcels, then the rest in a row of equal cards.
 */
export default function StoreOrderFulfillment({
  order,
  onChanged,
  embedded = false,
}: StoreOrderFulfillmentProps) {
  const { can } = usePermissions();
  const canAdd = can("store_fulfillment", "add");
  const canEdit = can("store_fulfillment", "edit");
  const canViewSaleOrder = can("sale_orders", "view");
  const phone = useIsPhone();
  const reasonId = useId();
  const [showCreateParcel, setShowCreateParcel] = useState(false);

  // R11: after a save the order is read again; focus then lands on the card that shows the result.
  const headerHeading = useRef<HTMLHeadingElement>(null);
  const cancellationHeading = useRef<HTMLHeadingElement>(null);
  const parcelsHeading = useRef<HTMLHeadingElement>(null);
  const focusNext = useRef<SfFocusTarget | null>(null);
  function saved(target: SfFocusTarget) {
    focusNext.current = target;
    onChanged();
  }
  useEffect(() => {
    const target = focusNext.current;
    if (!target) return;
    focusNext.current = null;
    const heading = {
      header: headerHeading,
      cancellation: cancellationHeading,
      parcels: parcelsHeading,
    }[target].current;
    revealAndFocus(heading ?? headerHeading.current);
  }, [order]);

  const pickupAction = usePickupAction((form) =>
    form === "ready" || form === "handover" ? saved("header") : onChanged(),
  );

  const isDelivery = order.fulfillmentMethod === "delivery";
  const isPickup = order.fulfillmentMethod === "pickup";
  const paid = order.status === "paid";
  const work = workKind(order, { canAdd, canEdit });
  const cancellation = order.cancellation;
  const cancellationAt = cancellationPlace(cancellation);
  // A pending or approved cancellation holds fulfillment, so the API would
  // refuse a new parcel anyway; the button is hidden rather than left to fail.
  const cancellationHolds = cancellation?.status === "pending" || cancellation?.status === "approved";
  // TASK-0459: a Custom order's is filed on its request and holds the parcels the same way.
  const customPending = order.custom?.cancellationStatus === "pending";
  const customHoldId = `${reasonId}-custom-hold`;
  // TASK-0373 D20: a Custom order taken back with a full refund is not sent
  // again; the API refuses a new parcel, so the button gives way to why.
  const customReturned = !!order.custom && !!order.returns?.custom?.returned;
  // While its cancellation waits the button stays, disabled, and points at the notice that says why.
  const canCreateParcel = canAdd && paid && isDelivery && !cancellationHolds && !customReturned;
  // TASK-0037: no cash on delivery, so the API refuses a parcel while
  // shipping is still owed; staff are told why instead of meeting the error.
  const unpaidShipping = order.shippingCharges.find(
    (charge) => charge.status === "awaiting_payment" || charge.status === "pending_review",
  );

  const progress = deliveryProgress(order);
  const hasRemaining = progress.remaining > 0;
  const steps = storeOrderSteps(order);
  // Recorded but not sent: staff cancel it before the order's cancellation can be approved.
  const preparedParcel = order.parcels.some((parcel) => parcel.status === "preparing" || parcel.status === "held");
  // What cancels a late shop's Custom order (TASK-0459) ends once goods were sent, even if they came back.
  const sentOnce =
    order.pickup?.status === "picked_up" ||
    order.parcels.some((parcel) => parcel.status === "shipped" || parcel.status === "returned");
  const customTerms = [
    "งานสั่งผลิต",
    paid && !sentOnce && "ยกเลิกได้ถ้าร้านช้า",
    order.status !== "cancelled" && "รับคืนถ้าชำรุดหรือไม่ตรงแบบ",
  ]
    .filter(Boolean)
    .join(" · ");
  const liveParcels = order.parcels.filter((parcel) => parcel.status !== "voided");
  const voidedCount = order.parcels.length - liveParcels.length;
  const purchased = progress.purchased;
  const address = order.defaultAddress;
  const pickup = isPickup ? order.pickup : null;

  // D6 ฉ: on a phone the page's back bar carries the code, so the header names the customer.
  const nameFirst = phone && !embedded;
  const Heading = embedded ? "h2" : "h1";
  const total = typeof order.total === "number" ? formatBaht(order.total) : "-";
  const orderedAt = order.createdAt ? formatThaiDateTime(order.createdAt) : "-";
  const customerType = (
    <>
      {STORE_CUSTOMER_TYPE_LABELS[order.customerType] ?? "-"}
      {order.customerAccountDeleted && (
        <>
          {" "}
          <StatusBadge>ลบบัญชีแล้ว</StatusBadge>
        </>
      )}
    </>
  );
  const recipient = address?.addressLine1 ? (
    <>
      <b>{address.recipientName ?? "-"}</b> · <span className="ka-sf-num">{address.recipientPhone ?? "-"}</span>
      {nameFirst ? <br /> : " · "}
      {[address.addressLine1, address.addressLine2, address.district, address.province, address.postalCode]
        .filter(Boolean)
        .join(" ")}
    </>
  ) : (
    "-"
  );
  const pickupDates = pickup && (
    <>
      <Fact label="แจ้งพร้อมรับเมื่อ">{pickup.readyAt ? formatThaiDate(pickup.readyAt) : "-"}</Fact>
      <Fact label="ครบกำหนดรับ">{pickup.dueAt ? formatThaiDate(pickup.dueAt) : "-"}</Fact>
      <Fact label="เก็บสินค้าถึง">{pickup.holdUntil ? formatThaiDate(pickup.holdUntil) : "-"}</Fact>
    </>
  );

  const showParcelButton = work === "delivery" && (canCreateParcel || customReturned);
  const deliveryWork = work === "delivery" && (
    <section className="ka-sf-card ka-sf-d-work ka-sf-d-now">
      <div className="ka-sf-d-now__main">
        <h2>{deliveryWorkTitle(order)}</h2>
        <p className="ka-sf-d-big ka-sf-num">
          ลงแล้ว {progress.recorded} จาก {purchased} ชิ้น
        </p>
        <div
          className="ka-sf-d-progress"
          role="progressbar"
          aria-label="ลงพัสดุแล้ว"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-valuetext={`ลงพัสดุแล้ว ${progress.recorded} จาก ${purchased} ชิ้น`}
        >
          <i style={{ width: `${progress.percent}%` }} />
        </div>
        <p className="ka-sf-cap ka-sf-num">
          {progress.parcels} พัสดุ · คงเหลือ {progress.remaining} ชิ้น
        </p>
      </div>
      <div className="ka-sf-d-now__steps">
        <p className="ka-sf-d-stepline">{currentStepLine(steps)}</p>
        <StepBars steps={steps} brief={phone} />
      </div>
      {showParcelButton && (
        <div className="ka-sf-d-now__go">
          {customReturned ? (
            <p className="ka-sf-sub">บันทึกรับคืนแล้ว (คืนเงินเต็มยอด) ไม่ต้องส่งพัสดุใหม่</p>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowCreateParcel(true)}
                disabled={!hasRemaining || !!unpaidShipping || customPending}
                aria-describedby={
                  [
                    customPending && customHoldId,
                    !hasRemaining && `${reasonId}-done`,
                    unpaidShipping && `${reasonId}-unpaid`,
                  ]
                    .filter(Boolean)
                    .join(" ") || undefined
                }
                className="ka-btn ka-btn--primary ka-sf-d-go"
              >
                <SfIcon name="plus" small />
                บันทึกพัสดุใหม่
              </button>
              {!hasRemaining && (
                <p id={`${reasonId}-done`} className="ka-sf-cap">
                  ลงพัสดุครบทั้ง {purchased} ชิ้นแล้ว ไม่มีสินค้าคงเหลือให้บันทึก
                </p>
              )}
              {unpaidShipping && (
                <p id={`${reasonId}-unpaid`} className="ka-sf-warn">
                  รอลูกค้าชำระค่าจัดส่ง {unpaidShipping.amount} บาท จึงจะบันทึกพัสดุได้
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );

  const cancellationCard = (fold: boolean) =>
    cancellation && (
      <CancellationCard
        cancellation={cancellation}
        canEdit={canEdit}
        onChanged={() => onChanged()}
        onDecided={() => saved("cancellation")}
        saleOrderCode={order.saleOrderCode}
        fulfillmentMethod={order.fulfillmentMethod}
        headingRef={cancellationHeading}
        fold={fold}
      />
    );

  return (
    <>
      <div className="ka-sf-order ka-sf-d">
        <section className="ka-sf-card ka-sf-d-doc">
          <div className="ka-sf-d-doc__top">
            <div className="ka-sf-d-badges">
              <StatusBadge tone={STORE_ORDER_STATUS_TONE[order.status as StoreOrderListStatus]}>
                {statusLabels[order.status] ?? order.status}
              </StatusBadge>
              <StatusBadge tone="neutral">
                <SfIcon name={isDelivery ? "truck" : "store"} small />
                {isDelivery ? "จัดส่ง" : "รับที่ร้าน"}
              </StatusBadge>
              {order.custom && <StatusBadge tag>Custom</StatusBadge>}
              {cancellation?.status === "pending" && (
                <StatusBadge tone="warning" live>
                  รอพิจารณาคำขอยกเลิก
                </StatusBadge>
              )}
              {pickup && (
                <StatusBadge
                  tone={STORE_PICKUP_STATUS_TONE[pickup.status]}
                  live={pickup.status === "overdue" || pickup.status === "pending_review"}
                >
                  {STORE_PICKUP_STATUS_LABELS[pickup.status] ?? pickup.status}
                </StatusBadge>
              )}
            </div>
            {nameFirst ? (
              <h1 ref={headerHeading} tabIndex={-1} className="ka-sf-d-title">
                {/* A guest may leave no name: the heading then names the order, never "-" (WCAG 2.4.6).
                    Not the recipient, who may not be the buyer (review F12). */}
                {order.customerName || order.saleOrderCode}
              </h1>
            ) : (
              <Heading ref={headerHeading} tabIndex={-1} className="ka-sf-d-title ka-sf-num">
                {order.saleOrderCode}
              </Heading>
            )}
            {order.custom && <p className="ka-sf-cap ka-sf-num">คำขอ {order.custom.requestCode}</p>}
            {!nameFirst && <p className="ka-sf-cap ka-sf-num">สั่งเมื่อ {orderedAt}</p>}
          </div>
          <dl className="ka-sf-d-facts">
            {nameFirst ? (
              <>
                <Fact label="เบอร์โทร">
                  <span className="ka-sf-num">{order.customerPhone ?? "-"}</span>
                </Fact>
                <Fact label="ยอดรวม" strong>
                  <span className="ka-sf-num">{total}</span>
                </Fact>
                <Fact label="ประเภทลูกค้า">{customerType}</Fact>
                <Fact label="สั่งเมื่อ">
                  <span className="ka-sf-num">{orderedAt}</span>
                </Fact>
                {pickupDates}
              </>
            ) : (
              <>
                <Fact label="ลูกค้า" strong>
                  {order.customerName ?? "-"}
                </Fact>
                <Fact label="เบอร์โทร">
                  <span className="ka-sf-num">{order.customerPhone ?? "-"}</span>
                </Fact>
                <Fact label="ประเภทลูกค้า">{customerType}</Fact>
                {pickupDates}
                <Fact label="ยอดรวม" strong>
                  <span className="ka-sf-num">{total}</span>
                </Fact>
              </>
            )}
            {isDelivery && (
              <Fact label="ที่อยู่จัดส่ง" wide>
                {recipient}
              </Fact>
            )}
            {pickup?.status === "picked_up" && (
              <Fact label="ส่งมอบแล้ว" wide>
                {pickup.pickedUpAt ? formatThaiDate(pickup.pickedUpAt) : "-"} · ผู้มารับ: {pickup.recipientName ?? "-"}
              </Fact>
            )}
            {/* The same test PickupWindow makes, so no empty row is left behind. */}
            {pickup && pickup.readyAt && (pickup.secondAppointmentAt ?? pickup.dueAt) && pickup.status !== "picked_up" && (
              <div className="ka-sf-d-wide">
                <PickupWindow pickup={pickup} />
              </div>
            )}
          </dl>
          {isPickup && !paid && !cancellationAt && (
            <p className="ka-sf-sub">
              {order.status === "awaiting_review"
                ? "รอร้านตัดสินใจเรื่องการชำระเงิน จึงยังแจ้งพร้อมรับหรือส่งมอบไม่ได้"
                : "คำสั่งซื้อยังไม่ชำระเงิน จึงยังแจ้งพร้อมรับหรือส่งมอบไม่ได้"}
            </p>
          )}
          {/* D6 ข: an order not paid yet has no work box; where it stands stays in its header. */}
          {isDelivery && !paid && !cancellationAt && <StepBars steps={steps} brief={phone} />}
        </section>

        {order.custom && (
          <p
            id={customHoldId}
            className={`ka-sf-ban ka-sf-tone--${customPending ? "warning" : "info"}`}
            role="status"
          >
            <SfIcon name="info" />
            <span>
              {!customPending ? (
                customTerms
              ) : (
                <>
                  <b>ลูกค้าขอยกเลิก</b>{" "}
                  {preparedParcel ? "ต้องยกเลิกพัสดุก่อนอนุมัติ" : "ยังสร้างและส่งพัสดุไม่ได้"}
                </>
              )}{" "}
              {(canViewSaleOrder || (customPending && preparedParcel)) && (
                <span className="ka-sf-ban__links">
                  {customPending && preparedParcel && (
                    <button
                      type="button"
                      className="ka-sf-open"
                      onClick={() => revealAndFocus(parcelsHeading.current)}
                    >
                      ไปที่พัสดุ
                    </button>
                  )}
                  {canViewSaleOrder && (
                    <Link
                      className="ka-sf-open"
                      href={`/admin/sale-orders/${encodeURIComponent(order.custom.saleOrderId)}`}
                    >
                      เปิดใบสั่งขาย
                    </Link>
                  )}
                </span>
              )}
            </span>
          </p>
        )}

        {(work === "cancel" || work === "refund") && cancellationCard(false)}
        {work === "late" && (
          <LatePaymentCard
            storeOrderId={order.storeOrderId}
            saleOrderCode={order.saleOrderCode}
            onDecided={(decision) => saved(decision === "refund" ? "cancellation" : "header")}
          />
        )}
        {deliveryWork}
        {(work === "pickup-ready" || work === "pickup-handover") && (
          <PickupWork kind={work} storeOrderId={order.storeOrderId} action={pickupAction} />
        )}

        <section className="ka-sf-card ka-sf-card--clip ka-sf-d-card">
          <div className="ka-sf-d-head ka-sf-d-head--flush">
            <h2 className="ka-sf-d-h2">สินค้าในคำสั่งซื้อ</h2>
            <span className="ka-sf-cap ka-sf-num">
              {isDelivery ? `ลงพัสดุแล้ว ${progress.recorded} จาก ${purchased} ชิ้น` : `${purchased} ชิ้น`}
            </span>
          </div>
          {phone ? (
            <ul className="ka-sf-d-lines">
              {order.items.map((line) => (
                <li key={line.saleOrderListId}>
                  <span className="ka-sf-d-lines__top">
                    <b>{line.productName}</b>
                    <span className="ka-sf-cap ka-sf-num">
                      {isDelivery
                        ? `ลงแล้ว ${line.shippedQty}/${line.purchasedQty}${line.remainingUnshipped > 0 ? ` · เหลือ ${line.remainingUnshipped}` : ""}`
                        : `${line.purchasedQty} ชิ้น`}
                    </span>
                  </span>
                  {isDelivery && <LineMeter line={line} />}
                </li>
              ))}
            </ul>
          ) : (
            <table className={`ka-sf-d-items ${isDelivery ? "" : "ka-sf-d-items--two"}`}>
              <caption className="sr-only">สินค้าในคำสั่งซื้อ</caption>
              <thead>
                <tr>
                  <th scope="col">สินค้า</th>
                  {isDelivery ? (
                    <>
                      <th scope="col" className="ka-sf-d-items__meter">ความคืบหน้า</th>
                      <th scope="col" className="ka-sf-r">ซื้อ</th>
                      <th scope="col" className="ka-sf-r">ลงพัสดุแล้ว</th>
                      <th scope="col" className="ka-sf-r">คงเหลือ</th>
                    </>
                  ) : (
                    <th scope="col" className="ka-sf-r">จำนวน</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {order.items.map((line) => (
                  <tr key={line.saleOrderListId}>
                    <th scope="row">{line.productName}</th>
                    {isDelivery ? (
                      <>
                        <td className="ka-sf-d-items__meter">
                          <LineMeter line={line} />
                        </td>
                        <td className="ka-sf-r">{line.purchasedQty}</td>
                        <td className="ka-sf-r">{line.shippedQty}</td>
                        <td className="ka-sf-r ka-sf-d-strong">{line.remainingUnshipped}</td>
                      </>
                    ) : (
                      <td className="ka-sf-r">{line.purchasedQty}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {(isDelivery || order.parcels.length > 0) && (
          <SfFold
            title="พัสดุ"
            meta={
              order.parcels.length > 0
                ? `${liveParcels.length} พัสดุ${voidedCount > 0 ? ` · ยกเลิก ${voidedCount}` : ""}`
                : undefined
            }
            headingRef={parcelsHeading}
            openOnPhone
            flush
            className="ka-sf-d-parcels"
          >
            {order.parcels.length === 0 && (
              <p className="ka-sf-empty-note">ยังไม่มีพัสดุสำหรับคำสั่งซื้อนี้</p>
            )}
            {[...liveParcels, ...order.parcels.filter((parcel) => parcel.status === "voided")].map((parcel) => (
              <ParcelCard
                key={parcel.parcelId}
                parcel={parcel}
                canEdit={canEdit}
                isCustom={!!order.custom}
                customReturned={customReturned}
                cancellationStatus={cancellation?.status ?? null}
                heldBy={customPending ? customHoldId : undefined}
                onChanged={() => onChanged()}
              />
            ))}
          </SfFold>
        )}

        {/* A Custom order too: its card records the whole order coming back (TASK-0217). */}
        {order.returns && (
          <ReturnCard
            storeOrderId={order.storeOrderId}
            orderStatus={order.status}
            returns={order.returns}
            canEdit={canEdit}
            onChanged={() => onChanged()}
          />
        )}

        {/* R9: the rest in a row of equal cards; one left alone takes the whole line. */}
        <div className="ka-sf-d-row">
          {pickup && (
            <PickupFollowUpCards
              storeOrderId={order.storeOrderId}
              pickup={pickup}
              orderPaid={paid}
              canEdit={canEdit}
              action={pickupAction}
            />
          )}
          <DeliveryConversionCard
            order={order}
            canEdit={canEdit}
            cancellationHolds={cancellationHolds}
            onChanged={() => onChanged()}
          />
          {cancellationAt === "bottom" && cancellationCard(true)}
          {order.taxInvoice && <TaxInvoiceCard request={order.taxInvoice} />}
        </div>
      </div>
      {showCreateParcel && (
        <CreateParcelModal
          isOpen={showCreateParcel}
          onClose={() => setShowCreateParcel(false)}
          onSuccess={() => saved("parcels")}
          storeOrderId={order.storeOrderId}
          lines={order.items}
          defaultAddress={order.defaultAddress}
        />
      )}
    </>
  );
}

function LineMeter({ line }: { line: StoreOrderWithParcels["items"][number] }) {
  return (
    <div
      className={`ka-sf-meter ka-sf-d-meter ${line.remainingUnshipped === 0 ? "ka-sf-meter--done" : ""}`}
      role="img"
      aria-label={`ลงพัสดุแล้ว ${line.shippedQty} จาก ${line.purchasedQty}`}
    >
      <i
        style={{
          width: `${line.purchasedQty > 0 ? Math.min(100, (line.shippedQty / line.purchasedQty) * 100) : 0}%`,
        }}
      />
    </div>
  );
}
