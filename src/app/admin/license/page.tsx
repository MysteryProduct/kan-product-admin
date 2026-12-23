'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DataTable, DataTableColumn } from '@/components/DataTable';
import ConfirmDialog from '@/components/ConfirmDialog';
import ActionResultDialog, { ActionResultDialogAction } from '@/components/ActionResultDialog';
import LoadingSkeleton from '@/components/LoadingSkeleton';
import type { RowMenuItem } from '@/components/RowMenu';
import { usePermissions } from '@/hooks/usePermissions';
import { createLatestGate } from '@/lib/latest-request';
import { useAuth } from '@/contexts/AuthContext';
import EmployeeLicenseModel from '@/models/employee-license';
import type { EmployeeLicense, EmployeeLicenseResponse } from '@/types/employee-license';
import LicenseFormModal from './components/license-form-modal';
import PermissionMatrix from './components/permission-matrix';

const licenseModel = new EmployeeLicenseModel();

type ResultState = { isOpen: boolean; status: 'success' | 'error'; action: ActionResultDialogAction; message: string };

export default function LicensePage() {
  const router = useRouter();
  const { can } = usePermissions();
  const { user, refreshSession } = useAuth();
  const canAddLicense = can('employee_licenses', 'add');
  const canEditLicense = can('employee_licenses', 'edit');
  const canDeleteLicense = can('employee_licenses', 'delete');
  const canViewPermissions = can('employee_permissions', 'view');
  const canEditPermissions = can('employee_permissions', 'edit');

  const [licenses, setLicenses] = useState<EmployeeLicenseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const [selected, setSelected] = useState<EmployeeLicense | null>(null);
  const [matrixDirty, setMatrixDirty] = useState(false);
  const [pendingSelect, setPendingSelect] = useState<EmployeeLicense | null>(null);
  const [pendingHref, setPendingHref] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [formLicense, setFormLicense] = useState<EmployeeLicense | null>(null);
  const [licenseToDelete, setLicenseToDelete] = useState<EmployeeLicense | null>(null);
  const [result, setResult] = useState<ResultState>({ isOpen: false, status: 'success', action: 'insert', message: '' });
  const matrixRef = useRef<HTMLDivElement>(null);

  // The button that retried, cleared or deleted leaves the page, so focus moves to the list instead of being lost.
  const listRef = useRef<HTMLElement>(null);
  const focusList = () => listRef.current?.focus();
  // A slower answer to an older query must not replace the current one.
  const listGate = useRef(createLatestGate());
  const requestLicenses = useCallback(() => {
    const ticket = listGate.current.begin();
    return licenseModel.getLicenses(currentPage, 10, appliedSearch)
      .then((response) => {
        if (listGate.current.isLatest(ticket)) setLicenses(response);
      })
      .catch((error) => {
        if (!listGate.current.isLatest(ticket)) return;
        setListError(error instanceof Error ? error.message : 'โหลดรายการกลุ่มสิทธิ์ไม่สำเร็จ');
      })
      .finally(() => {
        if (listGate.current.isLatest(ticket)) setLoading(false);
      });
  }, [currentPage, appliedSearch]);

  // Asking again counts as a new query, so it uses the search of that moment, not that of the click that caused it.
  const [reload, setReload] = useState(0);
  const rowMayLeave = useRef(false);
  const askAgain = () => {
    rowMayLeave.current = true;
    setReload((count) => count + 1);
  };
  // A new query shows the loading state at once (during render); the effect only sends the request.
  const [requested, setRequested] = useState<[number, string, number] | null>(null);
  if (!requested || requested[0] !== currentPage || requested[1] !== appliedSearch || requested[2] !== reload) {
    setRequested([currentPage, appliedSearch, reload]);
    setLoading(true);
    setListError(null);
  }

  useEffect(() => {
    void requestLicenses();
  }, [requestLicenses, reload]);

  // An edit can take its row out of the search or off this page, with the button focus had returned to.
  // An open dialog holds focus itself, so this waits until it is closed.
  const dialogOpen = formOpen || !!licenseToDelete || !!pendingSelect || !!pendingHref || result.isOpen;
  useEffect(() => {
    if (loading || dialogOpen || !rowMayLeave.current) return;
    rowMayLeave.current = false;
    if (document.activeElement === document.body) listRef.current?.focus();
  }, [loading, dialogOpen]);

  // In-app links (sidebar, header) navigate client-side, so beforeunload never fires for them.
  // While the matrix is dirty, intercept plain same-origin anchor clicks and ask first.
  useEffect(() => {
    if (!matrixDirty) return;
    const guard = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.('a[href]');
      if (!(anchor instanceof HTMLAnchorElement)) return;
      if ((anchor.target && anchor.target !== '_self') || anchor.hasAttribute('download')) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      event.preventDefault();
      event.stopPropagation();
      setPendingHref(url.pathname + url.search + url.hash);
    };
    document.addEventListener('click', guard, true);
    return () => document.removeEventListener('click', guard, true);
  }, [matrixDirty]);

  const select = (license: EmployeeLicense) => {
    setSelected(license);
    setMatrixDirty(false);
    // On a phone the matrix sits under the list.
    requestAnimationFrame(() => matrixRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  const requestSelect = (license: EmployeeLicense) => {
    if (license.license_id === selected?.license_id) return;
    if (matrixDirty) setPendingSelect(license);
    else select(license);
  };

  const handleSearch = () => {
    setCurrentPage(1);
    setAppliedSearch(search.trim());
  };

  const handleClearSearch = () => {
    setSearch('');
    setAppliedSearch('');
    setCurrentPage(1);
  };

  const handleSaved = (saved: EmployeeLicense) => {
    const renamed = !!formLicense;
    setFormOpen(false);
    setFormLicense(null);
    setResult({
      isOpen: true,
      status: 'success',
      action: renamed ? 'update' : 'insert',
      message: renamed ? `แก้ชื่อกลุ่มสิทธิ์เป็น ${saved.license_name} แล้ว` : `สร้างกลุ่มสิทธิ์ ${saved.license_name} แล้ว`,
    });
    if (renamed) {
      if (selected?.license_id === saved.license_id) setSelected((current) => current && { ...current, ...saved });
    } else if (canViewPermissions && !matrixDirty) {
      // Straight on to ticking the new group's permissions.
      select(saved);
    }
    askAgain();
  };

  const handleDelete = async () => {
    const license = licenseToDelete;
    if (!license) return;
    try {
      await licenseModel.deleteLicense(license.license_id);
      if (selected?.license_id === license.license_id) {
        setSelected(null);
        setMatrixDirty(false);
      }
      setResult({ isOpen: true, status: 'success', action: 'delete', message: `ลบกลุ่มสิทธิ์ ${license.license_name} แล้ว` });
      // The last row of a page is gone: show the page before it, unless another page was opened meanwhile.
      if (licenses?.data.length === 1) {
        setCurrentPage((page) => (page === currentPage && page > 1 ? page - 1 : page));
      }
      askAgain();
    } catch (error) {
      setResult({
        isOpen: true,
        status: 'error',
        action: 'delete',
        message: error instanceof Error ? error.message : 'ลบกลุ่มสิทธิ์ไม่สำเร็จ',
      });
    }
  };

  const isOwn = (license: EmployeeLicense) => !!user?.license_id && user.license_id === license.license_id;

  const columns: DataTableColumn<EmployeeLicense>[] = [
    {
      key: 'license_name',
      label: 'กลุ่มสิทธิ์',
      render: (_, row) => {
        const isSelected = row.license_id === selected?.license_id;
        const label = (
          <>
            <span className="[overflow-wrap:anywhere]">{row.license_name}</span>
            {isOwn(row) && <span className="ka-badge ka-badge--info ml-2 align-middle">ของคุณ</span>}
          </>
        );
        return canViewPermissions ? (
          <button
            type="button"
            onClick={() => requestSelect(row)}
            aria-current={isSelected ? 'true' : undefined}
            className={`text-left font-medium hover:text-[var(--brand-ink)] hover:underline ${
              isSelected ? 'text-[var(--brand-ink)]' : ''
            }`}
          >
            {label}
          </button>
        ) : (
          <span className="font-medium">{label}</span>
        );
      },
    },
    {
      key: 'employee_count',
      label: 'พนักงาน',
      width: '96px',
      render: (value) => <span className="numeric">{Number(value ?? 0)} คน</span>,
    },
  ];

  const rowMenu = (row: EmployeeLicense): RowMenuItem[] => [
    ...(canViewPermissions
      ? [{ label: 'ดูสิทธิ์รายเมนู', icon: 'view' as const, onSelect: () => requestSelect(row) }]
      : []),
    ...(canEditLicense
      ? [
          {
            label: 'แก้ชื่อ',
            icon: 'edit' as const,
            onSelect: () => {
              setFormLicense(row);
              setFormOpen(true);
            },
          },
        ]
      : []),
    ...(canDeleteLicense
      ? [{ label: 'ลบ', icon: 'delete' as const, tone: 'danger' as const, onSelect: () => setLicenseToDelete(row) }]
      : []),
  ];
  const hasRowMenu = canViewPermissions || canEditLicense || canDeleteLicense;

  return (
    <div className="bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8">
      {loading && <LoadingSkeleton />}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(320px,400px)_minmax(0,1fr)] xl:items-start">
        <section ref={listRef} tabIndex={-1} className="min-w-0 rounded-2xl bg-[var(--bg-surface)] shadow-sm" aria-labelledby="license-list-title">
          <div className="border-b border-[var(--border)] p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 id="license-list-title" className="text-lg font-semibold text-[var(--ink)]">
                  กลุ่มสิทธิ์
                </h2>
                <p className="mt-1 text-sm text-[var(--ink-muted)]">
                  {canViewPermissions ? 'เลือกกลุ่มเพื่อดูหรือกำหนดสิทธิ์รายเมนู' : 'รายชื่อกลุ่มสิทธิ์ของพนักงาน'}
                </p>
              </div>
              {canAddLicense && (
                <button
                  type="button"
                  onClick={() => {
                    setFormLicense(null);
                    setFormOpen(true);
                  }}
                  className="ka-btn ka-btn--primary"
                >
                  สร้างกลุ่มสิทธิ์
                </button>
              )}
            </div>

            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    handleSearch();
                  }
                }}
                placeholder="ค้นหาจากชื่อกลุ่มสิทธิ์"
                aria-label="ค้นหากลุ่มสิทธิ์"
                className="ka-input min-w-0 flex-1"
              />
              <div className="flex gap-2">
                <button type="button" onClick={handleSearch} className="ka-btn ka-btn--primary">
                  ค้นหา
                </button>
                <button type="button" onClick={handleClearSearch} className="ka-btn">
                  ล้าง
                </button>
              </div>
            </div>
          </div>

          {listError && (
            <div role="alert" className="ka-banner ka-banner--danger mx-4 mt-4">
              <span>
                {listError}{' '}
                <button
                  type="button"
                  className="font-semibold underline"
                  onClick={() => {
                    focusList();
                    askAgain();
                  }}
                >
                  ลองอีกครั้ง
                </button>
              </span>
            </div>
          )}

          {/* A failed load with nothing to show must not read "ไม่พบข้อมูล". */}
          <div className="p-2" hidden={Boolean(listError) && !licenses?.data.length}>
            <DataTable
              activeFilters={appliedSearch ? [`ค้นหา: ${appliedSearch}`] : []}
              onClearFilters={() => {
                focusList();
                handleClearSearch();
              }}
              data={licenses?.data || []}
              columns={columns}
              keyField="license_id"
              rowActions={hasRowMenu ? { getLabel: (row) => row.license_name, items: rowMenu } : undefined}
              loading={loading && !licenses}
              className="bg-[var(--bg-surface)]"
              paginationMeta={licenses?.meta ?? null}
              currentPage={currentPage}
              onPageChange={setCurrentPage}
            />
          </div>
        </section>

        <div ref={matrixRef} className="min-w-0 scroll-mt-20">
          {!canViewPermissions ? (
            <div className="ka-card ka-empty">
              <strong>ไม่มีสิทธิ์ดูสิทธิ์รายเมนู</strong>
              <span>ต้องมีสิทธิ์ดูของเมนู employee_permissions กรุณาติดต่อผู้ดูแลระบบ</span>
            </div>
          ) : selected ? (
            <PermissionMatrix
              key={selected.license_id}
              license={selected}
              canEdit={canEditPermissions}
              isOwnLicense={isOwn(selected)}
              onDirtyChange={setMatrixDirty}
              onSaved={() => {
                // Menus and buttons follow the new set at once for the saver's own group.
                if (isOwn(selected)) void refreshSession();
              }}
            />
          ) : (
            <div className="ka-card ka-empty">
              <div className="ka-empty__art" aria-hidden="true">
                <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
              </div>
              <strong>ยังไม่ได้เลือกกลุ่มสิทธิ์</strong>
              <span>เลือกกลุ่มจากรายการเพื่อดูสิทธิ์รายเมนู</span>
            </div>
          )}
        </div>
      </div>

      {(canAddLicense || canEditLicense) && (
        <LicenseFormModal
          isOpen={formOpen}
          license={formLicense}
          onClose={() => {
            setFormOpen(false);
            setFormLicense(null);
          }}
          onSaved={handleSaved}
        />
      )}

      <ConfirmDialog
        isOpen={!!licenseToDelete}
        title="ยืนยันการลบกลุ่มสิทธิ์"
        message={`ลบกลุ่มสิทธิ์ "${licenseToDelete?.license_name ?? ''}" และสิทธิ์รายเมนูทั้งหมดของกลุ่มนี้? ลบได้เฉพาะกลุ่มที่ไม่มีพนักงานใช้อยู่`}
        onConfirm={() => void handleDelete()}
        onCancel={() => setLicenseToDelete(null)}
      />

      <ConfirmDialog
        isOpen={!!pendingSelect}
        title="ทิ้งการเปลี่ยนแปลงที่ยังไม่บันทึก?"
        message={`สิทธิ์ของกลุ่ม "${selected?.license_name ?? ''}" มีการเปลี่ยนที่ยังไม่บันทึก ถ้าเปลี่ยนไปกลุ่ม "${pendingSelect?.license_name ?? ''}" การเปลี่ยนนั้นจะหายไป`}
        bottom_className="ka-btn ka-btn--primary min-h-11"
        onConfirm={() => pendingSelect && select(pendingSelect)}
        onCancel={() => setPendingSelect(null)}
      />

      <ConfirmDialog
        isOpen={!!pendingHref}
        title="ทิ้งการเปลี่ยนแปลงที่ยังไม่บันทึก?"
        message={`สิทธิ์ของกลุ่ม "${selected?.license_name ?? ''}" มีการเปลี่ยนที่ยังไม่บันทึก ถ้าออกจากหน้านี้การเปลี่ยนนั้นจะหายไป`}
        bottom_className="ka-btn ka-btn--primary min-h-11"
        onConfirm={() => pendingHref && router.push(pendingHref)}
        onCancel={() => setPendingHref(null)}
      />

      <ActionResultDialog
        // A delete is told once the list has answered: closed earlier, focus would return to the deleted row and vanish with it.
        isOpen={result.isOpen && !(result.status === 'success' && result.action === 'delete' && loading)}
        status={result.status}
        action={result.action}
        message={result.message}
        onClose={() => {
          setResult((previous) => ({ ...previous, isOpen: false }));
          if (result.status === 'success' && result.action === 'delete') focusList();
        }}
      />
    </div>
  );
}
