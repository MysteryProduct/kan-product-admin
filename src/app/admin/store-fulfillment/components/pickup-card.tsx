'use client';
import { useState } from 'react';
import { useNow } from '@/hooks/useNow';
import StoreFulfillmentModel from '@/models/store-fulfillment';
import { PickupContactLogDto, StorePickup } from '@/types/store-fulfillment';
import { getApiErrorMessage } from '@/lib/api-error';
import { formatThaiDateTime } from '@/lib/date-format';
import CustomSelect from '@/components/CustomSelect';
import SfFold from './sf-fold';
import SfIcon from './sf-icon';

const storeFulfillmentModel = new StoreFulfillmentModel();

const channelLabels: Record<string, string> = {
  phone: 'โทรศัพท์',
  email: 'อีเมล',
  in_person: 'พบที่ร้าน',
  other: 'อื่น ๆ',
};
const outcomeLabels: Record<string, string> = {
  reached: 'ติดต่อได้',
  unreachable: 'ติดต่อไม่ได้',
  other: 'อื่น ๆ',
};

const DAY_MS = 24 * 60 * 60 * 1000;
const inputClass = 'ka-input';

interface PickupProps {
  storeOrderId: string;
  pickup: StorePickup;
  orderPaid: boolean;
  canEdit: boolean;
  action: ReturnType<typeof usePickupAction>;
}

export type PickupForm = 'ready' | 'handover' | 'appointment' | 'contact';

/**
 * One save at a time across the pickup cards, as a single card did. A failure stays beside the
 * form that caused it, with what was typed.
 */
export function usePickupAction(onChanged: (form: PickupForm) => void) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<{ form: PickupForm; message: string } | null>(null);

  async function run(form: PickupForm, action: () => Promise<void>) {
    setPending(true);
    setFailed(null);
    try {
      await action();
      onChanged(form);
    } catch (err) {
      setFailed({ form, message: getApiErrorMessage(err) });
    } finally {
      setPending(false);
    }
  }

  const errorOf = (form: PickupForm) =>
    failed?.form === form ? (
      <p role="alert" className="ka-sf-error">
        {failed.message}
      </p>
    ) : null;

  return { pending, run, errorOf };
}

/** The time left to collect, from the day the customer was told to the date they must come by. */
export function PickupWindow({ pickup }: { pickup: StorePickup }) {
  // Follows the clock, so the days left change while the page stays open.
  const now = useNow();
  const due = pickup.secondAppointmentAt ?? pickup.dueAt;
  if (!pickup.readyAt || !due || pickup.status === 'picked_up') return null;
  const start = new Date(pickup.readyAt).getTime();
  const end = new Date(due).getTime();
  const late = now > end;
  const days = Math.ceil(Math.abs(end - now) / DAY_MS);
  const used = end > start ? Math.min(100, Math.max(0, ((now - start) / (end - start)) * 100)) : 100;
  return (
    <div>
      <div className="ka-sf-row ka-sf-row--between mb-1.5">
        <span className="ka-label">เวลารับสินค้า {Math.round((end - start) / DAY_MS)} วัน</span>
        <span className={late ? 'text-sm text-[var(--danger)]' : 'ka-sf-cap'}>{late ? `เลยกำหนด ${days} วัน` : `เหลือ ${days} วัน`}</span>
      </div>
      <div className={`ka-sf-meter ${late ? 'ka-sf-meter--late' : ''}`} aria-hidden="true">
        <i style={{ width: `${used}%` }} />
      </div>
    </div>
  );
}

/**
 * TASK-0388 R4/D6 ค: the pickup order's work box - announce it ready, or hand
 * it over. The dates and status it used to show are in the header card.
 */
