'use client';

import { useEffect, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import BottomSheet from '@/components/BottomSheet';
import { useIsPhone } from '@/hooks/useMediaQuery';
import { placePopover } from '@/lib/popover-position';

const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Open desktop panels, oldest first. A panel opened from inside another (a DateField calendar in a filter
// panel) is portalled to the body, so it is not inside the outer panel's element: the stack is how the outer
// panel knows a click there is not outside it, and how Esc closes only the top panel (TASK-0392 D5).
const openPanels: HTMLElement[] = [];

interface PopoverProps {
  open: boolean;
  onClose: () => void;
  /** The button that opens it; clicks on it are not "outside", and focus returns to it. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Names the panel for screen readers and is the heading of the bottom sheet on phones. */
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  align?: 'start' | 'end';
  width?: number;
  /** `menu` skips the automatic focus: the menu moves focus to its own first item. */
  role?: 'dialog' | 'menu';
}

/**
 * A panel anchored to a button. Esc and a click outside close it. Below 640px it is a
 * bottom sheet instead, because an anchored panel cannot fit a thumb or a phone screen.
 */
export default function Popover({ open, onClose, anchorRef, title, children, footer, align = 'start', width = 280, role = 'dialog' }: PopoverProps) {
  const isPhone = useIsPhone();
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  // Placed straight on the element, before paint, so it never flashes at the wrong spot.
  useLayoutEffect(() => {
    if (!open || isPhone) return;
    const place = (event?: Event) => {
      const anchor = anchorRef.current;
      const panel = panelRef.current;
      const body = bodyRef.current;
      if (!anchor || !panel || !body) return;
      // Scrolling inside the panel does not move the button.
      if (event?.type === 'scroll' && event.target instanceof Node && panel.contains(event.target)) return;
      // The height the panel wants: its CSS cap read with the inline limit lifted for a style read only,
      // and its content read from the body's scroll height. Lifting the limit through a layout instead
      // would let the browser reset the body's scroll position, which jumped every scroll to the top.
      const limit = panel.style.maxHeight;
      panel.style.maxHeight = '';
      const cap = parseFloat(getComputedStyle(panel).maxHeight);
      panel.style.maxHeight = limit;
      const content = panel.offsetHeight - body.clientHeight + body.scrollHeight;
      const spot = placePopover({
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        anchor: anchor.getBoundingClientRect(),
        panelWidth: panel.offsetWidth,
        panelHeight: Number.isNaN(cap) ? content : Math.min(content, cap),
        align,
      });
      panel.style.left = `${spot.left}px`;
      panel.style.top = `${spot.top}px`;
      panel.style.maxHeight = spot.maxHeight === null ? '' : `${spot.maxHeight}px`;
    };
    place();
    // Content can change height while open (the calendar's month grid, a list that loads). Placing in the
    // next frame keeps the size change it may cause out of this observer's own delivery loop.
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => place());
    });
    if (panelRef.current) observer.observe(panelRef.current);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, isPhone, align, anchorRef]);

  useEffect(() => {
    if (!open || isPhone) return;
    const panel = panelRef.current;
    const anchor = anchorRef.current;
    if (role === 'dialog') panel?.querySelector<HTMLElement>(FOCUSABLE)?.focus();
    if (panel) openPanels.push(panel);
    const above = () => {
      const index = panel ? openPanels.indexOf(panel) : -1;
      return index < 0 ? [] : openPanels.slice(index + 1);
    };

    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panel?.contains(target) || anchor?.contains(target)) return;
      if (above().some((upper) => upper.contains(target))) return;
      onCloseRef.current();
    };
    // Capture phase: Esc closes this panel only, not the dialog it may sit in, nor a panel under it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (above().length > 0) return;
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
      if (panel && openPanels.includes(panel)) openPanels.splice(openPanels.indexOf(panel), 1);
      const active = document.activeElement;
      if ((!active || active === document.body || panel?.contains(active)) && anchor?.isConnected) anchor.focus();
    };
  }, [open, isPhone, role, anchorRef]);

  // On a phone the sheet's Modal records the focused element as its opener, but a menu has already moved
  // focus to its first item by then, so that record is lost on close. Hand focus back to the anchor here.
  useEffect(() => {
    if (!open || !isPhone) return;
    const anchor = anchorRef.current;
    return () => {
      const active = document.activeElement;
      if ((!active || active === document.body) && anchor?.isConnected) anchor.focus();
    };
  }, [open, isPhone, anchorRef]);

  if (!open) return null;

  if (isPhone) {
    return (
      <BottomSheet isOpen onClose={onClose} title={title} footer={footer}>
        {children}
      </BottomSheet>
    );
  }

  return createPortal(
    <div
      ref={panelRef}
      role={role === 'menu' ? 'menu' : 'dialog'}
      aria-label={title}
      className="ka-popover"
      style={{ width }}
    >
      <div ref={bodyRef} className="ka-popover__body">{children}</div>
      {footer && <div className="ka-popover__foot">{footer}</div>}
    </div>,
    document.body,
  );
}
