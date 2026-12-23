'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DataTable, DataTableColumn } from '@/components/DataTable';
import { PaginationMeta } from '@/types/pagination';
import { Material, MaterialResponse } from '@/types/material';
import MaterialModel from '@/models/material';
import { usePermissions } from '@/hooks/usePermissions';
import LoadingSkeletonProps from '@/components/LoadingSkeleton';
import ConfirmDialog from '@/components/ConfirmDialog';
import ActionResultDialog from '@/components/ActionResultDialog';
import InsertMaterialForm from './components/insert';
import UpdateMaterialForm from './components/update';
import MaterialDetailModal from './components/detail';
import ColorModel from '@/models/color';
import SizeModel from '@/models/size';
import { formatThaiDate } from '@/lib/date-format';
import { toNameOptions } from '@/lib/filter-options';
import { createLatestGate } from '@/lib/latest-request';
import FilterChip from '@/components/FilterChip';
import type { RowMenuItem } from '@/components/RowMenu';
import LoadErrorBanner, { failedLabels, loadErrorText, partialLoadText } from '@/components/LoadErrorBanner';

const materialModel = new MaterialModel();
const colorModel = new ColorModel();
const sizeModel = new SizeModel();

type SortField = 'adddate' | 'material_price' | null;
type SortOrder = 'ASC' | 'DESC';

