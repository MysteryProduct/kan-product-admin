'use client';

import { useRef, useState, type ReactNode } from 'react';
import FilterChip, { type FilterChipOption } from '@/components/FilterChip';
import Popover from '@/components/Popover';
import BottomSheet from '@/components/BottomSheet';
import DateField from '@/components/DateField';
import { useIsPhone } from '@/hooks/useMediaQuery';
import { formatThaiDate } from '@/lib/date-format';
import { toIsoDate, type ViewMode } from '../board-model';

export type JobType = 'all' | 'website' | 'purchase' | 'custom';
export const TYPE_FILTER_OPTIONS = [{ value: 'website', label: 'ขายบน Website' }, { value: 'purchase', label: 'ตามคำสั่งซื้อ' }, { value: 'custom', label: 'สินค้า Custom' }];

interface FilterBarProps {
	isLoading: boolean;
	hasLoaded: boolean;
	viewMode: ViewMode;
	/** Below 640px the search field shows only after the search button in the page header is pressed. */
	searchOpen: boolean;
	searchText: string;
	setSearchText: (value: string) => void;
	dateStart: string;
	dateEnd: string;
	setDateStart: (value: string) => void;
	setDateEnd: (value: string) => void;
	/** The range picker; the page opens it too ("เลือกช่วงวัน" under the 300-job notice). */
	rangeOpen: boolean;
	setRangeOpen: (open: boolean) => void;
	assigneeOptions: FilterChipOption[];
	selectedAssignee: string;
	setSelectedAssignee: (value: string) => void;
	selectedType: JobType;
	setSelectedType: (value: JobType) => void;
	sortDirection: 'ASC' | 'DESC';
	setSortDirection: (update: (value: 'ASC' | 'DESC') => 'ASC' | 'DESC') => void;
	/** Jobs the open view shows with these filters, for the phone sheet's "แสดง N รายการ"; unset while loading. */
	resultCount?: number;
	/** "อัปเดตล่าสุด HH:MM", the pause button and "มีงานใหม่ N งาน · แสดง" (P9). */
	refresh: ReactNode;
}

const MONTH_YEAR = new Intl.DateTimeFormat('th-TH', { month: 'short', year: 'numeric' });

/** "ต.ค. 2569" for a whole calendar month, otherwise the two dates. */
export const rangeText = (start: string, end: string) => {
	if (start && end) {
		const first = new Date(`${start}T00:00:00`);
		const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
		if (first.getDate() === 1 && end === toIsoDate(last)) return MONTH_YEAR.format(first);
		return `${formatThaiDate(start)} – ${formatThaiDate(end)}`;
	}
	if (start) return `ตั้งแต่ ${formatThaiDate(start)}`;
	if (end) return `ถึง ${formatThaiDate(end)}`;
	return 'ทุกวันเป้าหมาย';
};

/** How many chips narrow the jobs: the date range (not on the calendar), the person and the type. */
export const activeFilterCount = (viewMode: ViewMode, dateStart: string, dateEnd: string, assignee: string, type: string) =>
	(viewMode !== 'calendar' && (dateStart || dateEnd) ? 1 : 0) + (assignee !== 'all' ? 1 : 0) + (type !== 'all' ? 1 : 0);

const PRESETS = [
	{ label: 'วันนี้', days: 0 },
	{ label: '7 วัน', days: 6 },
	{ label: 'เดือนนี้', days: -1 },
];

/**
 * Search, target-date range with presets, assignee, type and sort as chips that wrap, never scroll (P3).
 * Below 640px the chips sit behind "ตัวกรอง (N)", a bottom sheet "ตัวกรองและการเรียง". The calendar has
 * no date chip or sort. The row ends with the auto-refresh status (P9).
 */
