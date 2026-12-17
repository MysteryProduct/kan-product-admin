'use client';

import { useEffect, useState } from 'react';
import { DataTable, type DataTableColumn } from '@/components/DataTable';
import FilterChip from '@/components/FilterChip';
import LoadErrorBanner from '@/components/LoadErrorBanner';
import Pagination from '@/components/Pagination';
import StatusBadge from '@/components/StatusBadge';
import { useNow } from '@/hooks/useNow';
import { getApiErrorMessage } from '@/lib/api-error';
import {
  DATA_REQUEST_KIND_LABELS,
  DATA_REQUEST_STATUS_LABELS,
  DATA_REQUEST_SUBJECT_LABELS,
  dataRequestBadge,
  dataRequestKindLabel,
  dataRequestName,
  dueLabel,
} from '@/lib/data-request';
import { formatThaiDate } from '@/lib/date-format';
import DataRequestModel from '@/models/data-request';
import type { DataRequest, DataRequestFilters, DataRequestList, DataRequestView } from '@/types/data-request';
import SfIcon from '../../store-fulfillment/components/sf-icon';

const dataRequestModel = new DataRequestModel();
const PAGE_SIZE = 20;

const VIEWS: { value: DataRequestView; label: string; empty: string }[] = [
  { value: 'open', label: 'ยังไม่ปิด', empty: 'ไม่มีคำขอที่ยังไม่ปิด' },
  { value: 'overdue', label: 'เกินกำหนด', empty: 'ไม่มีคำขอที่เกินกำหนด' },
  { value: 'closed', label: 'ปิดแล้ว', empty: 'ไม่มีคำขอที่ปิดแล้ว' },
];
const NO_FILTERS = { status: '', kind: '', subject: '' } as const;

const options = <T extends string>(labels: Record<T, string>) =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));

interface RequestListProps {
  /** False while a request is open over the list; coming back reads the list again. */
  active: boolean;
  onOpen: (dataRequestId: string) => void;
}

