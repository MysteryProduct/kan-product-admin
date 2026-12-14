'use client';

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import ConfirmDialog from '@/components/ConfirmDialog';
import CancellationDialog from '@/components/CancellationDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { useToast } from '@/components/Toast';
import LoadErrorBanner from '@/components/LoadErrorBanner';
import JobOrderModel from '@/models/job-order';
import JobForm from './components/job-form';
import JobDetailDrawer from './components/detail-drawer';
import { CreateJobOrderDto, JobOrder } from '@/types/job-order';
import { useBoardSize } from './use-board-size';
import { BOARD_LAYOUT_START, cardDrawn, completionHoldsRefresh, count, DEFAULT_VISIBLE, dropsCardCompletion, getUserFromCookie, layoutAfterTab, mapStatusToLabel, PAGE_SIZE, STATUS_META, toggleCancelledColumn as toggleCancelled, type BoardLayout, type BoardStatus, type StatusTab } from './board-model';
import BoardView from './components/board-view';
import FilterBar, { type JobType, TYPE_FILTER_OPTIONS } from './components/filter-bar';
import StatusTabs from './components/status-tabs';
import OverdueBanner from './components/overdue-banner';
import { useViewMode } from './use-view-mode';
import { useBoardFilters } from './use-board-filters';
import CalendarView, { CalendarDayList, dayBackLabel, daySummary, dayTitle, jobsOfDay } from './components/calendar-view';
import ListView from './components/list-view';
import type { JobCardActions } from './components/job-card';
import ViewSwitch from './components/view-switch';
import { useStatusMoves } from './use-status-moves';
import { JOB_LIMIT, useJobOrders } from './use-job-orders';
import { useCalendarState } from './use-calendar-state';
import { usePageLinks } from './use-page-links';
import { useAutoRefresh } from './use-auto-refresh';
import { useFormLists } from './use-form-lists';
import { MoveStateContext } from './move-state';
import { clockText, completionToast, hasCardFields, removeJob, upsertJob, type JobActionKey } from './job-helpers';
import { LoadBar, NoJobsState, NoMatchState, TruncatedNotice, ViewSkeleton } from './components/view-states';

const jobOrderModel = new JobOrderModel();

interface DeleteState {
	job: JobOrder;
	busy: boolean;
	error: string | null;
}

const errorText = (error: unknown, fallback: string) => (error instanceof Error && error.message ? error.message : fallback);

