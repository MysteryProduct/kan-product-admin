'use client';

import { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import Modal from '@/components/Modal';
import Button from '@/components/Button';
import { getApiErrorMessage } from '@/lib/api-error';
import { customReviewModel } from '@/models/custom-review';
import type { RecipeMaterialLine, RecipeRefreshPreview, ReviewDetail } from '@/types/custom-review';

/** `key` says which open and retry the answer belongs to; any other key reads as loading. */
type Loaded =
  | { key: string; state: 'ready'; preview: RecipeRefreshPreview }
  | { key: string; state: 'error'; message: string };

type Row = { key: string; name: string; current: RecipeMaterialLine | null; next: RecipeMaterialLine | null };

const amount = (line: RecipeMaterialLine | null) =>
  line ? `${line.quantity.toLocaleString('th-TH')}${line.unit_name ? ` ${line.unit_name}` : ''}` : '—';

/** One row per material and unit, in the new recipe's order, then what only the old list had. */
function rows(p: RecipeRefreshPreview): Row[] {
  const key = (l: RecipeMaterialLine) => `${l.material_id}:${l.product_unit_id}`;
  const current = new Map(p.current.map((l) => [key(l), l]));
  const out: Row[] = p.next.map((l) => ({ key: key(l), name: l.material_name, current: current.get(key(l)) ?? null, next: l }));
  const seen = new Set(out.map((r) => r.key));
  for (const l of p.current) if (!seen.has(key(l))) out.push({ key: key(l), name: l.material_name, current: l, next: null });
  return out;
}

/**
 * TASK-0390 (P4 rev1): the materials of an approved request read again from
 * the recipe on sale, after the shop fixed it. The dialog shows both lists
 * first; only "ใช้สูตรนี้" writes, and price and deposit never change.
 */
export default function RecipeRefreshDialog({
  detail,
  isOpen,
  onClose,
  onRefreshed,
}: {
  detail: ReviewDetail;
  isOpen: boolean;
  onClose: () => void;
  onRefreshed: (next: ReviewDetail) => void;
}) {
  const [answer, setAnswer] = useState<Loaded | null>(null);
  const [tick, setTick] = useState(0);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const requestId = detail.requestId;
  const key = `${requestId}:${tick}`;
  const loaded: Loaded | { state: 'loading' } = answer && answer.key === key ? answer : { state: 'loading' };

  useEffect(() => {
    if (!isOpen) return;
    const ctrl = new AbortController();
    customReviewModel
      .previewRecipe(requestId, ctrl.signal)
      .then((preview) => setAnswer({ key, state: 'ready', preview }))
      .catch((err) => {
        if (axios.isCancel(err)) return;
        setAnswer({ key, state: 'error', message: getApiErrorMessage(err) });
      });
    return () => ctrl.abort();
  }, [isOpen, requestId, key]);

  const close = useCallback(() => {
    if (saving) return;
    setSaveError(null);
    // The next open reads the recipe again rather than showing this answer.
    setTick((n) => n + 1);
    onClose();
  }, [saving, onClose]);

  const confirm = async () => {
    if (loaded.state !== 'ready' || !loaded.preview.changed || saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      const next = await customReviewModel.refreshRecipe(requestId, loaded.preview.revision, loaded.preview.template_revision);
      setSaving(false);
      setTick((n) => n + 1);
      onRefreshed(next);
      onClose();
    } catch (err) {
      setSaving(false);
      setSaveError(getApiErrorMessage(err));
      // A publish or another write in between: show what holds now.
      if (axios.isAxiosError(err) && err.response?.status === 409) setTick((n) => n + 1);
    }
  };

  const preview = loaded.state === 'ready' ? loaded.preview : null;
  const table = preview ? rows(preview) : [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title={`ดึงสูตรล่าสุดของ ${detail.code}?`}
      size="standard"
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
      className="ka-cr-dlg"
      footer={
        <>
          <Button onClick={close} disabled={saving}>กลับ</Button>
          <Button variant="action" loading={saving} disabled={!preview?.changed} onClick={confirm}>
            ใช้สูตรนี้
          </Button>
        </>
      }
    >
      {saveError && (
        <div className="ka-cr-ban" role="alert">
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01" /></svg>
          <span>{saveError}</span>
        </div>
      )}
      {loaded.state === 'loading' && (
        <div className="ka-cr-rr-load" aria-busy="true" aria-label="กำลังโหลดสูตรล่าสุด">
          <span className="ka-skel" style={{ width: '70%' }} />
          <span className="ka-skel" style={{ width: '100%' }} />
          <span className="ka-skel" style={{ width: '85%' }} />
        </div>
      )}
      {loaded.state === 'error' && (
        <div className="ka-cr-ban" role="alert">
          <svg className="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15 9l-6 6M9 9l6 6" /></svg>
          <span style={{ flex: 1 }}>
            <b>{loaded.message}</b>
            <br />
            <Button size="sm" style={{ marginTop: 8 }} onClick={() => setTick((n) => n + 1)}>โหลดอีกครั้ง</Button>
          </span>
        </div>
      )}
      {preview && (
        <>
          <p className="ka-cr-dlg__d">
            วัตถุดิบที่จะจองตอนสร้างงานผลิต จากแบบ {preview.template_code} ฉบับ {preview.template_revision} ที่ขายอยู่ ·
            ราคาและมัดจำของคำขอไม่เปลี่ยน
          </p>
          {preview.draft_revision !== null && (
            <p className="ka-cr-cap ka-cr-rr-note">
              มีฉบับร่าง {preview.draft_revision} ที่ยังไม่เผยแพร่ ระบบใช้ฉบับที่ขายอยู่ ถ้าแก้สูตรไว้ในฉบับร่าง ให้เผยแพร่ก่อน
            </p>
          )}
          <table className="ka-cr-rr" aria-label="วัตถุดิบตอนนี้เทียบกับสูตรล่าสุด">
            <thead>
              <tr>
                <th scope="col">วัตถุดิบ</th>
                <th scope="col">ตอนนี้</th>
                <th scope="col">สูตรล่าสุด</th>
              </tr>
            </thead>
            <tbody>
              {table.map((r) => {
                const changed = r.current?.quantity !== r.next?.quantity;
                return (
                  <tr key={r.key}>
                    <th scope="row">{r.name}</th>
                    <td className="ka-cr-num">{amount(r.current)}</td>
                    <td className="ka-cr-num">
                      {amount(r.next)}
                      {changed && <span className="ka-cr-rr-tag">เปลี่ยน</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!preview.changed && <p className="ka-cr-cap ka-cr-rr-note">รายการตรงกับสูตรล่าสุดแล้ว ไม่ต้องดึงซ้ำ</p>}
        </>
      )}
    </Modal>
  );
}
