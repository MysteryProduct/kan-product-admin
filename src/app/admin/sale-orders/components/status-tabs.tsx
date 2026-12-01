'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import Popover from '@/components/Popover';
import { useIsPhone, useMediaQuery } from '@/hooks/useMediaQuery';
import { splitStatusTabs } from '../lib/so-display';

const MORE_WIDTH = 96;
const GAP = 4;

export interface StatusTabItem<K extends string> {
  key: K;
  label: string;
  /** Shown as a number; `undefined` while the summary loads. */
  count: string;
}

/**
 * TASK-0384 R5: the sale-order status tabs never scroll sideways. ≥1280px shows all seven, 640–1279 the
 * first four, a phone "ทั้งหมด" and "รออนุมัติ"; the rest wait behind "อีก N" (a menu of radio items, the
 * TASK-0378 P2 pattern of the job-order board). A tab picked from the menu takes the last shown place.
 * The row is also measured, so a narrow card shows fewer tabs rather than overflowing.
 */
export default function SaleOrderStatusTabs<K extends string>({
  tabs,
  value,
  onChange,
  idPrefix,
  panelId,
}: {
  tabs: StatusTabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  idPrefix: string;
  panelId: string;
}) {
  const isPhone = useIsPhone();
  const isWide = useMediaQuery('(min-width: 1280px)');
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState<{ widths: number[]; available: number; more: number; gap: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // The hidden copy holds every tab at its real width; it is read again when a count changes or a tab
  // resizes (a web font arriving), not only when the row does.
  const countsKey = tabs.map((tab) => tab.count).join();
  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) return;
    const read = () => {
      // The last child of the copy is an "อีก N" button, measured like the tabs.
      const all = Array.from(measure.children).map((child) => Math.ceil((child as HTMLElement).getBoundingClientRect().width));
      const widths = all.slice(0, -1);
      const more = all[all.length - 1] ?? MORE_WIDTH;
      const style = getComputedStyle(row);
      const gap = parseFloat(style.columnGap) || 0;
      // Fractional widths: tabs rounded up, the room rounded down, so rounding never lets a tab overflow.
      const available = Math.floor(row.getBoundingClientRect().width - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
      setSize((old) =>
        old && old.available === available && old.more === more && old.gap === gap && old.widths.join() === widths.join() ? old : { widths, available, more, gap },
      );
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(row);
    Array.from(measure.children).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, [countsKey]);

  const keys = tabs.map((tab) => tab.key);
  const { shown, hidden } = splitStatusTabs({
    keys,
    selected: value,
    slots: isWide ? keys.length : isPhone ? 2 : 4,
    widths: size?.widths,
    available: size?.available,
    moreWidth: size?.more ?? MORE_WIDTH,
    gap: size?.gap ?? GAP,
  });
  const byKey = (key: K) => tabs.find((tab) => tab.key === key) as StatusTabItem<K>;

  // Arrow keys, Home and End move between the tabs in the row, as before.
  const onTabsKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = shown.indexOf(value);
    let next = index;
    if (event.key === 'ArrowRight') next = (index + 1) % shown.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + shown.length) % shown.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = shown.length - 1;
    else return;
    event.preventDefault();
    const key = shown[next];
    onChange(key);
    requestAnimationFrame(() => document.getElementById(`${idPrefix}${key}`)?.focus());
  };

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
    <div className="ka-so-tabs" ref={rowRef}>
      <div className="ka-so-tabs__measure" ref={measureRef} aria-hidden="true">
        {tabs.map((tab) => (
          <span key={tab.key} className="ka-so-tab">
            {tab.label}
            <span className="ka-so-tab__n">{tab.count}</span>
          </span>
        ))}
        <span className="ka-so-tabs__more">
          อีก {tabs.length}
          <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">
            <path d="m19.5 8.25-7.5 7.5-7.5-7.5" />
          </svg>
        </span>
      </div>
      <div className="ka-so-tabs__list" role="tablist" aria-label="สถานะใบสั่งขาย" onKeyDown={onTabsKey}>
        {shown.map((key) => {
          const tab = byKey(key);
          const selected = value === key;
          return (
            <button
              key={key}
              id={`${idPrefix}${key}`}
              type="button"
              role="tab"
              className="ka-so-tab"
              aria-selected={selected}
              aria-controls={panelId}
              tabIndex={selected ? 0 : -1}
              onClick={() => onChange(key)}
            >
              {tab.label}
              <span className="ka-so-tab__n">{tab.count}</span>
            </button>
          );
        })}
      </div>
      {hidden.length > 0 && (
        <>
          <button
            ref={moreRef}
            type="button"
            className="ka-so-tabs__more"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`สถานะอื่น อีก ${hidden.length} รายการ`}
            onClick={() => setMenuOpen((open) => !open)}
          >
            อีก {hidden.length}
            <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
            </svg>
          </button>
          <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={moreRef} title="สถานะอื่น" align="end" width={240}>
            <div
              role="menu"
              aria-label="สถานะอื่น"
              className="ka-menu"
              onKeyDown={onMenuKey}
              ref={(node) => {
                if (node && !node.contains(document.activeElement)) node.querySelector<HTMLButtonElement>('[role="menuitemradio"]')?.focus();
              }}
            >
              {hidden.map((key) => {
                const tab = byKey(key);
                return (
                  <button
                    key={key}
                    type="button"
                    role="menuitemradio"
                    aria-checked={value === key}
                    className="ka-menu__item ka-so-tabs__item"
                    onClick={() => {
                      setMenuOpen(false);
                      onChange(key);
                      // The picked tab now stands in the row; focus goes back to "อีก N", which stays put.
                      requestAnimationFrame(() => moreRef.current?.focus());
                    }}
                  >
                    {tab.label}
                    <span className="ka-so-tab__n">{tab.count}</span>
                  </button>
                );
              })}
            </div>
          </Popover>
        </>
      )}
    </div>
  );
}