export default function PickupWork({
  kind,
  storeOrderId,
  action,
}: {
  kind: 'pickup-ready' | 'pickup-handover';
  storeOrderId: string;
  action: ReturnType<typeof usePickupAction>;
}) {
  const { pending, run, errorOf } = action;
  const [handover, setHandover] = useState({ phone: '', recipient_name: '' });

  if (kind === 'pickup-ready') {
    return (
      <section className="ka-sf-card ka-sf-d-work">
        <div className="ka-sf-d-bar">
          <h2>รอแจ้งลูกค้าว่าพร้อมรับ</h2>
        </div>
        <div className="ka-sf-d-pad">
          <button
            type="button"
            disabled={pending}
            onClick={() => void run('ready', () => storeFulfillmentModel.markPickupReady(storeOrderId))}
            className="ka-btn ka-btn--primary ka-sf-d-go"
          >
            แจ้งลูกค้าว่าพร้อมรับ (เริ่มนับ 7 วัน)
          </button>
          {errorOf('ready')}
        </div>
      </section>
    );
  }

  return (
    <section className="ka-sf-card ka-sf-d-work">
      <div className="ka-sf-d-bar">
        <h2>ส่งมอบสินค้าให้ลูกค้าที่มารับ</h2>
        <span className="ka-sf-d-bar__aside">ตรวจเบอร์โทรที่ลูกค้าแจ้งไว้ก่อนส่งมอบ</span>
      </div>
      <form
        className="ka-sf-d-handover"
        onSubmit={(e) => {
          e.preventDefault();
          void run('handover', () => storeFulfillmentModel.handoverPickup(storeOrderId, handover));
        }}
      >
        <label className="ka-field">
          <span className="ka-label">เบอร์โทร</span>
          <input
            required
            inputMode="tel"
            autoComplete="off"
            placeholder="เบอร์โทรที่ลูกค้าแจ้งไว้"
            value={handover.phone}
            onChange={(e) => setHandover((prev) => ({ ...prev, phone: e.target.value }))}
            className={inputClass}
          />
        </label>
        <label className="ka-field">
          <span className="ka-label">ผู้มารับ</span>
          <input
            required
            autoComplete="off"
            placeholder="ชื่อผู้มารับสินค้า"
            value={handover.recipient_name}
            onChange={(e) => setHandover((prev) => ({ ...prev, recipient_name: e.target.value }))}
            className={inputClass}
          />
        </label>
        <button type="submit" disabled={pending} className="ka-btn ka-btn--primary ka-sf-d-go">
          <SfIcon name="tick" small />
          ส่งมอบสินค้า
        </button>
        {errorOf('handover')}
      </form>
    </section>
  );
}

/**
 * What staff do while waiting for the customer: a second appointment, and the
 * record of each contact. TASK-0388 R9: two cards of the bottom row.
 */
