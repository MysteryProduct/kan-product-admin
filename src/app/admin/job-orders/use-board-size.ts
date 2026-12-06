import { useSyncExternalStore } from 'react';
import type { BoardSize } from './board-model';

// The board's breakpoints, the same as the data-lg/md/sm rules in job-orders.css. CSS alone decides which
// columns show; this only tells the page whether a card holding a completion block is still on screen (P9).
const WIDE = '(min-width: 1024px)';
const MEDIUM = '(min-width: 640px)';

const subscribe = (onChange: () => void) => {
	const queries = [window.matchMedia(WIDE), window.matchMedia(MEDIUM)];
	queries.forEach((query) => query.addEventListener('change', onChange));
	return () => queries.forEach((query) => query.removeEventListener('change', onChange));
};
const read = (): BoardSize => (window.matchMedia(WIDE).matches ? 'lg' : window.matchMedia(MEDIUM).matches ? 'md' : 'sm');

/** The board's size class: lg ≥1024, md 640 to under 1024, sm under 640 (the same ranges as the CSS). */
export const useBoardSize = () => useSyncExternalStore(subscribe, read, (): BoardSize => 'lg');
