/** Space kept between the panel and the window edge. */
export const POPOVER_EDGE = 8;
/** Space between the panel and the button that opens it. */
export const POPOVER_GAP = 6;

export interface PopoverPlacementInput {
  viewportWidth: number;
  viewportHeight: number;
  /** The opening button's `getBoundingClientRect()`. */
  anchor: { top: number; bottom: number; left: number; right: number };
  panelWidth: number;
  /** The panel's height with no inline `max-height`, so already capped by its CSS `max-height`. */
  panelHeight: number;
  align: 'start' | 'end';
}

export interface PopoverPlacement {
  top: number;
  left: number;
  /** Set only when the panel fits on neither side: the space on the side it opens to. */
  maxHeight: number | null;
  side: 'below' | 'above';
}

/**
 * Below the button when it fits, else above when that fits. When neither side fits, the panel opens
 * on the side with more room (below on a tie) and is limited to that room, so it never covers the
 * button and its body scrolls instead of running off the screen.
 */
export function placePopover({
  viewportWidth,
  viewportHeight,
  anchor,
  panelWidth,
  panelHeight,
  align,
}: PopoverPlacementInput): PopoverPlacement {
  const preferredLeft = align === 'end' ? anchor.right - panelWidth : anchor.left;
  const maxLeft = viewportWidth - panelWidth - POPOVER_EDGE;
  const left = Math.max(POPOVER_EDGE, Math.min(preferredLeft, maxLeft));

  const below = viewportHeight - POPOVER_EDGE - (anchor.bottom + POPOVER_GAP);
  const above = anchor.top - POPOVER_GAP - POPOVER_EDGE;

  if (panelHeight <= below) return { top: anchor.bottom + POPOVER_GAP, left, maxHeight: null, side: 'below' };
  if (panelHeight <= above) {
    return { top: anchor.top - POPOVER_GAP - panelHeight, left, maxHeight: null, side: 'above' };
  }
  if (above > below) {
    const maxHeight = Math.max(0, above);
    return { top: anchor.top - POPOVER_GAP - maxHeight, left, maxHeight, side: 'above' };
  }
  return { top: anchor.bottom + POPOVER_GAP, left, maxHeight: Math.max(0, below), side: 'below' };
}