export default function RequestList({ active, onOpen }: RequestListProps) {
  const [filters, setFilters] = useState<DataRequestFilters>({ view: 'open', ...NO_FILTERS });
  const [page, setPage] = useState(1);
  const [reloads, setReloads] = useState(0);
  const [result, setResult] = useState<DataRequestList | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const now = useNow();

  useEffect(() => {
    if (!active) return;
    // Only the newest question may answer.
    let current = true;
    dataRequestModel
      .list(filters, page, PAGE_SIZE)
      .then((next) => {
        if (!current) return;
        setResult(next);
        // The last page may have emptied meanwhile; the API then answers the one before it.
        setPage(next.meta.page);
        setError('');
      })
      .catch((err: unknown) => {
        if (current) setError(getApiErrorMessage(err));
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [active, filters, page, reloads]);

  const apply = (next: Partial<DataRequestFilters>) => {
    setLoading(true);
    setError('');
    setPage(1);
    setFilters({ ...filters, ...next });
  };
  const changePage = (next: number) => {
    setLoading(true);
    setError('');
    setPage(next);
  };

  const activeFilters = [
    filters.status && `สถานะ: ${DATA_REQUEST_STATUS_LABELS[filters.status]}`,
    filters.kind && `ประเภทคำขอ: ${DATA_REQUEST_KIND_LABELS[filters.kind]}`,
    filters.subject && `ลูกค้า: ${DATA_REQUEST_SUBJECT_LABELS[filters.subject]}`,
  ].filter((name): name is string => Boolean(name));

  const customer = (row: DataRequest) => (
    <span className="block min-w-0">
      <button
        type="button"
        className={`ka-sf-link ka-dr-who ${row.member || !row.order?.saleOrderCode ? 'ka-dr-who--text' : ''}`}
        onClick={(event) => {
          // The row opens the request too; once is enough.
          event.stopPropagation();
          onOpen(row.dataRequestId);
        }}
      >
        {dataRequestName(row)}
      </button>
      <span className="ka-sf-cap block">{DATA_REQUEST_SUBJECT_LABELS[row.member ? 'member' : 'guest']}</span>
    </span>
  );
  const status = (row: DataRequest) => {
    const badge = dataRequestBadge(row);
    return (
      <span className="ka-dr-due">
        <StatusBadge tone={badge.tone} live={badge.live}>
          {badge.label}
        </StatusBadge>
        {row.status === 'new' && (
          <span className="ka-sf-cap">
            {row.member ? 'ส่งลิงก์' : 'โทรกลับ'}ภายใน {formatThaiDate(row.firstStepDueAt)}
          </span>
        )}
      </span>
    );
  };
  const timeLeft = (row: DataRequest) => {
    if (row.closed) return <span className="ka-sf-cap">ปิดเมื่อ {formatThaiDate(row.closed.at)}</span>;
    const due = dueLabel(row, now);
    return due.tone ? (
      <StatusBadge tone={due.tone}>{due.text}</StatusBadge>
    ) : (
      <span className="ka-sf-cap">{due.text}</span>
    );
  };

  const columns: DataTableColumn<DataRequest>[] = [
    { key: 'member', label: 'ลูกค้า', render: (_, row) => customer(row) },
    {
      key: 'kind',
      label: 'คำขอ',
      render: (_, row) => <span className="whitespace-nowrap">{dataRequestKindLabel(row)}</span>,
    },
    { key: 'status', label: 'สถานะ', render: (_, row) => status(row) },
    {
      key: 'receivedAt',
      label: 'วันที่รับ',
      render: (_, row) => <span className="whitespace-nowrap">{formatThaiDate(row.receivedAt)}</span>,
    },
    {
      key: 'dueAt',
      label: 'ครบกำหนดตอบ',
      render: (_, row) => (
        <span className="ka-dr-due">
          <span>{formatThaiDate(row.dueAt)}</span>
          {timeLeft(row)}
        </span>
      ),
    },
    {
      key: 'dataRequestId',
      label: 'เปิด',
      card: 'hide',
      render: () => (
        <span className="ka-sf-go">
          <SfIcon name="right" small />
        </span>
      ),
    },
  ];

  return (
    <section className="ka-sf-card ka-sf-card--clip">
      <div className="ka-sf-fbar">
        <div className="ka-seg" role="group" aria-label="คำขอที่แสดง">
          {VIEWS.map((view) => (
            <button
              key={view.value}
              type="button"
              aria-pressed={filters.view === view.value}
              onClick={() => apply({ view: view.value, ...(view.value === 'closed' && { status: '' }) })}
            >
              {view.label}
            </button>
          ))}
        </div>
        {filters.view !== 'closed' && (
          <FilterChip
            label="สถานะ"
            single
            options={options(DATA_REQUEST_STATUS_LABELS)}
            selected={filters.status ? [filters.status] : []}
            onChange={([value = '']) => apply({ status: value as DataRequestFilters['status'] })}
            resultCount={result?.meta.total}
          />
        )}
        <FilterChip
          label="ประเภทคำขอ"
          single
          options={options(DATA_REQUEST_KIND_LABELS)}
          selected={filters.kind ? [filters.kind] : []}
          onChange={([value = '']) => apply({ kind: value as DataRequestFilters['kind'] })}
          resultCount={result?.meta.total}
        />
        <FilterChip
          label="ลูกค้า"
          single
          options={options(DATA_REQUEST_SUBJECT_LABELS)}
          selected={filters.subject ? [filters.subject] : []}
          onChange={([value = '']) => apply({ subject: value as DataRequestFilters['subject'] })}
          resultCount={result?.meta.total}
        />
        <span className="ka-sf-found" aria-live="polite">
          {loading ? 'กำลังโหลด...' : result && !error ? `พบ ${result.meta.total} รายการ` : ''}
        </span>
      </div>

      {/* A page that failed to load shows only its error, never the rows of the page before it. */}
      <LoadErrorBanner
        message={error ? `โหลดรายการคำขอไม่สำเร็จ: ${error}` : null}
        onRetry={() => {
          setLoading(true);
          setReloads((count) => count + 1);
        }}
        className="m-4"
      />
      {error ? (
        <div className="ka-sf-pager">
          <Pagination meta={result?.meta ?? null} currentPage={page} onPageChange={changePage} />
        </div>
      ) : (
        <div className="ka-sf-flat ka-dr-list">
          <DataTable
            cardsBesideHelp
            data={result?.data ?? []}
            columns={columns}
            keyField="dataRequestId"
            pageSize={PAGE_SIZE}
            loading={loading && !result}
            disabled={loading}
            onRowClick={(row) => onOpen(row.dataRequestId)}
            paginationMeta={result?.meta ?? null}
            currentPage={page}
            onPageChange={changePage}
            emptyHint={VIEWS.find((view) => view.value === filters.view)?.empty}
            activeFilters={activeFilters}
            onClearFilters={() => apply(NO_FILTERS)}
            renderCard={(row) => (
              <div className="ka-sf-rowcard">
                {customer(row)}
                <div className="ka-dr-line">
                  <span>{dataRequestKindLabel(row)}</span>
                  {status(row)}
                </div>
                <div className="ka-dr-line">
                  <span className="ka-sf-cap">ครบกำหนด {formatThaiDate(row.dueAt)}</span>
                  {timeLeft(row)}
                </div>
              </div>
            )}
          />
        </div>
      )}
    </section>
  );
}