export default function FilterBar({ isLoading, hasLoaded, viewMode, searchOpen, searchText, setSearchText, dateStart, dateEnd, setDateStart, setDateEnd, rangeOpen, setRangeOpen, assigneeOptions, selectedAssignee, setSelectedAssignee, selectedType, setSelectedType, sortDirection, setSortDirection, refresh, resultCount }: FilterBarProps) {
	const isPhone = useIsPhone();
	const [sheetOpen, setSheetOpen] = useState(false);
	const rangeChipRef = useRef<HTMLButtonElement | null>(null);
	const range = rangeText(dateStart, dateEnd);
	const filterCount = activeFilterCount(viewMode, dateStart, dateEnd, selectedAssignee, selectedType);
	const sortText = sortDirection === 'ASC' ? 'ใกล้ถึงกำหนดก่อน' : 'ไกลถึงกำหนดก่อน';

	// In the phone sheet each chip gets its name above it.
	const group = (label: string, control: ReactNode) =>
		isPhone ? (
			<div className="ka-jo-fsheet__group">
				<span className="ka-jo-fsheet__label">{label}</span>
				{control}
			</div>
		) : (
			control
		);

	const chips = (
		<>
			{viewMode !== 'calendar' &&
				group(
					'ช่วงวันเป้าหมาย',
					<button ref={rangeChipRef} type="button" className="ka-chip" data-active={dateStart || dateEnd ? true : undefined} aria-haspopup="dialog" aria-expanded={rangeOpen} aria-label={`ช่วงวันเป้าหมาย ${range}`} onClick={() => setRangeOpen(!rangeOpen)}>
						<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h14v14H5zM5 10h14M9 4v4M15 4v4" /></svg>
						{range}
					</button>,
				)}
			{group('ผู้รับผิดชอบ', <FilterChip label="ผู้รับผิดชอบ" single options={assigneeOptions} selected={selectedAssignee === 'all' ? [] : [selectedAssignee]} onChange={(values) => setSelectedAssignee(values[0] ?? 'all')} resultCount={resultCount} />)}
			{group('ประเภท', <FilterChip label="ประเภท" single options={TYPE_FILTER_OPTIONS} selected={selectedType === 'all' ? [] : [selectedType]} onChange={(values) => setSelectedType((values[0] as JobType | undefined) ?? 'all')} resultCount={resultCount} />)}
			{viewMode !== 'calendar' &&
				group(
					'เรียงลำดับ',
					<button type="button" className="ka-chip ka-jo-sort" aria-label={`เรียงตามวันเป้าหมาย: ${sortText} กดเพื่อสลับ`} onClick={() => setSortDirection((value) => (value === 'ASC' ? 'DESC' : 'ASC'))}>
						<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" d="M4 7h16M7 12h10M10 17h4" /></svg>
						{sortText}
					</button>,
				)}
		</>
	);

	return (
		<div className="ka-jo-fbar" aria-busy={isLoading}>
			<p role="status" className="sr-only">{isLoading && hasLoaded ? 'กำลังโหลดงานผลิต' : ''}</p>
			<div className="ka-input-wrap ka-jo-fbar__search" data-open={searchOpen || searchText ? true : undefined}>
				<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
				<input id="jo-search" type="search" className="ka-input" aria-label="ค้นหางานผลิต" placeholder="ชื่องาน สินค้า เลข JO หรือรหัส CU/SO" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
			</div>
			<div className="ka-jo-fbar__chips">
				{isPhone ? (
					<button type="button" className="ka-btn ka-jo-fbar__open numeric" aria-haspopup="dialog" aria-expanded={sheetOpen} onClick={() => setSheetOpen(true)}>
						<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M3 4h18l-7 8.5V19l-4 2v-8.5z" /></svg>
						ตัวกรอง ({filterCount})
					</button>
				) : (
					chips
				)}
				<span className="ka-jo-fbar__refresh">{refresh}</span>
			</div>
			<BottomSheet
				isOpen={isPhone && sheetOpen}
				onClose={() => setSheetOpen(false)}
				title="ตัวกรองและการเรียง"
				footer={<button type="button" className="ka-btn w-full" onClick={() => setSheetOpen(false)}>ปิด</button>}
			>
				<div className="ka-jo-fsheet">{chips}</div>
			</BottomSheet>
			<Popover
				open={rangeOpen && viewMode !== 'calendar'}
				onClose={() => setRangeOpen(false)}
				anchorRef={rangeChipRef}
				title="เลือกช่วงวันเป้าหมาย"
				width={320}
				footer={
					<>
						<button type="button" className="ka-btn ka-btn--ghost ka-btn--sm" onClick={() => { setDateStart(''); setDateEnd(''); }}>ล้าง</button>
						<button type="button" className="ka-btn ka-btn--primary ka-btn--sm" onClick={() => setRangeOpen(false)}>ใช้ช่วงนี้</button>
					</>
				}
			>
				<div className="grid gap-3 p-1">
					<div className="flex flex-wrap gap-2">
						{PRESETS.map((preset) => (
							<button
								key={preset.label}
								type="button"
								className="ka-chip"
								onClick={() => {
									const now = new Date();
									if (preset.days === -1) {
										setDateStart(toIsoDate(new Date(now.getFullYear(), now.getMonth(), 1)));
										setDateEnd(toIsoDate(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
									} else {
										setDateStart(toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() - preset.days)));
										setDateEnd(toIsoDate(now));
									}
								}}
							>
								{preset.label}
							</button>
						))}
					</div>
					<label className="ka-field"><span className="ka-label">ตั้งแต่</span><DateField label="ตั้งแต่" value={dateStart} presets={[]} onChange={setDateStart} /></label>
					<label className="ka-field"><span className="ka-label">ถึง</span><DateField label="ถึง" value={dateEnd} min={dateStart || undefined} presets={[]} onChange={setDateEnd} /></label>
				</div>
			</Popover>
		</div>
	);
}
