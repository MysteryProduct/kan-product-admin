'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DataTable, DataTableColumn } from '@/components/DataTable';
import ActionResultDialog, { ActionResultDialogAction } from '@/components/ActionResultDialog';
import ConfirmDialog from '@/components/ConfirmDialog';
import StatusBadge from '@/components/StatusBadge';
import LoadingSkeleton from '@/components/LoadingSkeleton';
import type { RowMenuItem } from '@/components/RowMenu';
import { usePermissions } from '@/hooks/usePermissions';
import { createLatestGate } from '@/lib/latest-request';
import { useAuth } from '@/contexts/AuthContext';
import EmployeeModel from '@/models/employee';
import type { Employee, EmployeeResponse } from '@/types/employee';
import EmployeeFormModal from './components/employee-form-modal';
import EmployeePasswordModal from './components/employee-password-modal';

const employeeModel = new EmployeeModel();

type ResultState = { isOpen: boolean; status: 'success' | 'error'; action: ActionResultDialogAction; message: string };

export default function EmployeesPage() {
  const { can } = usePermissions();
  const { user, forgetSession } = useAuth();
  const canEdit = can('employees', 'edit');
  const canAssignLicense = can('employee_permissions', 'edit');
  // Assigning a license grants that license's rights, so adding an employee also takes
  // employee_permissions:edit (TASK-0069); the API enforces the same pair.
  const canAdd = can('employees', 'add') && can('employee_permissions', 'edit');

  const [employees, setEmployees] = useState<EmployeeResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [employeeToEdit, setEmployeeToEdit] = useState<Employee | null>(null);
  const [employeeForPassword, setEmployeeForPassword] = useState<Employee | null>(null);
  const [employeeToDisable, setEmployeeToDisable] = useState<Employee | null>(null);
  const [employeeToReset, setEmployeeToReset] = useState<Employee | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [result, setResult] = useState<ResultState>({ isOpen: false, status: 'success', action: 'insert', message: '' });

  // The button that retried, cleared or deleted leaves the page, so focus moves to the list instead of being lost.
  const listRef = useRef<HTMLElement>(null);
  const focusList = () => listRef.current?.focus();
  // A slower answer to an older query must not replace the current one.
  const listGate = useRef(createLatestGate());
  const requestEmployees = useCallback(() => {
    const ticket = listGate.current.begin();
    return employeeModel.getEmployees(currentPage, 10, appliedSearch)
      .then((response) => {
        if (listGate.current.isLatest(ticket)) setEmployees(response);
      })
      .catch((error) => {
        if (!listGate.current.isLatest(ticket)) return;
        setListError(error instanceof Error ? error.message : 'โหลดรายการพนักงานไม่สำเร็จ');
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
    void requestEmployees();
  }, [requestEmployees, reload]);

  // An edit can take its row out of the search or off this page, with the button focus had returned to.
  // An open dialog holds focus itself, so this waits until it is closed.
  const dialogOpen = formOpen || !!employeeToEdit || !!employeeForPassword || !!employeeToDisable || !!employeeToReset || result.isOpen;
  useEffect(() => {
    if (loading || dialogOpen || !rowMayLeave.current) return;
    rowMayLeave.current = false;
    if (document.activeElement === document.body) listRef.current?.focus();
  }, [loading, dialogOpen]);

  const handleSearch = () => {
    setCurrentPage(1);
    setAppliedSearch(search.trim());
  };

  const handleClearSearch = () => {
    setSearch('');
    setAppliedSearch('');
    setCurrentPage(1);
  };

  const handleEdited = (username: string) => {
    setEmployeeToEdit(null);
    setResult({ isOpen: true, status: 'success', action: 'update', message: `แก้ไขข้อมูลพนักงาน ${username} แล้ว` });
    askAgain();
  };

  const handlePasswordSet = (employee: Employee) => {
    setEmployeeForPassword(null);
    setResult({
      isOpen: true,
      status: 'success',
      action: 'update',
      message: `ตั้งรหัสผ่านใหม่ให้ ${employee.employee_username} แล้ว พนักงานต้องเข้าสู่ระบบใหม่ทุกเครื่อง`,
    });
    // A reset of one's own password ends this session as well.
    if (employee.employee_id === user?.employee_id) forgetSession();
  };

  const handleSaved = (username: string) => {
    setFormOpen(false);
    setResult({ isOpen: true, status: 'success', action: 'insert', message: `เพิ่มพนักงาน ${username} แล้ว` });
    setCurrentPage(1);
    askAgain();
  };

  const setDisabled = async (employee: Employee, disabled: boolean) => {
    try {
      await employeeModel.setDisabled(employee.employee_id, disabled);
      setResult({
        isOpen: true,
        status: 'success',
        action: 'update',
        message: `${disabled ? 'ปิด' : 'เปิด'}ใช้งานพนักงาน ${employee.employee_username} แล้ว`,
      });
      askAgain();
    } catch (error) {
      setResult({
        isOpen: true,
        status: 'error',
        action: 'update',
        message: error instanceof Error ? error.message : 'เปลี่ยนสถานะพนักงานไม่สำเร็จ',
      });
    }
  };

  const resetSecondFactor = async (employee: Employee) => {
    setResetting(true);
    setResetError(null);
    try {
      await employeeModel.resetSecondFactor(employee.employee_id);
      setEmployeeToReset(null);
      setResult({
        isOpen: true,
        status: 'success',
        action: 'update',
        message: `รีเซ็ตยืนยันตัวตนสองขั้นของ ${employee.employee_username} แล้ว`,
      });
    } catch (error) {
      setResetError(error instanceof Error ? error.message : 'รีเซ็ตไม่สำเร็จ กรุณาลองใหม่');
    } finally {
      setResetting(false);
    }
  };

  // Short facts share a column, so the table fits beside the open sidebar from 640px up without scrolling sideways.
  const columns: DataTableColumn<Employee>[] = [
    {
      key: 'employee_username',
      label: 'พนักงาน',
      render: (_, row) => (
        <div className="[overflow-wrap:anywhere]">
          <span className="font-semibold">{row.employee_username}</span>
          {row.employee_id === user?.employee_id && (
            <span className="ka-badge ka-badge--info ml-2 align-middle">คุณ</span>
          )}
          <p className="font-normal">
            {row.employee_firstname} {row.employee_lastname}
          </p>
          <p className="text-sm font-normal text-[var(--ink-muted)]">{row.employee_email || '-'}</p>
        </div>
      ),
    },
    {
      key: 'employee_phone',
      label: 'เบอร์โทร',
      width: '120px',
      render: (value) => <span className="numeric [overflow-wrap:anywhere]">{String(value || '-')}</span>,
    },
    {
      key: 'license_name',
      label: 'กลุ่มสิทธิ์',
      width: '152px',
      render: (value) => <span className="[overflow-wrap:anywhere]">{String(value || '-')}</span>,
    },
    {
      key: 'employee_disabled_at',
      label: 'สถานะ',
      width: '116px',
      render: (value) => (
        <StatusBadge tone={value ? 'neutral' : 'success'}>{value ? 'ปิดใช้งาน' : 'ใช้งาน'}</StatusBadge>
      ),
    },
  ];

  const rowMenu = (row: Employee): RowMenuItem[] => {
    const disabled = !!row.employee_disabled_at;
    const isOwn = row.employee_id === user?.employee_id;
    const items: RowMenuItem[] = [];
    if (canEdit) items.push({ label: 'แก้ไข', icon: 'edit', onSelect: () => setEmployeeToEdit(row) });
    // Holding someone's account is holding their rights; the API refuses it too (TASK-0428).
    const mayControl = canEdit && (isOwn || canAssignLicense);
    if (mayControl) items.push({ label: 'ตั้งรหัสผ่านใหม่', icon: 'key', onSelect: () => setEmployeeForPassword(row) });
    if (mayControl && disabled) {
      items.push({ label: 'เปิดใช้งาน', icon: 'check', onSelect: () => void setDisabled(row, false) });
    }
    // One's own is changed from the account menu, where the password and a code are asked for.
    if (canAssignLicense && !isOwn) {
      items.push({
        label: 'รีเซ็ตยืนยันตัวตนสองขั้น',
        icon: 'lock',
        tone: 'danger',
        onSelect: () => {
          setResetError(null);
          setEmployeeToReset(row);
        },
      });
    }
    // Disabling one's own account would lock the admin out, so the API refuses it too.
    if (mayControl && !disabled && !isOwn) {
      items.push({ label: 'ปิดใช้งาน', icon: 'cancel', tone: 'danger', onSelect: () => setEmployeeToDisable(row) });
    }
    return items;
  };

  return (
    <div className="bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8">
      {loading && <LoadingSkeleton />}

      <section ref={listRef} tabIndex={-1} className="min-w-0 rounded-2xl bg-[var(--bg-surface)] shadow-sm" aria-labelledby="employee-list-title">
        <div className="border-b border-[var(--border)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="employee-list-title" className="text-lg font-semibold text-[var(--ink)]">
                พนักงาน
              </h2>
              <p className="mt-1 text-sm text-[var(--ink-muted)]">รายชื่อพนักงานและกลุ่มสิทธิ์ที่ใช้งานอยู่</p>
            </div>
            {canAdd && (
              <button type="button" onClick={() => setFormOpen(true)} className="ka-btn ka-btn--primary">
                เพิ่มพนักงาน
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
              placeholder="ค้นหาจากชื่อผู้ใช้ ชื่อ นามสกุล หรืออีเมล"
              aria-label="ค้นหาพนักงาน"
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
        <div className="p-2" hidden={Boolean(listError) && !employees?.data.length}>
          <DataTable
            activeFilters={appliedSearch ? [`ค้นหา: ${appliedSearch}`] : []}
            onClearFilters={() => {
              focusList();
              handleClearSearch();
            }}
            data={employees?.data || []}
            columns={columns}
            keyField="employee_id"
            rowActions={canEdit || canAssignLicense ? { getLabel: (row) => row.employee_username, items: rowMenu } : undefined}
            loading={loading && !employees}
            className="bg-[var(--bg-surface)]"
            paginationMeta={employees?.meta ?? null}
            currentPage={currentPage}
            onPageChange={setCurrentPage}
          />
        </div>
      </section>

      {canAdd && (
        <EmployeeFormModal
          isOpen={formOpen}
          canAssignLicense={canAssignLicense}
          onClose={() => setFormOpen(false)}
          onSaved={handleSaved}
        />
      )}

      {canEdit && (
        <>
          <EmployeeFormModal
            isOpen={!!employeeToEdit}
            employee={employeeToEdit}
            canAssignLicense={canAssignLicense}
            isOwn={!!employeeToEdit && employeeToEdit.employee_id === user?.employee_id}
            onClose={() => setEmployeeToEdit(null)}
            onSaved={handleEdited}
          />
          <EmployeePasswordModal
            isOpen={!!employeeForPassword}
            employee={employeeForPassword}
            isOwn={!!employeeForPassword && employeeForPassword.employee_id === user?.employee_id}
            onClose={() => setEmployeeForPassword(null)}
            onSaved={handlePasswordSet}
          />
        </>
      )}

      <ConfirmDialog
        isOpen={!!employeeToDisable}
        title="ยืนยันการปิดใช้งานพนักงาน"
        message={`ปิดใช้งาน "${employeeToDisable?.employee_username ?? ''}"? พนักงานจะเข้าสู่ระบบไม่ได้และ session ที่ใช้อยู่จะหมดผลทันที ข้อมูลและเอกสารที่เกี่ยวข้องยังอยู่ครบ เปิดใช้งานกลับได้ภายหลัง`}
        onConfirm={() => employeeToDisable && void setDisabled(employeeToDisable, true)}
        onCancel={() => setEmployeeToDisable(null)}
      />

      <ConfirmDialog
        isOpen={!!employeeToReset}
        title="รีเซ็ตยืนยันตัวตนสองขั้น"
        description=""
        message={`${employeeToReset?.employee_username ?? ''} จะออกจากระบบทุกเครื่อง และต้องตั้งค่าใหม่เมื่อเข้าสู่ระบบครั้งหน้า`}
        confirmLabel="รีเซ็ต"
        busyLabel="กำลังรีเซ็ต…"
        busy={resetting}
        error={resetError}
        closeOnConfirm={false}
        onConfirm={() => employeeToReset && void resetSecondFactor(employeeToReset)}
        onCancel={() => setEmployeeToReset(null)}
      />

      <ActionResultDialog
        isOpen={result.isOpen}
        status={result.status}
        action={result.action}
        message={result.message}
        onClose={() => setResult((previous) => ({ ...previous, isOpen: false }))}
      />
    </div>
  );
}