export default function JobOrdersPage() {
	const { can } = usePermissions();
	const canView = can('job_orders', 'view');
	// The job order API checks job_orders only, so other menus' rights would only show buttons that fail.
	const canAdd = can('job_orders', 'add');
	const canEdit = can('job_orders', 'edit');
	const canDelete = can('job_orders', 'delete');
	const perms = useMemo(() => ({ canAdd, canEdit, canDelete }), [canAdd, canEdit, canDelete]);

	const user = useMemo(() => getUserFromCookie(), []);
	const toast = useToast();

	// TASK-0382: the one create/copy/edit form; `key` mounts it afresh for each opening.
	const [form, setForm] = useState<{ key: number; mode: 'create'; seed: Partial<CreateJobOrderDto> | null } | { key: number; mode: 'edit'; job: JobOrder } | null>(null);
	const formLists = useFormLists();
	// What opened the form, focused again after it closes (F10).
	const formOpener = useRef<HTMLElement | null>(null);
	// The job whose drawer is open; the list's copy is shown when it holds the job, so saves show at once.
	const [detailJob, setDetailJob] = useState<JobOrder | null>(null);
	const [searchText, setSearchText] = useState('');
	const [selectedAssignee, setSelectedAssignee] = useState('all');
	const [selectedType, setSelectedType] = useState<JobType>('all');
	const [statusTab, setStatusTab] = useState<StatusTab>('all');
	// Which board columns show: the folded cancelled column, the Medium pair and the phone column (B2–B5).
	const [boardLayout, setBoardLayout] = useState<BoardLayout>(BOARD_LAYOUT_START);
	const boardSize = useBoardSize();
	const [searchOpen, setSearchOpen] = useState(false);
	const [rangeOpen, setRangeOpen] = useState(false);
	const [linkError, setLinkError] = useState<string | null>(null);
	const [deleteState, setDeleteState] = useState<DeleteState | null>(null);
	// What opened the drawer, focused again after it closes: Modal restores focus too, but a click on the
	// scrim lets the browser move focus to the page after that.
	const detailOpener = useRef<HTMLElement | null>(null);
	const [viewMode, setViewMode, viewReady] = useViewMode();
	const [dateStart, setDateStart] = useState(() => {
		const now = new Date();
		return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
	});
	const [dateEnd, setDateEnd] = useState(() => {
		const now = new Date();
		const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
		return `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, '0')}-${String(last.getDate()).padStart(2, '0')}`;
	});
	const [sortDirection, setSortDirection] = useState<'ASC' | 'DESC'>('ASC');
	// Typing stays immediate; the board catches up at lower priority.
	const deferredSearchText = useDeferredValue(searchText);
	// "Load more" counts belong to one filter set and fall back to the default when the filters change.
	const filterKey = [deferredSearchText, selectedAssignee, selectedType, sortDirection, dateStart, dateEnd].join('|');
	const [visibleByFilter, setVisibleByFilter] = useState({ key: filterKey, counts: DEFAULT_VISIBLE });
	const columnVisible = visibleByFilter.key === filterKey ? visibleByFilter.counts : DEFAULT_VISIBLE;
	const calendar = useCalendarState();

	// The board and list show the chosen target-date range; the calendar shows its month. Whichever view
	// is open decides what is loaded, so switching back to the board reloads the board's range.
	const boardRange = useMemo(() => ({ start: dateStart, end: dateEnd }), [dateStart, dateEnd]);
	const activeRange = viewMode === 'calendar' ? calendar.monthRange : boardRange;
	const rangeRef = useRef(activeRange);
	useEffect(() => {
		rangeRef.current = activeRange;
	});

	// Nothing loads until the view is known, so a page opening on a remembered calendar asks once (P6).
	const { jobOrders, setJobOrders, truncated, isLoading, hasLoaded, loadError, loadedAt, fetchJobOrders, fetchQuietly, apply } = useJobOrders(jobOrderModel, activeRange, sortDirection, viewReady);

	const { assigneeOptions, filteredJobOrders, grouped, tabCounts, tabJobs } = useBoardFilters(jobOrders, deferredSearchText, selectedAssignee, selectedType, sortDirection, statusTab);

	/**
	 * P5: after a save the job is brought up to date on its own. A response that carries what the views
	 * read is used as it is; otherwise the job is read again by id; the whole range is reloaded only when
	 * that read fails.
	 */
	const refreshJob = useCallback(async (jobId: string, result?: unknown) => {
		const put = (job: JobOrder) => {
			setJobOrders((list) => upsertJob(list, job, rangeRef.current));
			setDetailJob((open) => (open && open.job_order_id === jobId ? job : open));
		};
		if (hasCardFields(result)) {
			put(result);
			return;
		}
		try {
			put(await jobOrderModel.getJobOrderById(jobId));
		} catch (error) {
			console.error('Reading the saved job failed; reloading the range:', error);
			void fetchJobOrders();
		}
	}, [setJobOrders, fetchJobOrders]);

	const onSaved = (job: JobOrder, status: BoardStatus, result: unknown, quantities?: { qty: number; defectQty: number }) => {
		toast({ message: status === 'completed' && quantities ? completionToast(job.job_order_code, quantities.qty, quantities.defectQty) : `ย้าย ${job.job_order_code} ไป ${mapStatusToLabel(status)} แล้ว` });
		if (status === 'cancelled') setDetailJob((open) => (open && open.job_order_id === job.job_order_id ? null : open));
		void refreshJob(job.job_order_id, result);
	};

	const moves = useStatusMoves({
		jobOrderModel,
		jobOrders,
		setJobOrders,
		employeeId: user?.employee_id,
		openDetail: (job) => setDetailJob(job),
		onSaved,
	});
	const { draggingJobId, setDraggingJobId, dragOverColumn, setDragOverColumn, moveState, completion, pendingCancelJob, setPendingCancelJob } = moves;

	const drawerJob = detailJob ? jobOrders.find((job) => job.job_order_id === detailJob.job_order_id) ?? detailJob : null;

	// Where the completion draft is drawn (P9): a card holds it only while the board shows that card.
	const completionSpot = completion
		? {
				busy: completion.busy,
				inDrawer: drawerJob?.job_order_id === completion.job.job_order_id,
				cardShown: viewMode === 'board' && cardDrawn(grouped, columnVisible, boardLayout, boardSize, completion.job.job_order_id),
			}
		: null;
	// Another view, a search, a sort past the column's loaded cards, a tab or column switch, or a resize that hides
	// the card drops its block, so nothing holds the refresh unseen.
	const dropCompletionUnseen = dropsCardCompletion(completionSpot);
	useEffect(() => {
		if (dropCompletionUnseen) moves.cancelCompletion();
	}, [dropCompletionUnseen, moves]);
	const pickTab = (tab: StatusTab) => {
		setStatusTab(tab);
		setBoardLayout((layout) => layoutAfterTab(layout, tab));
	};
	const toggleCancelledColumn = () => {
		const next = toggleCancelled(boardLayout, statusTab);
		setBoardLayout(next.layout);
		setStatusTab(next.tab);
	};

	/**
	 * F10: what focus goes back to when the form closes. A "⋯" menu's item leaves with its menu, so its button;
	 * the detail drawer and the calendar's day close for the form, so what opened the drawer, or the day's cell.
	 */
	const rememberFormOpener = () => {
		const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
		const openDayKey = viewMode === 'calendar' ? calendar.openDay : null;
		if (detailJob) formOpener.current = detailOpener.current;
		else if (openDayKey) formOpener.current = document.querySelector<HTMLElement>(`.ka-jo-cal__day[data-day="${openDayKey}"]`);
		else if (active?.closest('[role="menu"]')) formOpener.current = document.querySelector<HTMLElement>('[aria-haspopup="menu"][aria-expanded="true"]');
		else formOpener.current = active;
	};
	const openCreate = (seed: Partial<CreateJobOrderDto> | null) => {
		rememberFormOpener();
		setForm((open) => ({ key: (open?.key ?? 0) + 1, mode: 'create', seed }));
	};
	const openEdit = (job: JobOrder) => {
		rememberFormOpener();
		setForm((open) => ({ key: (open?.key ?? 0) + 1, mode: 'edit', job }));
	};
	const closeForm = () => {
		setForm(null);
		const opener = formOpener.current;
		formOpener.current = null;
		// Modal gives focus back to what was focused when it opened; this covers an opener that left with a
		// menu, and a click on the scrim, after which the browser moves focus to the page.
		window.setTimeout(() => {
			if (opener?.isConnected && (document.activeElement === document.body || document.activeElement === null)) opener.focus();
		}, 0);
	};
	// P5: a response that carries what the views read is used as it is; otherwise the job is read by id. A job
	// made here has no Custom request (those come from the request page), so a create response is complete.
	const formSaved = (saved: JobOrder | undefined) => {
		if (!form) return;
		if (form.mode === 'create') {
			if (saved?.job_order_id) void refreshJob(saved.job_order_id, { custom_request: null, ...saved });
			else void fetchJobOrders();
		} else void refreshJob(form.job.job_order_id, saved);
	};

	const handleCopy = (jobOrder: JobOrder) => {
		const materials = (jobOrder.jobOrderMaterials || jobOrder.job_order_materials || []).map((item) => ({
			material_id: item.material_id,
			material_qty: item.material_qty,
		}));
		// A copy starts without a price (the price is set per job).
		openCreate({
			job_order_name: `${jobOrder.job_order_name} (copy)`,
			job_order_description: jobOrder.job_order_description || '',
			job_order_qty: jobOrder.job_order_qty,
			job_order_type: (jobOrder.job_order_type as CreateJobOrderDto['job_order_type']) || 'purchase',
			product_variant_id: jobOrder.product_variant_id || null,
			size_id: jobOrder.size_id || null,
			color_id: jobOrder.color_id || null,
			target_date: String(jobOrder.target_date || '').slice(0, 10),
			jobOrderMaterials: materials,
			job_order_status: 'pending',
		});
	};

	// From a "⋯" menu the item disappears, so the menu's button is what focus returns to.
	const rememberOpener = () => {
		if (detailJob) return;
		const active = document.activeElement as HTMLElement | null;
		detailOpener.current = active?.closest('[role="menu"]') ? document.querySelector<HTMLElement>('[aria-haspopup="menu"][aria-expanded="true"]') : active;
	};
	// "ผลิตเสร็จ" opens the drawer with its completion block; closing it returns focus to that button.
	const finishJob = (job: JobOrder) => {
		rememberOpener();
		moves.moveJob(job, 'completed');
	};

	/** Every command of the M1 menu, the drawer footer and the card buttons comes through here. */
	const onAction = (key: JobActionKey, job: JobOrder) => {
		if (key === 'view') {
			rememberOpener();
			// A block open in this job's card moves into its drawer (C4); another job's block closes.
			if (completion && completion.job.job_order_id !== job.job_order_id) moves.cancelCompletion();
			setDetailJob(job);
		}
		else if (key === 'start') moves.moveJob(job, 'in_progress');
		else if (key === 'finish') finishJob(job);
		else if (key !== 'copy' && moves.isJobSaving(job.job_order_id)) return;
		else if (key === 'cancel') setPendingCancelJob(job);
		else if (key === 'delete') setDeleteState({ job, busy: false, error: null });
		else if (key === 'copy' || key === 'edit') {
			// A completion block that is saving keeps its drawer, so a refusal still shows there; the copy
			// form opens over it. Otherwise the drawer closes and its block with it, so nothing is left
			// holding auto refresh or reappearing when the job is opened again.
			const savingBlock = completion?.busy && completion.job.job_order_id === job.job_order_id;
			if (!savingBlock) {
				moves.cancelCompletion();
				setDetailJob(null);
				calendar.closeDay();
			}
			if (key === 'copy') handleCopy(job);
			else openEdit(job);
		}
	};
	// Cards are memoised with one actions object; the ref hands them the commands of the latest render.
	const onActionRef = useRef(onAction);
	const moveJobRef = useRef(moves.moveJob);
	const finishJobRef = useRef(finishJob);
	useEffect(() => {
		onActionRef.current = onAction;
		moveJobRef.current = moves.moveJob;
		finishJobRef.current = finishJob;
	});

	const cardActions = useMemo<JobCardActions>(
		() => ({
			onView: (job) => onActionRef.current('view', job),
			onCopy: (job) => onActionRef.current('copy', job),
			onEdit: (job) => onActionRef.current('edit', job),
			onDelete: (job) => onActionRef.current('delete', job),
			onMove: (job, status) => (status === 'completed' ? finishJobRef.current(job) : moveJobRef.current(job, status)),
			onAction: (key, job) => onActionRef.current(key, job),
			onDragStart: (jobId) => setDraggingJobId(jobId),
			onDragEnd: () => {
				setDraggingJobId(null);
				setDragOverColumn(null);
			},
		}),
		[setDraggingJobId, setDragOverColumn],
	);
	// The board's cards also finish in place and hold the completion block (C4).
	const movesRef = useRef(moves);
	useEffect(() => {
		movesRef.current = moves;
	});
	const boardActions = useMemo<JobCardActions>(
		() => ({
			...cardActions,
			onFinishHere: (job) => movesRef.current.moveJob(job, 'completed', 'card'),
			onCompletionChange: (patch) => movesRef.current.updateCompletion(patch),
			onCompletionConfirm: () => void movesRef.current.confirmCompletion(),
			onCompletionCancel: () => movesRef.current.cancelCompletion(),
		}),
		[cardActions],
	);

	const confirmDelete = async () => {
		const state = deleteState;
		if (!state || state.busy) return;
		setDeleteState({ ...state, busy: true, error: null });
		try {
			await jobOrderModel.deleteJobOrder(state.job.job_order_id);
			setJobOrders((list) => removeJob(list, state.job.job_order_id));
			setDetailJob((open) => (open && open.job_order_id === state.job.job_order_id ? null : open));
			if (completion?.job.job_order_id === state.job.job_order_id) moves.cancelCompletion();
			setDeleteState(null);
			toast({ message: `ลบงาน ${state.job.job_order_code} แล้ว`, tone: 'info' });
		} catch (error) {
			// Refused (a sale order or Custom request still points at it): the dialog stays and says why.
			setDeleteState({ ...state, busy: false, error: errorText(error, 'ไม่สามารถลบงานผลิตได้') });
		}
	};

	const formOpen = form !== null;
	const refresh = useAutoRefresh({
		active: hasLoaded,
		// Only a completion block on screen (drawer or a shown board card) or saving holds the refresh (P9).
		blocked: moves.isSaving || completionHoldsRefresh(completionSpot) || formOpen || pendingCancelJob !== null || deleteState !== null,
		jobs: jobOrders,
		loadedAt,
		fetchQuietly,
		apply,
	});

	const totalCards = filteredJobOrders.length;
	const overdueCards = tabCounts.late;
	// What the "no match" state says is on, and what "ล้างตัวกรอง" turns off.
	const activeFilters = [
		...(deferredSearchText.trim() ? [`ค้นหา “${deferredSearchText.trim()}”`] : []),
		...(selectedAssignee !== 'all' ? [`ผู้รับผิดชอบ ${assigneeOptions.find((option) => option.value === selectedAssignee)?.label ?? ''}`] : []),
		...(selectedType !== 'all' ? [`ประเภท ${TYPE_FILTER_OPTIONS.find((option) => option.value === selectedType)?.label ?? ''}`] : []),
		...(statusTab !== 'all' && viewMode !== 'board' ? [`สถานะ ${STATUS_META[statusTab].label}`] : []),
	];
	const clearFilters = () => {
		setSearchText('');
		setSelectedAssignee('all');
		setSelectedType('all');
		setStatusTab('all');
	};
	const visibleCount = viewMode === 'board' ? filteredJobOrders.length : tabJobs.length;
	const lead = `${count(totalCards)} งานในช่วงนี้ · ${overdueCards > 0 ? `เลยกำหนด ${count(overdueCards)} งาน` : 'ไม่มีงานเลยกำหนด'}`;

	// TASK-0381: the calendar's day in the drawer, and the job to focus when its detail goes back to the day (K5).
	const openDay = viewMode === 'calendar' ? calendar.openDay : null;
	const [dayReturnTo, setDayReturnTo] = useState<string | null>(null);
	const openCalendarDay = (dayKey: string) => {
		setDayReturnTo(null);
		calendar.openDayDrawer(dayKey);
	};
	const backToDay = () => {
		if (!drawerJob) return;
		moves.cancelCompletion();
		setDayReturnTo(drawerJob.job_order_id);
		setDetailJob(null);
	};
	const dayPanel = openDay && !drawerJob
		? {
				title: dayTitle(openDay, calendar.todayKey),
				summary: daySummary(jobsOfDay(tabJobs, openDay)),
				body: <CalendarDayList key={openDay} dayKey={openDay} jobs={tabJobs} perms={perms} actions={cardActions} returnTo={dayReturnTo} />,
				footer: canAdd ? (
					<button
						type="button"
						className="ka-btn ka-jo-dl__add"
						onClick={() => {
							// K3: the existing create form with the day as its target date; the day drawer gives way to it.
							calendar.closeDay();
							openCreate({ target_date: openDay });
						}}
					>
						<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" d="M12 4v16m8-8H4" /></svg>
						เพิ่มงานในวันที่นี้
					</button>
				) : undefined,
			}
		: null;

	usePageLinks(jobOrderModel, {
		canView,
		canAdd,
		openJob: (job) => setDetailJob(job),
		openCreate: (productVariantId) => openCreate(productVariantId ? { product_variant_id: productVariantId } : null),
		onError: (message) => setLinkError(`เปิดงานผลิตจากลิงก์ไม่สำเร็จ: ${message}`),
	});

	const createButton = (className: string) =>
		canAdd && (
			<button type="button" onClick={() => openCreate(null)} className={`ka-btn ka-btn--primary ${className}`}>
				<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" /></svg>
				สร้างงานผลิต
			</button>
		);

	const refreshControls = (
		<>
			<span role="status" className="ka-jo-fresh">
				{refresh.pending && (
					<button type="button" className="ka-btn ka-jo-fresh__btn numeric" onClick={refresh.show}>{refresh.pending.label}</button>
				)}
			</span>
			{refresh.status && (
				<span className="ka-jo-fbar__time numeric" data-failed={refresh.status.failed || undefined}>
					{refresh.status.failed ? 'อัปเดตไม่สำเร็จ' : 'อัปเดตล่าสุด'} {clockText(refresh.status.at)}
				</span>
			)}
			<button type="button" className="ka-btn ka-btn--ghost" aria-pressed={refresh.paused} onClick={() => refresh.setPaused(!refresh.paused)}>
				{refresh.paused ? 'อัปเดตอัตโนมัติต่อ' : 'หยุดอัปเดตอัตโนมัติ'}
			</button>
		</>
	);

	return (
		<MoveStateContext.Provider value={moveState}>
			<div className="ka-page-body ka-jo">
				<div className="ka-ph">
					<div>
						<h1 className="ka-ph__title">งานผลิต</h1>
						<p className="ka-ph__lead numeric">{hasLoaded ? lead : 'กำลังโหลด…'}</p>
					</div>
					<div className="ka-jo__acts">
						<button type="button" className="ka-btn ka-btn--ghost ka-btn--icon ka-jo-search-toggle" aria-label="ค้นหางานผลิต" aria-expanded={searchOpen} aria-controls="jo-search"
							onClick={() => {
								setSearchOpen((open) => !open);
								requestAnimationFrame(() => document.getElementById('jo-search')?.focus());
							}}
						>
							<svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
						</button>
						<ViewSwitch viewMode={viewMode} onChange={setViewMode} />
						{createButton('ka-jo-create')}
					</div>
				</div>

				<LoadErrorBanner message={linkError} />

				{/* B5: "ดูงานที่เลยกำหนด" switches the "เลยกำหนด" tab on and off in the open view, the board included. */}
				<OverdueBanner overdue={overdueCards} pressed={statusTab === 'late'} onShow={() => pickTab(statusTab === 'late' ? 'all' : 'late')} />

				<StatusTabs value={statusTab} counts={tabCounts} onChange={pickTab} />

				<FilterBar
					isLoading={isLoading}
					resultCount={hasLoaded && !isLoading ? visibleCount : undefined}
					hasLoaded={hasLoaded}
					viewMode={viewMode}
					searchOpen={searchOpen}
					searchText={searchText}
					setSearchText={setSearchText}
					dateStart={dateStart}
					dateEnd={dateEnd}
					setDateStart={setDateStart}
					setDateEnd={setDateEnd}
					rangeOpen={rangeOpen}
					setRangeOpen={setRangeOpen}
					assigneeOptions={assigneeOptions}
					selectedAssignee={selectedAssignee}
					setSelectedAssignee={setSelectedAssignee}
					selectedType={selectedType}
					setSelectedType={setSelectedType}
					sortDirection={sortDirection}
					setSortDirection={setSortDirection}
					refresh={hasLoaded ? refreshControls : null}
				/>

				<LoadErrorBanner message={loadError} onRetry={() => void fetchJobOrders()} />

				{truncated && <TruncatedNotice limit={JOB_LIMIT} onPickRange={viewMode !== 'calendar' ? () => setRangeOpen(true) : undefined} />}

				<LoadBar active={isLoading && hasLoaded} />

				{!hasLoaded && loadError ? null : !hasLoaded ? (
					<ViewSkeleton viewMode={viewMode} />
				) : viewMode !== 'calendar' && jobOrders.length === 0 ? (
					<NoJobsState canAdd={canAdd} onCreate={() => openCreate(null)} />
				) : viewMode !== 'calendar' && visibleCount === 0 && jobOrders.length > 0 ? (
					<NoMatchState filters={activeFilters} onClear={clearFilters} />
				) : viewMode === 'board' ? (
					<BoardView
						isLoading={isLoading}
						grouped={grouped}
						columnVisible={columnVisible}
						dragOverColumn={dragOverColumn}
						setDragOverColumn={setDragOverColumn}
						draggingJobId={draggingJobId}
						onDrop={(column) => moves.handleDrop(column)}
						onLoadMore={(column) => setVisibleByFilter({ key: filterKey, counts: { ...columnVisible, [column]: columnVisible[column] + PAGE_SIZE } })}
						canAdd={canAdd}
						canEdit={canEdit}
						canDelete={canDelete}
						actions={boardActions}
						layout={boardLayout}
						onLayoutChange={setBoardLayout}
						onToggleCancelled={toggleCancelledColumn}
						statusTab={statusTab}
						selectedJobId={drawerJob?.job_order_id ?? null}
						completion={completion}
						searching={deferredSearchText.trim() !== ''}
					/>
				) : viewMode === 'list' ? (
					<ListView
						isLoading={isLoading}
						jobs={tabJobs}
						statusTab={statusTab}
						canAdd={canAdd}
						canEdit={canEdit}
						canDelete={canDelete}
						selectedJobId={drawerJob?.job_order_id ?? null}
						actions={cardActions}
					/>
				) : (
					<CalendarView
						isLoading={isLoading}
						monthDate={calendar.monthDate}
						jobs={tabJobs}
						todayKey={calendar.todayKey}
						selectedDay={calendar.selectedDay}
						openDay={openDay}
						onSelectDay={calendar.selectDay}
						onOpenDay={openCalendarDay}
						onMoveMonth={calendar.moveMonth}
						onToday={calendar.goToday}
					/>
				)}

				{canAdd && <div className="ka-jo-createbar">{createButton('ka-jo-createbar__btn')}</div>}

				{form && (
					<JobForm
						key={form.key}
						mode={form.mode}
						job={form.mode === 'edit' ? form.job : null}
						seed={form.mode === 'create' ? form.seed : null}
						lists={formLists}
						onClose={closeForm}
						onSaved={formSaved}
					/>
				)}

				<JobDetailDrawer
					job={drawerJob}
					onClose={() => {
						moves.cancelCompletion();
						setDetailJob(null);
						// From the day or one of its jobs, focus goes back to the day's cell (K5).
						const opener = openDay ? document.querySelector<HTMLElement>(`.ka-jo-cal__day[data-day="${openDay}"]`) : detailOpener.current;
						calendar.closeDay();
						detailOpener.current = null;
						window.setTimeout(() => {
							if (opener?.isConnected && (document.activeElement === document.body || document.activeElement === null)) opener.focus();
						}, 0);
					}}
					perms={perms}
					completion={completion}
					onCompletionChange={moves.updateCompletion}
					onCompletionConfirm={() => void moves.confirmCompletion()}
					onCompletionCancel={moves.cancelCompletion}
					onAction={onAction}
					day={dayPanel}
					back={openDay && drawerJob ? { label: dayBackLabel(openDay), onBack: backToDay } : null}
				/>

				{pendingCancelJob && (
					<CancellationDialog
						title={`ยกเลิกงาน ${pendingCancelJob.job_order_code}?`}
						presets={['ลูกค้ายกเลิกคำสั่งซื้อ', 'วัตถุดิบไม่พอ', 'สร้างงานซ้ำ']}
						onClose={() => setPendingCancelJob(null)}
						onConfirm={(reason) => moves.cancelJob(pendingCancelJob, reason)}
					/>
				)}

				<ConfirmDialog
					isOpen={deleteState !== null}
					title={`ลบงาน ${deleteState?.job.job_order_code || ''}?`}
					message={`“${deleteState?.job.job_order_name || ''}” จะถูกลบและย้อนกลับไม่ได้`}
					confirmLabel="ลบงานผลิต"
					closeOnConfirm={false}
					busy={deleteState?.busy}
					busyLabel="กำลังลบ…"
					error={deleteState?.error}
					onCancel={() => setDeleteState(null)}
					onConfirm={() => void confirmDelete()}
				/>
			</div>
		</MoveStateContext.Provider>
	);
}
