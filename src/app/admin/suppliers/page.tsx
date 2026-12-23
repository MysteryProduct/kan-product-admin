'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SupplierWithPayment } from '@/types/supplier';
import { PaginationMeta } from '@/types/pagination';
import SupplierModel from '@/models/supplier';
import SupplierInsertForm from './components/insert';
import SupplierUpdateForm from './components/update';
import SupplierDetailModal from './components/detail';
import ConfirmDialog from '@/components/ConfirmDialog';
import { DataTable, DataTableColumn } from '@/components/DataTable';
import { usePermissions } from '@/hooks/usePermissions';
import ActionResultDialog from '@/components/ActionResultDialog';
import LoadErrorBanner, { loadErrorText } from '@/components/LoadErrorBanner';
import LoadingSkeleton from '@/components/LoadingSkeleton';
import type { RowMenuItem } from '@/components/RowMenu';
import { createLatestGate } from '@/lib/latest-request';
import { supplierVatLabel } from '@/lib/vat';

type SortField = 'supplier_name' | 'supplier_contact' | 'tax_id' | null;
type SortOrder = 'ASC' | 'DESC';

const supplierModel = new SupplierModel();

export default function SupplierPage() {
    const { can } = usePermissions();
    const canAddSupplier = can('suppliers', 'add');
    const canEditSupplier = can('suppliers', 'edit');
    const canDeleteSupplier = can('suppliers', 'delete');

    const [suppliers, setSuppliers] = useState<SupplierWithPayment[] | null>(null);
    const [meta, setMeta] = useState<PaginationMeta | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [listError, setListError] = useState<string | null>(null);
    const [searchQuery, setSearchQuery] = useState('');
    const [appliedSearchQuery, setAppliedSearchQuery] = useState('');
    const [currentPage, setCurrentPage] = useState<number>(1);
    const [sortField, setSortField] = useState<SortField>(null);
    const [sortOrder, setSortOrder] = useState<SortOrder>('ASC');
    const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
    const [isUpdateFormOpen, setIsUpdateFormOpen] = useState<boolean>(false);
    const [isDetailModalOpen, setIsDetailModalOpen] = useState<boolean>(false);
    const [selectedSupplier, setSelectedSupplier] = useState<SupplierWithPayment | null>(null);
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState<boolean>(false);
    const [supplierToDelete, setSupplierToDelete] = useState<SupplierWithPayment | null>(null);
    // The button that retried, cleared or deleted leaves the page, so focus moves to the list instead of being lost.
    const listRef = useRef<HTMLDivElement>(null);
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

    // A slower answer to an older query must not replace the current one.
    const listGate = useRef(createLatestGate());
    const requestSuppliers = useCallback(() => {
        const ticket = listGate.current.begin();
        return supplierModel
            .getSuppliers(currentPage, 10, appliedSearchQuery, sortField, sortOrder)
            .then((result) => {
                if (!listGate.current.isLatest(ticket)) return;
                setSuppliers(result.data);
                setMeta(result.meta);
            })
            .catch((error) => {
                if (!listGate.current.isLatest(ticket)) return;
                setListError(loadErrorText('รายการผู้จัดจำหน่าย', error));
            })
            .finally(() => {
                if (listGate.current.isLatest(ticket)) setLoading(false);
            });
    }, [currentPage, sortField, sortOrder, appliedSearchQuery]);

    // Asking again counts as a new query, so it uses the search of that moment, not that of the click that caused it.
    const [reload, setReload] = useState(0);
    const rowMayLeave = useRef(false);
    const askAgain = () => {
        rowMayLeave.current = true;
        setReload((count) => count + 1);
    };
    // A new query shows the loading state at once (during render); the effect only sends the request.
    const listQuery = [currentPage, sortField, sortOrder, appliedSearchQuery, reload] as const;
    const [requested, setRequested] = useState<typeof listQuery | null>(null);
    if (!requested || listQuery.some((value, index) => value !== requested[index])) {
        setRequested(listQuery);
        setLoading(true);
        setListError(null);
    }

    useEffect(() => {
        void requestSuppliers();
    }, [requestSuppliers, reload]);

    // An edit can take its row out of the search or off this page, with the button focus had returned to.
    // An open dialog holds focus itself, so this waits until it is closed.
    const dialogOpen = isFormOpen || isUpdateFormOpen || isDetailModalOpen || isDeleteDialogOpen || resultDialog.isOpen;
    useEffect(() => {
        if (loading || dialogOpen || !rowMayLeave.current) return;
        rowMayLeave.current = false;
        if (document.activeElement === document.body) listRef.current?.focus();
    }, [loading, dialogOpen]);

    const handleSortChange = (sort: { key: string; direction: 'ASC' | 'DESC' } | null) => {
        if (!sort) {
            setSortField(null);
            setSortOrder('ASC');
            setCurrentPage(1);
            return;
        }

        const nextField = sort.key as SortField;
        if (!['supplier_name', 'supplier_contact', 'tax_id'].includes(nextField || '')) {
            setSortField(null);
            setSortOrder('ASC');
            setCurrentPage(1);
            return;
        }

        setSortField(nextField);
        setSortOrder(sort.direction);
        setCurrentPage(1);
    };

    const handleEdit = (supplier: SupplierWithPayment) => {
        setSelectedSupplier(supplier);
        setIsUpdateFormOpen(true);
    };

    const handleDelete = (supplier: SupplierWithPayment) => {
        setSupplierToDelete(supplier);
        setIsDeleteDialogOpen(true);
    };

    const handleViewDetail = (supplier: SupplierWithPayment) => {
        setSelectedSupplier(supplier);
        setIsDetailModalOpen(true);
    };

    const confirmDelete = async () => {
        if (supplierToDelete) {
            try {
                await supplierModel.deleteSupplier(supplierToDelete.supplier_id);
                // The last row of a page is gone: show the page before it, unless another page was opened meanwhile.
                if (suppliers?.length === 1) {
                    setCurrentPage((page) => (page === currentPage && page > 1 ? page - 1 : page));
                }
                askAgain();
                setResultDialog({
                    isOpen: true,
                    status: 'success',
                    message: 'ลบผู้จัดจำหน่ายสำเร็จ',
                });
            } catch (error) {
                setResultDialog({
                    isOpen: true,
                    status: 'error',
                    message: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดในการลบผู้จัดจำหน่าย',
                });
            } finally {
                setIsDeleteDialogOpen(false);
                setSupplierToDelete(null);
            }
        }
    };

    const handlePageChange = (page: number) => {
        setCurrentPage(page);
    };

    // Short facts share a column, so the table fits beside the open sidebar from 640px up without scrolling sideways.
    const columns: DataTableColumn<SupplierWithPayment>[] = [
        {
            key: 'supplier_name',
            label: 'ผู้จัดจำหน่าย',
            sortable: true,
            render: (_, row) => (
                <div className="[overflow-wrap:anywhere]">
                    <button
                        type="button"
                        onClick={() => handleViewDetail(row)}
                        className="cursor-pointer text-left font-semibold hover:text-[var(--brand-ink)] hover:underline"
                    >
                        {row.supplier_name}
                    </button>
                    <p className="text-sm font-normal text-[var(--ink-muted)]">
                        <span className="font-mono">{row.supplier_code || '-'}</span>
                        {'\u00a0· '}
                        {row.supplier_address || '-'}
                    </p>
                </div>
            ),
        },
        {
            key: 'supplier_contact',
            label: 'ติดต่อ',
            width: '168px',
            sortable: true,
            render: (_, row) => (
                <div className="[overflow-wrap:anywhere]">
                    <div>{row.supplier_contact || '-'}</div>
                    <div className="numeric text-[var(--ink-muted)]">{row.supplier_phone || '-'}</div>
                </div>
            ),
        },
        {
            key: 'tax_id',
            label: 'เลขผู้เสียภาษี',
            width: '168px',
            sortable: true,
            render: (_, row) => (
                <div className="[overflow-wrap:anywhere]">
                    <div className="font-mono">{row.tax_id || '-'}</div>
                    <div className="text-[var(--ink-muted)]">{supplierVatLabel(row.is_vat_register)}</div>
                </div>
            ),
        },
    ];

    const rowMenu = (row: SupplierWithPayment): RowMenuItem[] => [
        { label: 'ดูรายละเอียด', icon: 'view', onSelect: () => handleViewDetail(row) },
        ...(canEditSupplier ? [{ label: 'แก้ไข', icon: 'edit' as const, onSelect: () => handleEdit(row) }] : []),
        ...(canDeleteSupplier
            ? [{ label: 'ลบ', icon: 'delete' as const, tone: 'danger' as const, onSelect: () => handleDelete(row) }]
            : []),
    ];

    return (
        <div className="flex-1 bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8 min-h-screen">
            {/* Header Section */}
            <div className="mb-8">
                <h1 className="text-3xl font-bold text-[var(--ink)] mb-2">
                    ผู้จัดจำหน่าย
                </h1>
            </div>

            {/* Statistics Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <div className="ka-card p-6">
                    <div className="flex items-center justify-between">
                        <div>
                            <p className="text-[var(--ink-muted)] text-sm font-medium mb-1">ผู้จัดจำหน่ายทั้งหมด</p>
                            <p className="text-3xl font-bold text-[var(--ink)]">{meta?.total ?? '-'}</p>
                            <div className="flex items-center mt-2 text-[var(--ink-muted)] text-[13px]">
                                <svg className="w-3 h-3 mr-1" fill="currentColor" viewBox="0 0 20 20">
                                    <path fillRule="evenodd" d="M3.293 9.707a1 1 0 010-1.414l6-6a1 1 0 011.414 0l6 6a1 1 0 01-1.414 1.414L11 5.414V17a1 1 0 11-2 0V5.414L4.707 9.707a1 1 0 01-1.414 0z" clipRule="evenodd" />
                                </svg>
                                Active records
                            </div>
                        </div>
                        <div className="p-3 bg-[var(--brand-soft)] rounded-xl">
                            <svg className="w-8 h-8 text-[var(--brand-ink)]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" />
                            </svg>
                        </div>
                    </div>
                </div>

            </div>

            {loading && <LoadingSkeleton />}
            <LoadErrorBanner
                message={listError}
                onRetry={() => {
                    focusList();
                    askAgain();
                }}
                className="mb-4"
            />

            {/* Main Content Card */}
            <section ref={listRef} tabIndex={-1} aria-label="รายการผู้จัดจำหน่าย" className="bg-[var(--bg-surface)] rounded-2xl shadow-sm overflow-hidden border border-[var(--border)]">
                {/* Search Bar and Add Button */}
                <div className="p-6 border-b border-[var(--border)]">
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
                        <div className="flex flex-col sm:flex-row items-stretch gap-1 w-full sm:w-auto sm:flex-1 sm:max-w-xl">
                            <div className="relative flex-1">
                                <input
                                    type="text"
                                    placeholder="Search suppliers by name, contact, or phone..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            handleSearch();
                                        }
                                    }}
                                    className="ka-input w-full pl-11 pr-10"
                                />
                                <svg
                                    className="absolute left-4 top-1/2 transform -translate-y-1/2 w-5 h-5 text-[var(--ink-subtle)]"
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
                                {(searchQuery || appliedSearchQuery) && (
                                    <button
                                        onClick={handleClearSearch}
                                        aria-label="ล้างคำค้นหา"
                                        className="absolute right-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-[var(--ink-subtle)] hover:text-[var(--ink-muted)] transition-colors"
                                    >
                                        <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                        </svg>
                                    </button>
                                )}
                            </div>

                            <button
                                type="button"
                                onClick={handleSearch}
                                className="ka-btn ka-btn--primary whitespace-nowrap"
                            >
                                ค้นหา
                            </button>
                        </div>

                        <div className="flex items-center gap-3">
                            {canAddSupplier && (
                                <button
                                    onClick={() => setIsFormOpen(true)}
                                    className="ka-btn ka-btn--primary flex items-center justify-center gap-2"
                                >
                                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                                    </svg>
                                    <span>เพิ่มผู้จัดจำหน่าย</span>
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                {/* A failed load with nothing to show must not read "ไม่พบข้อมูล"; hidden, not removed, so the table keeps its sort. */}
                <div hidden={Boolean(listError) && !suppliers?.length}>
                    <DataTable
                        activeFilters={appliedSearchQuery ? [`ค้นหา: ${appliedSearchQuery}`] : []}
                        onClearFilters={handleClearSearch}
                        data={suppliers || []}
                        columns={columns}
                        keyField="supplier_id"
                        cardTitleKey="supplier_name"
                        rowActions={{ getLabel: (row) => row.supplier_name, items: rowMenu }}
                        loading={loading && !suppliers}
                        disabled={loading}
                        className="bg-[var(--bg-surface)] p-1"
                        paginationMeta={meta}
                        currentPage={currentPage}
                        onPageChange={handlePageChange}
                        onSortChange={handleSortChange}
                    />
                </div>
            </section>

            {/* Modals and Forms */}
            {canAddSupplier && isFormOpen && (
                <SupplierInsertForm
                    isOpen={isFormOpen}
                    onClose={() => setIsFormOpen(false)}
                    onSuccess={askAgain}
                />
            )}

            {canEditSupplier && isUpdateFormOpen && selectedSupplier && (
                <SupplierUpdateForm
                    isOpen={isUpdateFormOpen}
                    onClose={() => setIsUpdateFormOpen(false)}
                    onUpdate={askAgain}
                    supplierId={selectedSupplier.supplier_id}
                />
            )}

            {isDetailModalOpen && selectedSupplier && (
                <SupplierDetailModal
                    isOpen={isDetailModalOpen}
                    onClose={() => setIsDetailModalOpen(false)}
                    supplier={selectedSupplier}
                />
            )}

            {canDeleteSupplier && isDeleteDialogOpen && supplierToDelete && (
                <ConfirmDialog
                    isOpen={isDeleteDialogOpen}
                    title="Delete Supplier"
                    message={`Are you sure you want to delete supplier "${supplierToDelete.supplier_name}"? This action cannot be undone.`}
                    onConfirm={confirmDelete}
                    onCancel={() => {
                        setIsDeleteDialogOpen(false);
                        setSupplierToDelete(null);
                    }}
                />
            )}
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