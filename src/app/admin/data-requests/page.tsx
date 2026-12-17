'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { usePermissions } from '@/hooks/usePermissions';
import SfIcon from '../store-fulfillment/components/sf-icon';
import CreateDialog from './components/create-dialog';
import RequestDetail from './components/request-detail';
import RequestList from './components/request-list';
import '../store-fulfillment/store-fulfillment.css';
import './data-requests.css';

const PAGE_PATH = '/admin/data-requests';

function DataRequestsContent() {
  const { can } = usePermissions();
  const canView = can('data_requests', 'view');
  const canAdd = can('data_requests', 'add');
  const router = useRouter();
  // The address says which request is open, so a reload and the back button keep working.
  const requestId = useSearchParams().get('requestId');
  const [creating, setCreating] = useState(false);
  // The page scrolls inside the admin layout's <main>, not the window.
  const listScroll = useRef(0);
  // Takes the focus on the way back: the row may be gone from the list once its request is closed.
  const listTitle = useRef<HTMLHeadingElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    document.querySelector('main')?.scrollTo({ top: requestId ? 0 : listScroll.current });
    if (!requestId && wasOpen.current) listTitle.current?.focus({ preventScroll: true });
    wasOpen.current = !!requestId;
  }, [requestId]);

  function openRequest(id: string) {
    listScroll.current = document.querySelector('main')?.scrollTop ?? 0;
    router.push(`${PAGE_PATH}?requestId=${encodeURIComponent(id)}`, { scroll: false });
  }

  if (!canView) {
    return (
      <div className="ka-sf">
        <div className="ka-sf-card ka-sf-empty">
          <span className="ka-sf-empty__icon">
            <SfIcon name="lock" />
          </span>
          <h3>คุณไม่มีสิทธิ์เข้าถึงคำขอข้อมูลส่วนบุคคล</h3>
          <p className="ka-sf-sub">กรุณาติดต่อผู้ดูแลระบบ</p>
        </div>
      </div>
    );
  }

  return (
    <div className="ka-sf">
      {requestId && (
        <div className="ka-sf-view">
          <div className="ka-sf-backrow ka-sf-d-backrow">
            <button type="button" className="ka-sf-back" onClick={() => router.push(PAGE_PATH, { scroll: false })}>
              <SfIcon name="left" small />
              กลับไปรายการคำขอ
            </button>
          </div>
          {/* Keyed, so nothing of one customer is ever left on the next one's page. */}
          <RequestDetail key={requestId} requestId={requestId} />
        </div>
      )}

      {/* Stays mounted behind an open request, so going back finds the same filters and page. */}
      <div className="ka-sf-view" hidden={!!requestId}>
        <div className="ka-dr-top">
          <div>
            <h1 ref={listTitle} tabIndex={-1}>
              คำขอข้อมูลส่วนบุคคล
            </h1>
            <p className="ka-sf-sub">ตอบลูกค้าภายใน 30 วันนับจากวันที่รับคำขอ</p>
          </div>
          {canAdd && (
            <button type="button" className="ka-btn ka-btn--primary" onClick={() => setCreating(true)}>
              <SfIcon name="plus" small />
              รับคำขอ
            </button>
          )}
        </div>
        <RequestList active={!requestId} onOpen={openRequest} />
      </div>

      {creating && canAdd && (
        <CreateDialog
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            openRequest(id);
          }}
        />
      )}
    </div>
  );
}

export default function DataRequestsPage() {
  return (
    <Suspense fallback={null}>
      <DataRequestsContent />
    </Suspense>
  );
}
