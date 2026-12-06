'use client';
import { useState, type ReactNode, type Ref, type SyntheticEvent } from 'react';
import { useIsPhone } from '@/hooks/useMediaQuery';

interface SfFoldProps {
  title: ReactNode;
  /** What the card holds, beside the title: on a phone it is all a shut card shows (R10). */
  meta?: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
  /** Open on a phone when the page loads (the parcels); the rest start shut. */
  openOnPhone?: boolean;
  /** Body without padding, for rows that draw their own edges. */
  flush?: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * TASK-0388 R9/R10: a card of the one-column order view. On a phone it folds behind a line of at
 * least 52px that says what it holds; from 640px up it is a plain card, always open.
 *
 * It is the same `<details>` at every width (review F1): swapping it for a `<section>` at the
 * breakpoint made React remount the body, so turning a phone sideways closed a parcel's open
 * dialog and lost what was typed in it.
 *
 * Whether a phone fold is open is kept here, from its `toggle` event (review F9): React writes
 * `open` only when the prop changes, so a fold shut by a tap would otherwise stay shut at 640px and
 * up, where it cannot be opened. The phone choice comes back when the width drops again.
 *
 * A card worked in from 640px up (focus went inside it) counts as opened (review F14): turning a
 * phone upright while typing in it would otherwise shut it and hide the field.
 *
 * From 640px up the summary is hidden and the heading sits in a plain head row (review F10): a
 * summary that cannot fold would still be read out as a control. Only the head moves, never the body.
 */
export default function SfFold({
  title,
  meta,
  headingRef,
  openOnPhone = false,
  flush = false,
  className = '',
  children,
}: SfFoldProps) {
  const phone = useIsPhone();
  const [phoneOpen, setPhoneOpen] = useState(openOnPhone);
  const onToggle = (event: SyntheticEvent<HTMLDetailsElement>) => {
    if (phone) setPhoneOpen(event.currentTarget.open);
  };
  const onFocus = () => {
    if (!phone) setPhoneOpen(true);
  };
  const heading = (
    <h2 ref={headingRef} tabIndex={-1} className="ka-sf-d-h2">
      {title}
    </h2>
  );
  const metaLine = meta && <span className="ka-sf-d-meta">{meta}</span>;
  return (
    <details
      className={`ka-sf-card ka-sf-d-card ka-sf-d-fold ${phone ? 'ka-sf-d-fold--phone' : 'ka-sf-d-fold--static'} ${className}`}
      open={phone ? phoneOpen : true}
      onToggle={onToggle}
      onFocus={onFocus}
    >
      <summary>
        {phone && heading}
        {phone && metaLine}
        <svg className="ka-sf-d-chev" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m19.5 8.25-7.5 7.5-7.5-7.5" />
        </svg>
      </summary>
      {!phone && (
        <div className={`ka-sf-d-head ${flush ? 'ka-sf-d-head--flush' : ''}`}>
          {heading}
          {metaLine}
        </div>
      )}
      <div className={flush ? 'ka-sf-d-fold__flush' : 'ka-sf-d-fold__body'}>{children}</div>
    </details>
  );
}