export function PickupFollowUpCards({ storeOrderId, pickup, orderPaid, canEdit, action }: PickupProps) {
  const { pending, run, errorOf } = action;
  const [appointment, setAppointment] = useState({ scheduled_at: '', note: '' });
  const [contact, setContact] = useState<PickupContactLogDto>({
    channel: 'phone',
    outcome: 'unreachable',
    note: '',
  });

  const announced = pickup.status !== 'awaiting_ready';
  const actionable = canEdit && orderPaid && pickup.status !== 'picked_up' && announced;
  const scheduled = pickup.secondAppointmentAt
    ? `${formatThaiDateTime(pickup.secondAppointmentAt)}${pickup.secondAppointmentNote ? ` · ${pickup.secondAppointmentNote}` : ''}`
    : null;

  return (
    <>
      {(actionable || scheduled) && (
        <SfFold
          title="นัดรับครั้งที่สอง"
          meta={pickup.secondAppointmentAt ? formatThaiDateTime(pickup.secondAppointmentAt) : 'ยังไม่นัด'}
        >
          {scheduled && <p className="ka-sf-d-v">{scheduled}</p>}
          {actionable && (
            <form
              className="ka-sf-form ka-sf-d-grow"
              onSubmit={(e) => {
                e.preventDefault();
                void run('appointment', async () => {
                  await storeFulfillmentModel.scheduleSecondAppointment(storeOrderId, {
                    scheduled_at: new Date(appointment.scheduled_at).toISOString(),
                    note: appointment.note || undefined,
                  });
                  setAppointment({ scheduled_at: '', note: '' });
                });
              }}
            >
              <label className="ka-field">
                <span className="ka-label">วันและเวลานัด</span>
                <input
                  type="datetime-local"
                  required
                  value={appointment.scheduled_at}
                  onChange={(e) => setAppointment((prev) => ({ ...prev, scheduled_at: e.target.value }))}
                  className={inputClass}
                />
              </label>
              <label className="ka-field">
                <span className="ka-label">ข้อตกลง</span>
                <input
                  placeholder="บันทึกข้อตกลงกับลูกค้า"
                  value={appointment.note}
                  onChange={(e) => setAppointment((prev) => ({ ...prev, note: e.target.value }))}
                  className={inputClass}
                />
              </label>
              {errorOf('appointment')}
              <button type="submit" disabled={pending} className="ka-btn ka-sf-d-end">
                บันทึกนัด
              </button>
            </form>
          )}
        </SfFold>
      )}

      <SfFold title="ประวัติการติดต่อ" meta={`${pickup.contactLog.length} ครั้ง`}>
        {pickup.contactLog.length === 0 ? (
          <p className="ka-sf-sub">ยังไม่มีบันทึกการติดต่อ</p>
        ) : (
          <ol className="ka-sf-d-log">
            {pickup.contactLog.map((entry) => (
              <li key={entry.logId}>
                <span className="ka-sf-d-log__what">
                  {channelLabels[entry.channel] ?? entry.channel} · {outcomeLabels[entry.outcome] ?? entry.outcome}
                </span>
                <span className="ka-sf-cap">
                  {formatThaiDateTime(entry.createdAt)}
                  {entry.note ? ` · ${entry.note}` : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
        {actionable && (
          <form
            className="ka-sf-form ka-sf-divider ka-sf-d-grow"
            onSubmit={(e) => {
              e.preventDefault();
              void run('contact', async () => {
                await storeFulfillmentModel.logPickupContact(storeOrderId, {
                  ...contact,
                  note: contact.note || undefined,
                });
                setContact({ channel: 'phone', outcome: 'unreachable', note: '' });
              });
            }}
          >
            <div className="ka-sf-form2">
              <div className="ka-field">
                <span className="ka-label">ช่องทางติดต่อ</span>
                <CustomSelect
                  aria-label="ช่องทางติดต่อ"
                  value={contact.channel}
                  onChange={(value) =>
                    setContact((prev) => ({ ...prev, channel: value as PickupContactLogDto['channel'] }))
                  }
                  options={Object.entries(channelLabels).map(([value, label]) => ({ value, label }))}
                />
              </div>
              <div className="ka-field">
                <span className="ka-label">ผลการติดต่อ</span>
                <CustomSelect
                  aria-label="ผลการติดต่อ"
                  value={contact.outcome}
                  onChange={(value) =>
                    setContact((prev) => ({ ...prev, outcome: value as PickupContactLogDto['outcome'] }))
                  }
                  options={Object.entries(outcomeLabels).map(([value, label]) => ({ value, label }))}
                />
              </div>
            </div>
            <label className="ka-field">
              <span className="ka-label">บันทึก</span>
              <input
                placeholder="บันทึกผลการติดต่อ"
                value={contact.note}
                onChange={(e) => setContact((prev) => ({ ...prev, note: e.target.value }))}
                className={inputClass}
              />
            </label>
            {errorOf('contact')}
            <button type="submit" disabled={pending} className="ka-btn ka-sf-d-end">
              บันทึกการติดต่อ
            </button>
          </form>
        )}
      </SfFold>
    </>
  );
}
