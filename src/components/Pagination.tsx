import React from 'react';
import { PaginationMeta } from '@/types/pagination';

interface PaginationProps {
    meta: PaginationMeta | null;
    currentPage: number;
    onPageChange: (page: number) => void;
    /** ‹ 1 2 3 … N ›: the first and last page, the current one and its neighbours, "…" for the rest. */
    compact?: boolean;
}

export type PageItem = { page: number; far: boolean } | 'gap';

/**
 * The buttons of a compact pager. Page 1 of 17 gives 1 2 3 … 17 and page 9 gives 1 … 8 9 10 … 17; a single
 * missing page is shown instead of "…". `far` marks the third page next to an end, which phones may hide.
 */
export function compactPages(current: number, last: number): PageItem[] {
    const keep = new Set([1, last, current - 1, current, current + 1]);
    const extra = current <= 1 ? 3 : current >= last ? last - 2 : null;
    if (extra !== null) keep.add(extra);
    const pages = [...keep].filter((page) => page >= 1 && page <= last).sort((a, b) => a - b);
    const items: PageItem[] = [];
    pages.forEach((page, index) => {
        const before = pages[index - 1];
        if (before !== undefined && page - before === 2) items.push({ page: before + 1, far: false });
        else if (before !== undefined && page - before > 2) items.push('gap');
        items.push({ page, far: page === extra && page !== 1 && page !== last });
    });
    return items;
}

const Pagination: React.FC<PaginationProps> = ({
    meta,
    currentPage,
    onPageChange,
    compact = false,
}) => {
    if (!meta || meta.total === 0) return null;
    // One page needs no page buttons; say that everything is shown instead.
    if (meta.last_page <= 1) {
        return <p className="ka-pager__all numeric">แสดงครบ {meta.total.toLocaleString('th-TH')} รายการ</p>;
    }

    return (
        <nav aria-label="เปลี่ยนหน้า">
            <ul className="ka-pager__pages flex-wrap justify-center">
                {/* ปุ่มย้อนกลับ: ปิดใช้งานถ้าอยู่หน้าแรก */}
                <li>
                    <button
                        type="button"
                        className="ka-page"
                        onClick={() => onPageChange(currentPage - 1)}
                        disabled={currentPage === 1}
                        aria-label="หน้าก่อนหน้า"
                    >
                        <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
                        </svg>
                    </button>
                </li>

                {/* แสดงปุ่มตัวเลขหน้า */}
                {(compact
                    ? compactPages(currentPage, meta.last_page)
                    : Array.from({ length: meta.last_page }, (_, i) => ({ page: i + 1, far: false }))
                ).map((item, index) => item === 'gap' ? (
                    <li key={`gap-${index}`} aria-hidden="true">
                        <span className="ka-page ka-page--gap">…</span>
                    </li>
                ) : (
                    <li key={item.page} data-far={item.far || undefined}>
                        <button
                            type="button"
                            onClick={() => onPageChange(item.page)}
                            className="ka-page"
                            aria-label={`หน้า ${item.page}`}
                            aria-current={currentPage === item.page ? 'page' : undefined}
                        >
                            {item.page}
                        </button>
                    </li>
                ))}

                {/* ปุ่มถัดไป: ปิดใช้งานถ้าอยู่หน้าสุดท้าย */}
                <li>
                    <button
                        type="button"
                        className="ka-page"
                        onClick={() => onPageChange(currentPage + 1)}
                        disabled={currentPage === meta.last_page}
                        aria-label="หน้าถัดไป"
                    >
                        <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                        </svg>
                    </button>
                </li>
            </ul>
        </nav>
    );
};

export default Pagination;
