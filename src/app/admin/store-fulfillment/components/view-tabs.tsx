'use client';
import { useRef, useState, type KeyboardEvent } from 'react';
import Popover from '@/components/Popover';

export interface ViewTab<K extends string> {
  key: K;
  label: string;
  /** `undefined` until the list has loaded. */
  count?: number;
  /** The count in the warning colour, for work that is waiting (TASK-0436). */
  warn?: boolean;
}

/**
 * The views of the store fulfilment list. Three tabs do not fit a phone, so
 * there only the chosen one stands in the row and the rest wait behind "อีก N"
 * (TASK-0436; the "อีก N" menu pattern of the sale-order tabs), never scrolling sideways.
 */
export default function ViewTabs<K extends string>({
  tabs,
  value,
  onChange,
  phone,
}: {
  tabs: ViewTab<K>[];
  value: K;
  onChange: (key: K) => void;
  phone: boolean;
}) {
  const moreRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const shown = phone ? tabs.filter((tab) => tab.key === value) : tabs;
  const hidden = phone ? tabs.filter((tab) => tab.key !== value) : [];

  const count = (tab: ViewTab<K>) =>
    tab.count !== undefined && <span className={tab.warn ? 'ka-sf-tabs__warn' : undefined}>{tab.count}</span>;

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const move = (next: number) => {
      event.preventDefault();
      items[(next + items.length) % items.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(items.length - 1);
    else if (event.key === 'Tab') setMenuOpen(false);
  };

  return (
    <div className="ka-tabs ka-sf-tabs" role="group" aria-label="มุมมอง">
      {shown.map((tab) => (
        <button
          key={tab.key}
          type="button"
          aria-current={tab.key === value ? 'true' : undefined}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
          {count(tab)}
        </button>
      ))}
      {hidden.length > 0 && (
        <>
          <button
            ref={moreRef}
            type="button"
            className="ka-sf-tabs__more"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`มุมมองอื่น อีก ${hidden.length} รายการ`}
            onClick={() => setMenuOpen((open) => !open)}
          >
            อีก {hidden.length}
            <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
            </svg>
          </button>
          <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={moreRef} title="มุมมองอื่น" align="end" width={260}>
            <div
              role="menu"
              aria-label="มุมมองอื่น"
              className="ka-menu"
              onKeyDown={onMenuKey}
              ref={(node) => {
                if (node && !node.contains(document.activeElement)) node.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.focus();
              }}
            >
              {hidden.map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  role="menuitemradio"
                  aria-checked={false}
                  className="ka-menu__item ka-sf-tabs__item"
                  onClick={() => {
                    setMenuOpen(false);
                    onChange(tab.key);
                    requestAnimationFrame(() => moreRef.current?.focus());
                  }}
                >
                  {tab.label}
                  {count(tab)}
                </button>
              ))}
            </div>
          </Popover>
        </>
      )}
    </div>
  );
}
