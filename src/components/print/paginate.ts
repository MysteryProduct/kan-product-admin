/**
 * Page a printed table by measured row heights (TASK-0409 R3, vault/architecture/pdf-documents.md).
 * Never by a fixed row count: one long Thai name can wrap to five lines.
 */

export interface PageRooms {
  /** Height left for table rows on the first page, after its header, the table head and the footer. */
  first: number;
  /** The same for every later page, under the short continuation header. */
  next: number;
}

export interface PaginateInput {
  /** Measured height of each row, in order. */
  rows: number[];
  rooms: PageRooms;
  /** Height the closing block (totals, words, notes, signatures and their gaps) needs on the last page. */
  closing: number;
  /** The closing block never stands with fewer rows than this (fewer when the document has fewer). */
  minRowsWithClosing?: number;
}

export interface PaginateResult {
  /** Row indexes on each page; always at least one page. */
  pages: number[][];
  /** Rows taller than a whole page; each stands alone on its page and is cut by the sheet. */
  tooTall: number[];
  /**
   * The last page cannot hold its rows and the closing block (a very long note): that page must flow past
   * its sheet instead of clipping it (TASK-0409 F3).
   */
  closingTooTall: boolean;
}

export function paginate({
  rows,
  rooms,
  closing,
  minRowsWithClosing = 2,
}: PaginateInput): PaginateResult {
  const pages: number[][] = [];
  const tooTall: number[] = [];
  let current: number[] = [];
  let used = 0;
  const room = () => (pages.length ? rooms.next : rooms.first);

  rows.forEach((height, index) => {
    if (height > rooms.next && height > rooms.first) tooTall.push(index);
    if (current.length && used + height > room()) {
      pages.push(current);
      current = [];
      used = 0;
    }
    current.push(index);
    used += height;
  });

  // The last page must also hold the closing block; if it does not, its last rows go with it to a new page.
  if (current.length && used + closing > room()) {
    const moved = current.splice(-Math.min(minRowsWithClosing, current.length));
    if (current.length) pages.push(current);
    current = moved;
  }
  // The closing block never stands with fewer rows than asked while the page before can give some that fit.
  const sum = (indexes: number[]) =>
    indexes.reduce((total, index) => total + rows[index], 0);
  while (current.length < minRowsWithClosing && pages.length) {
    const previous = pages[pages.length - 1];
    const borrowed = previous[previous.length - 1];
    if (previous.length <= minRowsWithClosing) break;
    if (sum(current) + rows[borrowed] + closing > rooms.next) break;
    current.unshift(previous.pop() as number);
  }
  pages.push(current);
  const lastRoom = pages.length > 1 ? rooms.next : rooms.first;
  return { pages, tooTall, closingTooTall: sum(current) + closing > lastRoom };
}