export default function MaterialsPage() {
	const { can } = usePermissions();
	const canAddMaterial = can('materials', 'add');
	const canEditMaterial = can('materials', 'edit');
	const canDeleteMaterial = can('materials', 'delete');

	const [searchQuery, setSearchQuery] = useState('');
	const [appliedSearchQuery, setAppliedSearchQuery] = useState('');
	const [currentPage, setCurrentPage] = useState(1);
	const [materials, setMaterials] = useState<MaterialResponse | null>(null);
	const [meta, setMeta] = useState<PaginationMeta | null>(null);
	const [sortField, setSortField] = useState<SortField>(null);
	const [sortOrder, setSortOrder] = useState<SortOrder>('ASC');
	const [filters, setFilters] = useState<{ color?: string[]; size?: string[] }>({});
	const [loading, setLoading] = useState(true);
	const [optionsError, setOptionsError] = useState<string | null>(null);
	const [listError, setListError] = useState<string | null>(null);

	const [isInsertOpen, setIsInsertOpen] = useState(false);
	const [isUpdateOpen, setIsUpdateOpen] = useState(false);
	const [isDetailOpen, setIsDetailOpen] = useState(false);
	const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

	const [selectedMaterial, setSelectedMaterial] = useState<Material | null>(null);
	const [materialToDelete, setMaterialToDelete] = useState<Material | null>(null);
	const [colorOptions, setColorOptions] = useState<{ label: string; value: string }[]>([]);
	const [sizeOptions, setSizeOptions] = useState<{ label: string; value: string }[]>([]);
	// The button that retried, cleared or deleted leaves the page, so focus moves to the list instead of being lost.
	const listRef = useRef<HTMLElement>(null);
	const focusList = () => listRef.current?.focus();
	const [resultDialog, setResultDialog] = useState<{
		isOpen: boolean;
		status: 'success' | 'error';
		message: string;
	}>({
		isOpen: false,
		status: 'success',
		message: '',
	});
	useEffect(() => {
		// Fetch color and size options
		const fetchOptions = async () => {
			// One failing list must not empty the other, and the person needs to know which one is missing.
			setOptionsError(null);
			const results = await Promise.allSettled([colorModel.getAllColors(), sizeModel.getAllSizes()]);
			const [colors, sizes] = results;
			if (colors.status === 'fulfilled') setColorOptions(toNameOptions(colors.value.data.map((color) => color.color_name)));
			if (sizes.status === 'fulfilled') setSizeOptions(toNameOptions(sizes.value.data.map((size) => size.size_name)));
			const failed = failedLabels(results, ['สี', 'ขนาด']);
			if (failed.length > 0) {
				console.error('Failed to fetch color or size options:', results);
				setOptionsError(partialLoadText(failed));
			}
		};
		void fetchOptions();
	}, []);
	// Filters stay open while the list loads, so a slower answer to an older query must not replace the current one.
	const listGate = useRef(createLatestGate());
	const requestMaterials = useCallback(() => {
		const ticket = listGate.current.begin();
		return materialModel
			.getMaterials(currentPage, 10, appliedSearchQuery, sortField, sortOrder, filters)
			.then((response) => {
				if (!listGate.current.isLatest(ticket)) return;
				setMaterials(response);
				setMeta(response.meta);
			})
			.catch((error) => {
				if (!listGate.current.isLatest(ticket)) return;
				console.error('Failed to fetch materials:', error);
				setListError(loadErrorText('รายการวัตถุดิบ', error));
			})
			.finally(() => {
				if (listGate.current.isLatest(ticket)) setLoading(false);
			});
	}, [appliedSearchQuery, currentPage, sortField, sortOrder, filters]);

	// A new query shows the loading state at once (during render); the effect only sends the request.
	// Asking again counts as a new query, so it uses the filters of that moment, not those of the click that caused it.
	const [reload, setReload] = useState(0);
	const askAgain = () => setReload((count) => count + 1);
	const query = [appliedSearchQuery, currentPage, sortField, sortOrder, filters, reload] as const;
	const [requested, setRequested] = useState<typeof query | null>(null);
	if (!requested || query.some((value, index) => value !== requested[index])) {
		setRequested(query);
		setLoading(true);
		setListError(null);
	}

	useEffect(() => {
		void requestMaterials();
	}, [requestMaterials, reload]);

	const handleSearch = () => {
		setCurrentPage(1);
		setAppliedSearchQuery(searchQuery.trim());
	};

	const handleClearSearch = () => {
		focusList();
		setSearchQuery('');
		setAppliedSearchQuery('');
		setCurrentPage(1);
	};

	const handleSortChange = (sort: { key: string; direction: 'ASC' | 'DESC' } | null) => {
		if (!sort) {
			setSortField(null);
			setSortOrder('ASC');
			return;
		}

		const nextField = sort.key as SortField;
		if (nextField !== 'adddate' && nextField !== 'material_price') {
			setSortField(null);
			setSortOrder('ASC');
			return;
		}

		setSortField(nextField);
		setSortOrder(sort.direction);
	};

	const handleFilterChange = (key: 'color' | 'size', values: string[]) => {
		setCurrentPage(1);
		setFilters((prev) => {
			const next = { ...prev };
			if (values.length > 0) next[key] = values;
			else delete next[key];
			return next;
		});
	};

	const handleClearAll = () => {
		handleClearSearch();
		setFilters({});
	};

	const handleDelete = async () => {
		if (!materialToDelete) {
			return;
		}

		try {
			await materialModel.deleteMaterial(materialToDelete.material_id);
			// The last row of a page is gone: show the page before it, unless another page was opened meanwhile.
			if (materials?.data.length === 1) {
				setCurrentPage((page) => (page === currentPage && page > 1 ? page - 1 : page));
			}
			askAgain();
			setResultDialog({
				isOpen: true,
				status: 'success',
				message: 'ลบวัตถุดิบสำเร็จ',
			});
		} catch (error) {
			setResultDialog({
				isOpen: true,
				status: 'error',
				message: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการลบวัตถุดิบ',
			});
		} finally {
			setIsDeleteDialogOpen(false);
			setMaterialToDelete(null);
		}
	};

	const formatCurrency = (amount: number) => {
		return new Intl.NumberFormat('th-TH', {
			style: 'decimal',
			minimumFractionDigits: 2,
			maximumFractionDigits: 2,
		}).format(amount);
	};

	const openDetail = (row: Material) => {
		setSelectedMaterial(row);
		setIsDetailOpen(true);
	};

	// Five columns, so the table fits beside the open sidebar from 640px up without scrolling sideways.
	const columns: DataTableColumn<Material>[] = [
		{
			key: 'material_name',
			label: 'วัตถุดิบ',
			render: (_, row) => {
				const description = row.material_description || '-';
				return (
					<div className="[overflow-wrap:anywhere]">
						<button
							type="button"
							onClick={() => openDetail(row)}
							className="cursor-pointer text-left font-semibold hover:text-[var(--brand-ink)] hover:underline"
						>
							{row.material_name}
						</button>
						<p className="text-sm font-normal text-[var(--ink-muted)]">
							<span className="font-mono">{row.material_code || '-'}</span>
							{'\u00a0· '}
							{description.length > 120 ? `${description.slice(0, 120)}...` : description}
						</p>
					</div>
				);
			},
		},
		{
			key: 'color',
			label: 'สี / ขนาด',
			width: '136px',
			render: (_, row) => (
				<div className="[overflow-wrap:anywhere]">
					<div>{row.color?.color_name || '-'}</div>
					<div className="text-[var(--ink-muted)]">{row.size?.size_name || '-'}</div>
				</div>
			),
		},
		{
			key: 'material_price',
			label: 'ราคา',
			width: '112px',
			sortable: true,
			render: (value) => <div className="numeric whitespace-nowrap">฿{formatCurrency(Number(value || 0))}</div>,
		},
		{
			key: 'adddate',
			label: 'วันที่เพิ่ม',
			width: '132px',
			sortable: true,
			render: (value) => <span className="whitespace-nowrap">{formatThaiDate(value as Date)}</span>,
		},
	];

	const rowMenu = (row: Material): RowMenuItem[] => [
		{ label: 'ดูรายละเอียด', icon: 'view', onSelect: () => openDetail(row) },
		...(canEditMaterial
			? [{
				label: 'แก้ไข',
				icon: 'edit' as const,
				onSelect: () => {
					setSelectedMaterial(row);
					setIsUpdateOpen(true);
				},
			}]
			: []),
		...(canDeleteMaterial
			? [{
				label: 'ลบ',
				icon: 'delete' as const,
				tone: 'danger' as const,
				onSelect: () => {
					setMaterialToDelete(row);
					setIsDeleteDialogOpen(true);
				},
			}]
			: []),
	];

	// The API compares names in lower case, so the chips hold them that way.
	const filterChips = ([['color', 'สี', colorOptions], ['size', 'ขนาด', sizeOptions]] as const).map(([key, label, names]) => ({
		key,
		label,
		options: names.map((option) => ({ value: option.value.toLowerCase(), label: option.label })),
		selected: filters[key] ?? [],
	}));
	const activeFilters = [
		...(appliedSearchQuery ? [`ค้นหา: ${appliedSearchQuery}`] : []),
		...filterChips
			.filter((chip) => chip.selected.length > 0)
			.map((chip) => `${chip.label}: ${chip.options.filter((option) => chip.selected.includes(option.value)).map((option) => option.label).join(', ')}`),
	];

	return (
		<div className="bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8">
			<LoadErrorBanner message={optionsError} className="mb-4" />
			<LoadErrorBanner message={listError} onRetry={() => {
				focusList();
				askAgain();
			}} className="mb-4" />
			<section ref={listRef} tabIndex={-1} aria-label="รายการวัตถุดิบ" className="overflow-hidden rounded-xl bg-[var(--bg-surface)] shadow-sm sm:rounded-2xl">
				<div className="border-b border-[var(--border)] p-3 sm:p-4 md:p-6">
					<div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center sm:gap-4">
						<div className="flex w-full flex-col items-stretch gap-1 sm:w-auto sm:max-w-md sm:flex-1 sm:flex-row">
							<div className="relative flex-1">
								<input
									type="text"
									placeholder="ค้นหาวัตถุดิบ..."
									value={searchQuery}
									onChange={(e) => setSearchQuery(e.target.value)}
									onKeyDown={(e) => {
										if (e.key === 'Enter') {
											handleSearch();
										}
									}}
									className="ka-input w-full"
								/>
								<svg
									className="absolute right-3 top-1/2 h-5 w-5 -translate-y-1/2 transform text-[var(--ink-subtle)]"
									fill="none"
									stroke="currentColor"
									viewBox="0 0 24 24"
								>
									<path
										strokeLinecap="round"
										strokeLinejoin="round"
										strokeWidth={2}
										d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
									/>
								</svg>
							</div>
							<button
								type="button"
								onClick={handleSearch}
								className="ka-btn ka-btn--primary whitespace-nowrap"
							>
								ค้นหา
							</button>
							{(searchQuery || appliedSearchQuery) && (
								<button
									type="button"
									onClick={handleClearSearch}
									className="ka-btn whitespace-nowrap"
								>
									ล้าง
								</button>
							)}
						</div>

						{canAddMaterial && (
							<button
								onClick={() => setIsInsertOpen(true)}
								className="ka-btn ka-btn--primary flex items-center justify-center gap-2 whitespace-nowrap"
							>
								<svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
									<path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
								</svg>
								<span>เพิ่มข้อมูล</span>
							</button>
						)}
					</div>
					<div className="mt-3 flex flex-wrap gap-2">
						{filterChips.map((chip) => (
							<FilterChip
								key={chip.key}
								label={chip.label}
								options={chip.options}
								selected={chip.selected}
								onChange={(values) => handleFilterChange(chip.key, values)}
								// The old total would be wrong while the new list is on its way.
								resultCount={loading ? undefined : meta?.total}
							/>
						))}
					</div>
				</div>

				{loading && <LoadingSkeletonProps />}
				{/* A failed load with nothing to show must not read "ไม่พบข้อมูล"; hidden, not removed, so the table keeps its sort. */}
				<div hidden={Boolean(listError) && !materials?.data.length}>
					<DataTable
						activeFilters={activeFilters}
						onClearFilters={handleClearAll}
						cardTitleKey="material_name"
						cardsBesideHelp
						data={materials?.data || []}
						columns={columns}
						keyField="material_id"
						rowActions={{ getLabel: (row) => row.material_name, items: rowMenu }}
						loading={loading && !materials}
						disabled={loading}
						className="bg-[var(--bg-surface)] p-1 [&_td>.numeric]:text-right [&_th:nth-child(3)_.flex]:justify-end"
						paginationMeta={meta}
						currentPage={currentPage}
						onPageChange={setCurrentPage}
						onSortChange={handleSortChange}
					/>
				</div>

			</section>

			{canAddMaterial && (
				<InsertMaterialForm
					isOpen={isInsertOpen}
					onClose={() => setIsInsertOpen(false)}
					onSuccess={askAgain}
				/>
			)}

			{canEditMaterial && selectedMaterial && (
				<UpdateMaterialForm
					isOpen={isUpdateOpen}
					onClose={() => {
						setIsUpdateOpen(false);
						setSelectedMaterial(null);
					}}
					onSuccess={askAgain}
					initialData={selectedMaterial}
				/>
			)}

			{selectedMaterial && (
				<MaterialDetailModal
					isOpen={isDetailOpen}
					onClose={() => {
						setIsDetailOpen(false);
						setSelectedMaterial(null);
					}}
					material={selectedMaterial}
				/>
			)}

			<ConfirmDialog
				isOpen={isDeleteDialogOpen}
				title="ยืนยันการลบวัตถุดิบ"
				message={`คุณแน่ใจหรือไม่ว่าต้องการลบวัตถุดิบ \"${materialToDelete?.material_name || ''}\"? การกระทำนี้ไม่สามารถย้อนกลับได้.`}
				onCancel={() => {
					setIsDeleteDialogOpen(false);
					setMaterialToDelete(null);
				}}
				onConfirm={handleDelete}
			/>

			<ActionResultDialog
				// Told once the list has answered: closed earlier, focus would return to the deleted row and vanish with it.
				isOpen={resultDialog.isOpen && !(resultDialog.status === 'success' && loading)}
				status={resultDialog.status}
				action="delete"
				message={resultDialog.message}
				onClose={() => {
					setResultDialog((prev) => ({ ...prev, isOpen: false }));
					if (resultDialog.status === 'success') focusList();
				}}
			/>
		</div>
	);
}

