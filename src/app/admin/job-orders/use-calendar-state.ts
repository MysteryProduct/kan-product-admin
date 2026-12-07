import { useMemo, useState } from 'react';
import { bangkokDayKey, calendarGridRange, parseCalendarMonth, toIsoDate } from './board-model';

const monthOf = (dayKey: string) => dayKey.slice(0, 7);

/**
 * The calendar's month, the day that holds its one tab stop (moved by the arrow keys) and the day whose
 * drawer is open (TASK-0381 K3). Moving to a day of another month moves the month with it.
 */
export function useCalendarState() {
	const todayKey = bangkokDayKey(new Date()) ?? toIsoDate(new Date());
	const [calendarMonth, setCalendarMonth] = useState(() => monthOf(todayKey));
	const [selectedDay, setSelectedDay] = useState(todayKey);
	const [openDay, setOpenDay] = useState<string | null>(null);

	const monthDate = useMemo(() => parseCalendarMonth(calendarMonth), [calendarMonth]);
	// Every day the grid shows is loaded, the days of the months around it too (ScrCalendar).
	const monthRange = useMemo(() => calendarGridRange(monthDate), [monthDate]);

	const selectDay = (dayKey: string) => {
		setSelectedDay(dayKey);
		if (monthOf(dayKey) !== calendarMonth) setCalendarMonth(monthOf(dayKey));
	};

	// The tab stop follows the month: to today in the current month, otherwise to the 1st.
	const moveMonth = (direction: -1 | 1) => {
		const next = new Date(monthDate.getFullYear(), monthDate.getMonth() + direction, 1);
		const key = toIsoDate(next).slice(0, 7);
		setCalendarMonth(key);
		setSelectedDay(key === monthOf(todayKey) ? todayKey : `${key}-01`);
	};

	const goToday = () => selectDay(todayKey);

	/**
	 * K3: a day chosen by click, Enter or Space opens its drawer and takes the tab stop. The month stays: a day of the
	 * month before or after is in the grid already, so closing the drawer finds its cell where it was.
	 */
	const openDayDrawer = (dayKey: string) => {
		setSelectedDay(dayKey);
		setOpenDay(dayKey);
	};

	return { todayKey, monthDate, monthRange, selectedDay, selectDay, moveMonth, goToday, openDay, openDayDrawer, closeDay: () => setOpenDay(null) };
}
