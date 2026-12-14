'use client';

import { useCallback, useEffect, useState } from 'react';
import { DataTable, DataTableColumn } from '@/components/DataTable';
import ActionResultDialog, { ActionResultDialogAction } from '@/components/ActionResultDialog';
import ConfirmDialog from '@/components/ConfirmDialog';
import StatusBadge from '@/components/StatusBadge';
import LoadingSkeleton from '@/components/LoadingSkeleton';
import { usePermissions } from '@/hooks/usePermissions';
import { useAuth } from '@/contexts/AuthContext';
import EmployeeModel from '@/models/employee';
import type { Employee, EmployeeResponse } from '@/types/employee';
import EmployeeFormModal from './components/employee-form-modal';
import EmployeePasswordModal from './components/employee-password-modal';

const employeeModel = new EmployeeModel();

type ResultState = { isOpen: boolean; status: 'success' | 'error'; action: ActionResultDialogAction; message: string };

export default function EmployeesPage() {
  const { can } = usePermissions();
  const { user, logout } = useAuth();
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
  const [result, setResult] = useState<ResultState>({ isOpen: false, status: 'success', action: 'insert', message: '' });

  const requestEmployees = useCallback(
    (page = currentPage, query = appliedSearch) =>
      employeeModel
        .getEmployees(page, 10, query)
        .then(setEmployees)
        .catch((error) => setListError(error instanceof Error ? error.message : 'โหลดรายการพนักงานไม่สำเร็จ'))
        .finally(() => setLoading(false)),
    [currentPage, appliedSearch],
  );

  // A new query shows the loading state at once (during render); the effect only sends the request.
  const [requested, setRequested] = useState<[number, string] | null>(null);
  if (!requested || requested[0] !== currentPage || requested[1] !== appliedSearch) {
    setRequested([currentPage, appliedSearch]);
    setLoading(true);
    setListError(null);
  }

  useEffect(() => {
    void requestEmployees();
  }, [requestEmployees]);

  const fetchEmployees = (page = currentPage, query = appliedSearch) => {
    setLoading(true);
    setListError(null);
    return requestEmployees(page, query);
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

  const handleEdited = (username: string) => {
    setEmployeeToEdit(null);
    setResult({ isOpen: true, status: 'success', action: 'update', message: `แก้ไขข้อมูลพนักงาน ${username} แล้ว` });
    void fetchEmployees();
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
    if (employee.employee_id === user?.employee_id) logout();
  };

  const handleSaved = (username: string) => {
    setFormOpen(false);
    setResult({ isOpen: true, status: 'success', action: 'insert', message: `เพิ่มพนักงาน ${username} แล้ว` });
    if (currentPage === 1) void fetchEmployees(1);
    else setCurrentPage(1);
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
      await fetchEmployees();
    } catch (error) {
      setResult({
        isOpen: true,
        status: 'error',
        action: 'update',
        message: error instanceof Error ? error.message : 'เปลี่ยนสถานะพนักงานไม่สำเร็จ',
      });
    }
  };

  const columns: DataTableColumn<Employee>[] = [
    {
      key: 'employee_username',
      label: 'ชื่อผู้ใช้',
      render: (value) => <span className="font-medium break-words">{String(value)}</span>,
    },
    {
      key: 'employee_firstname',
      label: 'ชื่อ-นามสกุล',
      render: (_, row) => (
        <span className="break-words">
          {row.employee_firstname} {row.employee_lastname}
        </span>
      ),
    },
    { key: 'employee_email', label: 'อีเมล', render: (value) => <span className="break-all">{String(value)}</span> },
    { key: 'employee_phone', label: 'เบอร์โทร', render: (value) => String(value || '-') },
    {
      key: 'license_name',
      label: 'กลุ่มสิทธิ์',
      render: (value) => (value ? <span className="ka-badge ka-badge--info">{String(value)}</span> : '-'),
    },
    {
      key: 'employee_disabled_at',
      label: 'สถานะ',
      render: (value) => (
        <StatusBadge tone={value ? 'neutral' : 'success'}>{value ? 'ปิดใช้งาน' : 'ใช้งาน'}</StatusBadge>
      ),
    },
    ...(canEdit
      ? [
          {
            key: 'employee_id' as const,
            label: 'การจัดการ',
            width: '280px',
            render: (_: unknown, row: Employee) => {
              const disabled = !!row.employee_disabled_at;
              const isOwn = row.employee_id === user?.employee_id;
              // Holding someone's account is holding their rights; the API refuses it too (TASK-0428).
              const mayControl = isOwn || canAssignLicense;
              return (
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    className="ka-btn"
                    onClick={() => setEmployeeToEdit(row)}
                    aria-label={`แก้ไข ${row.employee_username}`}
                  >
                    แก้ไข
                  </button>
                  {mayControl && (
                    <button
                      type="button"
                      className="ka-btn"
                      onClick={() => setEmployeeForPassword(row)}
                      aria-label={`ตั้งรหัสผ่านใหม่ ${row.employee_username}`}
                    >
                      ตั้งรหัสผ่านใหม่
                    </button>
                  )}
                  {isOwn && !disabled ? (
                    // Disabling one's own account would lock the admin out, so the API refuses it too.
                    <span className="text-sm text-[var(--ink-muted)]">บัญชีของคุณ</span>
                  ) : mayControl ? (
                    <button
                      type="button"
                      className="ka-btn"
                      onClick={() => (disabled ? void setDisabled(row, false) : setEmployeeToDisable(row))}
                      aria-label={`${disabled ? 'เปิด' : 'ปิด'}ใช้งาน ${row.employee_username}`}
                    >
                      {disabled ? 'เปิดใช้งาน' : 'ปิดใช้งาน'}
                    </button>
                  ) : null}
                </div>
              );
            },
          },
        ]
      : []),
  ];

  return (
    <div className="bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8">
      {loading && <LoadingSkeleton />}

      <section className="min-w-0 rounded-2xl bg-[var(--bg-surface)] shadow-sm" aria-labelledby="employee-list-title">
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
              <button type="button" className="font-semibold underline" onClick={() => void fetchEmployees()}>
                ลองอีกครั้ง
              </button>
            </span>
          </div>
        )}

        <div className="p-2">
          <DataTable
            activeFilters={appliedSearch ? [`ค้นหา: ${appliedSearch}`] : []}
            onClearFilters={handleClearSearch}
            data={employees?.data || []}
            columns={columns}
            keyField="employee_id"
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
