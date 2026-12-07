'use client';

import { BOARD_COLUMNS, BOARD_LAYOUT_START, mediumColumns, type ViewMode } from '../board-model';

/** Placeholder shapes of the open view while its first load runs. */
export function ViewSkeleton({ viewMode }: { viewMode: ViewMode }) {
	if (viewMode === 'list') {
		return (
			<section className="ka-card ka-jo-list" aria-busy="true" aria-label="กำลังโหลดรายการงานผลิต">
				{[0, 1, 2, 3, 4].map((row) => (
					<div key={row} className="ka-jo-row ka-jo-row--skel"><span className="ka-skel" style={{ height: 20 }} /><span className="ka-skel ka-jo-row__type" style={{ height: 20 }} /><span className="ka-skel ka-jo-row__qty" style={{ height: 20 }} /><span className="ka-skel ka-jo-row__due" style={{ height: 20 }} /><span className="ka-skel ka-jo-row__own" style={{ height: 20 }} /><span className="ka-skel" style={{ height: 32 }} /></div>
				))}
			</section>
		);
	}
	if (viewMode === 'calendar') {
		return (
			// The month alone at full width, as the calendar draws it (TASK-0381 K1: no day panel beside or under it).
			<div className="ka-jo-cal ka-jo-cal--skel" aria-busy="true" aria-label="กำลังโหลดปฏิทินงานผลิต">
				<span className="ka-skel" style={{ height: 520 }} />
			</div>
		);
	}
	// The columns of the board's opening layout (TASK-0379): three and the folded "ยกเลิก" on wide screens,
	// the first two at Medium, the first one on phones.
	const medium = mediumColumns(BOARD_LAYOUT_START.colStart);
	return (
		<div className="ka-jo-board">
			<div className="ka-board" aria-busy="true" aria-label="กำลังโหลดบอร์ดงานผลิต">
				{BOARD_COLUMNS.map((column) => (
					<section
						key={column.key}
						className="ka-col"
						data-lg={column.key === 'cancelled' ? 'off' : undefined}
						data-md={medium.includes(column.key) ? undefined : 'off'}
						data-sm={BOARD_LAYOUT_START.mobileCol === column.key ? undefined : 'off'}
						style={{ ['--c' as string]: column.color }}
					>
						<div className="ka-col__head"><span className="ka-col__dot" aria-hidden="true" /><span className="ka-col__name">{column.label}</span></div>
						<div className="ka-col__list">
							<span className="ka-skel" style={{ height: 96 }} />
							<span className="ka-skel" style={{ height: 96 }} />
						</div>
					</section>
				))}
				<span className="ka-col-fold ka-skel" aria-hidden="true" />
			</div>
		</div>
	);
}

/** Nothing has a target date in the chosen range. */
export function NoJobsState({ canAdd, onCreate }: { canAdd: boolean; onCreate: () => void }) {
	return (
		<div className="ka-card ka-empty">
			<span className="ka-empty__art" aria-hidden="true">
				<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 5h4v14H4zM10 5h4v9h-4zM16 5h4v12h-4z" /></svg>
			</span>
			<strong>ยังไม่มีงานผลิตในช่วงนี้</strong>
			<span>เลือกช่วงวันเป้าหมายอื่น หรือสร้างงานใหม่</span>
			{canAdd && <button type="button" className="ka-btn ka-btn--primary ka-empty__action" onClick={onCreate}>สร้างงานผลิต</button>}
		</div>
	);
}

/** Jobs exist in the range, but none pass the filters; says which filters are on. */
export function NoMatchState({ filters, onClear }: { filters: string[]; onClear: () => void }) {
	return (
		<div className="ka-card ka-empty" role="status">
			<span className="ka-empty__art" aria-hidden="true">
				<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
			</span>
			<strong>ไม่พบงานที่ตรงกับตัวกรอง</strong>
			{filters.length > 0 && <span>กรองอยู่: {filters.join(' · ')}</span>}
			<button type="button" className="ka-btn ka-empty__action" onClick={onClear}>ล้างตัวกรอง</button>
		</div>
	);
}

/** P4: a reload keeps the jobs on screen as they are and runs a thin bar above the view instead. */
export function LoadBar({ active }: { active: boolean }) {
	return (
		<div className="ka-jo-loadbar" data-active={active || undefined} role="progressbar" aria-label="กำลังโหลดงานผลิต" aria-hidden={!active}>
			<span />
		</div>
	);
}

/** P7: the range holds more jobs than the page shows. */
export function TruncatedNotice({ limit, onPickRange }: { limit: number; onPickRange?: () => void }) {
	return (
		<div className="ka-banner ka-jo-notice" role="status">
			<span className="ka-jo-notice__text numeric"><strong>แสดง {limit} งานแรกของช่วงนี้</strong> มีงานมากกว่านั้น เลือกช่วงวันเป้าหมายให้สั้นลงเพื่อดูครบ</span>
			{onPickRange && <button type="button" className="ka-btn ka-btn--sm" onClick={onPickRange}>เลือกช่วงวัน</button>}
		</div>
	);
}
