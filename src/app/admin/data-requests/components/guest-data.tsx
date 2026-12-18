import type { Ref } from 'react';
import { guestCopySections } from '@/lib/guest-copy';
import type { GuestDataCopy, RecipientDataCopy } from '@/types/data-request';

interface GuestDataProps {
  copy: GuestDataCopy | RecipientDataCopy;
  headingRef: Ref<HTMLHeadingElement>;
  onHide: () => void;
}

/** One order's data, for staff to read out while the customer is on the phone. */
export default function GuestData({ copy, headingRef, onHide }: GuestDataProps) {
  return (
    <section className="ka-sf-card ka-sf-card--clip">
      <div className="ka-sf-d-bar">
        <h2 ref={headingRef} tabIndex={-1}>
          ข้อมูลในคำสั่งซื้อ
        </h2>
        <span className="ka-sf-d-bar__aside">
          <button type="button" className="ka-btn ka-btn--sm" onClick={onHide}>
            ซ่อนข้อมูล
          </button>
        </span>
      </div>
      <div className="ka-dr-data">
        {guestCopySections(copy).map((section) => (
          <div key={section.title}>
            <h3>{section.title}</h3>
            {section.groups.length === 0 && <p className="ka-sf-sub">ไม่มีข้อมูล</p>}
            {section.groups.map((rows, index) => (
              <dl key={index} className="ka-dr-dl">
                {rows.map((row, at) => (
                  <div key={at} className="contents">
                    <dt>{row.label}</dt>
                    <dd>{row.value}</dd>
                  </div>
                ))}
              </dl>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
