'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import Popover from '@/components/Popover';
import { useMediaQuery } from '@/hooks/useMediaQuery';

export interface TocItem {
  id: string;
  label: string;
}

const MORE_WIDTH = 84;
const GAP = 2;

/**
 * Which links fit on one row of `available` px beside "อีก N", the rest going behind it. The current
 * section always stays on the row and its width is counted first.
 */
export function splitToc(items: TocItem[], current: string, widths: number[] | undefined, available: number | undefined) {
  if (!widths || available === undefined || widths.length !== items.length) return { shown: items, hidden: [] as TocItem[] };
  const total = widths.reduce((sum, width) => sum + width, 0) + GAP * (items.length - 1);
  if (total <= available) return { shown: items, hidden: [] as TocItem[] };
  // Fill the row in page order, the current section first so it is always shown, and stop at the first
  // link that would push "อีก N" off the row. A row too narrow even for the current link shows it alone.
  const at = Math.max(0, items.findIndex((item) => item.id === current));
  let used = MORE_WIDTH + GAP + widths[at];
  const picked = new Set([at]);
  for (let index = 0; index < items.length; index += 1) {
    if (index === at) continue;
    if (used + GAP + widths[index] > available) break;
    used += GAP + widths[index];
    picked.add(index);
  }
  const shown = items.filter((_, index) => picked.has(index));
  return { shown, hidden: items.filter((item) => !shown.includes(item)) };
}

/**
 * The editor's table of contents: a column beside the form from 1024px, one row above it below that.
 * The row never scrolls sideways: links that do not fit wait behind "อีก N" (a menu of the other sections).
 */
export default function TocNav({ items, current, onPick, label }: { items: TocItem[]; current: string; onPick: (id: string) => void; label: string }) {
  const row = useMediaQuery('(max-width: 1023px)');
  const navRef = useRef<HTMLElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const [size, setSize] = useState<{ widths: number[]; available: number } | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  // The hidden copy holds every link at its real width; the row's width decides how many fit.
  useLayoutEffect(() => {
    const nav = navRef.current;
    const measure = measureRef.current;
    if (!row || !nav || !measure) return;
    const read = () => {
      const style = getComputedStyle(nav);
      const available = nav.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
      const widths = Array.from(measure.children).map((child) => (child as HTMLElement).offsetWidth);
      setSize((old) => (old && old.available === available && old.widths.join() === widths.join() ? old : { widths, available }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(nav);
    Array.from(measure.children).forEach((child) => observer.observe(child));
    return () => observer.disconnect();
  }, [row]);

  const { shown, hidden } = row ? splitToc(items, current, size?.widths, size?.available) : { shown: items, hidden: [] as TocItem[] };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]'));
    const index = links.indexOf(document.activeElement as HTMLAnchorElement);
    const move = (next: number) => {
      event.preventDefault();
      links[(next + links.length) % links.length]?.focus();
    };
    if (event.key === 'ArrowDown') move(index + 1);
    else if (event.key === 'ArrowUp') move(index - 1);
    else if (event.key === 'Tab') setMenuOpen(false);
  };

  return (
    <nav className="ka-toc" aria-label={label} ref={navRef}>
      {row && (
        <div className="ka-toc__measure" ref={measureRef} aria-hidden="true">
          {items.map((item) => (
            <span key={item.id} className="ka-toc__link">{item.label}</span>
          ))}
        </div>
      )}
      {shown.map((item) => (
        <a key={item.id} className="ka-toc__link" href={`#${item.id}`} aria-current={current === item.id ? 'location' : undefined} onClick={() => onPick(item.id)}>
          {item.label}
        </a>
      ))}
      {hidden.length > 0 && (
        <>
          <button
            ref={moreRef}
            type="button"
            className="ka-toc__more numeric"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`ส่วนอื่น อีก ${hidden.length} ส่วน`}
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" d="M19 9l-7 7-7-7" /></svg>
            อีก {hidden.length}
          </button>
          <Popover open={menuOpen} onClose={() => setMenuOpen(false)} anchorRef={moreRef} title="ส่วนอื่น" align="end" width={240}>
            <div
              role="menu"
              aria-label="ส่วนอื่น"
              className="ka-menu"
              onKeyDown={onMenuKey}
              ref={(node) => {
                if (node && !node.contains(document.activeElement)) node.querySelector<HTMLAnchorElement>('[role="menuitem"]')?.focus();
              }}
            >
              {hidden.map((item) => (
                <a
                  key={item.id}
                  role="menuitem"
                  href={`#${item.id}`}
                  className="ka-menu__item"
                  onClick={() => {
                    setMenuOpen(false);
                    onPick(item.id);
                  }}
                >
                  {item.label}
                </a>
              ))}
            </div>
          </Popover>
        </>
      )}
    </nav>
  );
}
