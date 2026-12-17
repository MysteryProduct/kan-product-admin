'use client';

import { useEffect, useState } from 'react';
import ContactRequestModel from '@/models/contact-request';
import { ContactRequest, ContactRequestStatus } from '@/types/contact-request';
import { PaginationMeta } from '@/types/pagination';
import { DataTable, DataTableColumn } from '@/components/DataTable';
import { usePermissions } from '@/hooks/usePermissions';
import LoadingSkeletonProps from '@/components/LoadingSkeleton';
import { formatThaiDate } from '@/lib/date-format';
import { getApiErrorMessage } from '@/lib/api-error';
import ContactRequestDetailModal from './components/detail';
import { CONTACT_REQUEST_STATUS_TONE } from '@/lib/status-tones';
import StatusBadge from '@/components/StatusBadge';
import CustomSelect from '@/components/CustomSelect';

const contactRequestModel = new ContactRequestModel();

const statusLabels: Record<ContactRequestStatus, string> = {
  new: 'ใหม่',
  contacting: 'กำลังติดต่อ',
  closed: 'ปิดคำขอ',
};

export default function ContactRequestsPage() {
  const { can } = usePermissions();
  const canView = can('contact_requests', 'view');

  const [statusFilter, setStatusFilter] = useState<ContactRequestStatus | ''>(
    '',
  );
  const [currentPage, setCurrentPage] = useState(1);
  const [requests, setRequests] = useState<ContactRequest[]>([]);
  const [meta, setMeta] = useState<PaginationMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<ContactRequest | null>(null);

  useEffect(() => {
    if (!canView) return;
    fetchRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentPage, statusFilter, canView]);

  async function fetchRequests() {
    try {
      setLoading(true);
      setError('');
      const result = await contactRequestModel.getContactRequests(
        currentPage,
        20,
        statusFilter || undefined,
      );
      setRequests(result.data);
      setMeta(result.meta);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  const columns: DataTableColumn<ContactRequest>[] = [
    { key: 'contactRequestCode', label: 'เลขที่คำขอ' },
    { key: 'productName', label: 'สินค้า' },
    {
      key: 'contactName',
      label: 'ชื่อผู้ติดต่อ',
      render: (value, row) => (row.contactPhone ? (value as string) : <StatusBadge>ลบข้อมูลแล้ว</StatusBadge>),
    },
    { key: 'contactPhone', label: 'เบอร์โทร', render: (value) => (value as string) || '-' },
    { key: 'quantity', label: 'จำนวน' },
    {
      key: 'status',
      label: 'สถานะ',
      render: (value) => {
        const status = value as ContactRequestStatus;
        return (
          <StatusBadge tone={CONTACT_REQUEST_STATUS_TONE[status]} live={status === 'new'}>{statusLabels[status]}</StatusBadge>
        );
      },
    },
    {
      key: 'createdAt',
      label: 'วันที่ส่งคำขอ',
      render: (value) => formatThaiDate(value as string),
    },
    {
      key: 'contactRequestId',
      label: 'การจัดการ',
      render: (_value, row) => (
        <button
          type="button"
          onClick={() => setSelected(row)}
          className="text-[var(--brand-ink)] hover:underline"
        >
          {row.contactPhone ? 'ดู/จัดการ' : 'ดู'}
        </button>
      ),
    },
  ];

  if (!canView) {
    return (
      <div className="min-h-full bg-[var(--bg-page)] p-4 sm:p-6">
        <p className="text-[var(--color-text-secondary)]">
          คุณไม่มีสิทธิ์เข้าถึงคำขอติดต่อกลับ กรุณาติดต่อผู้ดูแลระบบ
        </p>
      </div>
    );
  }

  return (
    <div className="min-h-full bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8">
      <div className="ka-card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-[var(--border)] p-3 sm:flex-row sm:items-center sm:justify-between sm:p-4 md:p-6">
          <h1 className="text-lg font-semibold text-[var(--color-text-primary)]">
            คำขอติดต่อกลับ
          </h1>
          <CustomSelect
            aria-label="สถานะคำขอ"
            className="sm:w-56"
            value={statusFilter}
            onChange={(value) => {
              setStatusFilter(value as ContactRequestStatus | '');
              setCurrentPage(1);
            }}
            options={[
              { value: "", label: 'ทุกสถานะ' },
              ...(Object.keys(statusLabels) as ContactRequestStatus[]).map((value) => ({ value, label: statusLabels[value] })),
            ]}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-[var(--color-error)]">
          {error}
        </p>
      )}
      {loading && <LoadingSkeletonProps />}
      <div className="relative mt-4">
        <DataTable
          activeFilters={statusFilter ? [`สถานะ: ${statusLabels[statusFilter]}`] : []}
          onClearFilters={() => { setStatusFilter(''); setCurrentPage(1); }}
          data={requests}
          columns={columns}
          keyField="contactRequestId"
          disabled={loading}
          paginationMeta={meta}
          currentPage={currentPage}
          onPageChange={setCurrentPage}
        />
      </div>

      {selected && (
        <ContactRequestDetailModal
          isOpen
          onClose={() => setSelected(null)}
          contactRequest={selected}
          onSuccess={() => {
            setSelected(null);
            void fetchRequests();
          }}
        />
      )}
    </div>
  );
}
