'use client';

import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import Popover from '@/components/Popover';
import { useIsPhone } from '@/hooks/useMediaQuery';
import { count, STATUS_META, type StatusTab } from '../board-model';
import { splitStatusTabs, STATUS_TABS } from '../job-helpers';

const MORE_WIDTH = 84;
const GAP = 4;

function TabLabel({ tab, n }: { tab: StatusTab; n: number }) {
	return (
		<>
			<span className="ka-jo-tab__dot" style={{ background: STATUS_META[tab].color }} aria-hidden="true" />
			{STATUS_META[tab].label}
			<span className="ka-jo-tab__n numeric">{count(n)}</span>
		</>
	);
}

/**
 * P2: status tabs with the count left after the other filters; they filter the list and the calendar.
 * The row never scrolls: tabs that do not fit wait behind "อีก N" (a menu of radio items). Below 640px it
 * shows "ทั้งหมด" and "เลยกำหนด", or the tab picked from the menu in the second place.
 */
export default function StatusTabs({ value, counts, onChange }: { value: StatusTab; counts: Record<StatusTab, number>; onChange: (tab: StatusTab) => void }) {
	const isPhone = useIsPhone();
	const rowRef = useRef<HTMLDivElement>(null);
	const measureRef = useRef<HTMLDivElement>(null);
	const moreRef = useRef<HTMLButtonElement>(null);
	const [size, setSize] = useState<{ widths: number[]; available: number } | null>(null);
	const [menuOpen, setMenuOpen] = useState(false);

	// The hidden copy holds every tab at its real width; the row's width decides how many fit. The copy is
	// read again whenever a count changes (a longer number widens its tab) and whenever a tab itself
	// resizes (a web font arriving), not only when the row does.
	const countsKey = STATUS_TABS.map((tab) => counts[tab]).join();
	useLayoutEffect(() => {
		const row = rowRef.current;
		const measure = measureRef.current;
		if (!row || !measure) return;
		const read = () => {
			const widths = Array.from(measure.children).map((child) => (child as HTMLElement).offsetWidth);
			const available = row.clientWidth;
			setSize((old) => (old && old.available === available && old.widths.join() === widths.join() ? old : { widths, available }));
		};
		read();
		const observer = new ResizeObserver(read);
		observer.observe(row);
		Array.from(measure.children).forEach((child) => observer.observe(child));
		return () => observer.disconnect();
	}, [countsKey]);

	const { shown, hidden } = splitStatusTabs({ selected: value, phone: isPhone, widths: size?.widths, available: size?.available, moreWidth: MORE_WIDTH, gap: GAP });

	const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
		const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
		const index = items.indexOf(document.activeElement as HTMLButtonElement);
		const move = (next: number) => {
			event.preventDefault();
			items[(next + items.length) % items.length]?.focus();
		};
		if (event.key === 'ArrowDown') move(index + 1);
		else if (event.key === 'ArrowUp') move(index - 1);
		else if (event.key === 'Tab') setMenuOpen(false);
	};

	return (
		<div className="ka-jo-tabs" ref={rowRef}>
			<div className="ka-jo-tabs__measure" ref={measureRef} aria-hidden="true">
				{STATUS_TABS.map((tab) => (
					<span key={tab} className="ka-jo-tab"><TabLabel tab={tab} n={counts[tab]} /></span>
				))}
			</div>
			<div className="ka-jo-tabs__list" role="tablist" aria-label="กรองตามสถานะ">
				{shown.map((tab) => (
					<button key={tab} type="button" role="tab" aria-selected={value === tab} className="ka-jo-tab" onClick={() => onChange(tab)}>
						<TabLabel tab={tab} n={counts[tab]} />
					</button>
				))}
			</div>
			{hidden.length > 0 && (
				<>
					<button
						ref={moreRef}
						type="button"
						className="ka-jo-tabs__more numeric"
						aria-haspopup="menu"
						aria-expanded={menuOpen}
						aria-label={`สถานะอื่น อีก ${hidden.length} รายการ`}
						onClick={() => setMenuOpen((open) => !open)}
					>
						<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" d="M19 9l-7 7-7-7" /></svg>
						อีก {hidden.length}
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
							{hidden.map((tab) => (
								<button
									key={tab}
									type="button"
									role="menuitemradio"
									aria-checked={value === tab}
									className="ka-menu__item ka-jo-tabs__item"
									onClick={() => {
										setMenuOpen(false);
										onChange(tab);
									}}
								>
									<TabLabel tab={tab} n={counts[tab]} />
								</button>
							))}
						</div>
					</Popover>
				</>
			)}
		</div>
	);
}
