'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import EmployeeLicenseModel from '@/models/employee-license';
import ActionResultDialog from '@/components/ActionResultDialog';
import { adminMenu } from '@/lib/admin-menu';
import { getPathsForMenu } from '@/lib/permission-routes';
import {
  PERMISSION_ACTIONS,
  PERMISSION_ACTION_LABELS,
  PermissionDraft,
  SelectionState,
  changedMenuIds,
  columnState,
  draftFromMenus,
  groupMenus,
  rowState,
  setColumn,
  setRow,
  toSavePayload,
  toggleCell,
} from '@/lib/permission-matrix';
import type { EmployeeLicense, LicensePermissionMatrix } from '@/types/employee-license';
import '../permission-matrix.css';

interface PermissionMatrixProps {
  license: EmployeeLicense;
  canEdit: boolean;
  isOwnLicense: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSaved: () => void;
}

const licenseModel = new EmployeeLicenseModel();

const SIDEBAR_LEAVES = adminMenu.flatMap((section) => section.items.flatMap((item) => item.subItems ?? []));

// Thai page titles from the sidebar; menus without a page keep their API name. A menu that
// opens several pages is named by its first one (reversed, so the first entry is set last).
const MENU_TITLES = new Map<string, string>([
  ...SIDEBAR_LEAVES.map((leaf) => [leaf.menu_name, leaf.title] as const).reverse(),
  ['stock_material', 'สต็อกวัตถุดิบ'],
  ['stock_product', 'สต็อกสินค้าสำเร็จรูป'],
]);

// The Admin pages a menu actually controls: its sidebar link and the routes gated on it. The
// menu_url column is not used: `license` stores /admin/license, but that page checks
// employee_licenses.
const adminPagesFor = (menuName: string) => [
  ...new Set([
    ...SIDEBAR_LEAVES.filter((leaf) => leaf.menu_name.toLowerCase() === menuName.toLowerCase()).map(
      (leaf) => leaf.href,
    ),
    ...getPathsForMenu(menuName),
  ]),
];

function TriStateCheckbox({
  state,
  label,
  text,
  disabled,
  onChange,
}: {
  state: SelectionState;
  label: string;
  /** Shown beside the box on a card, where no column header names it. */
  text: string;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = state === 'some';
  }, [state]);
  return (
    <label className="ka-check-hit">
      <input
        ref={ref}
        type="checkbox"
        className="ka-check"
        checked={state === 'all'}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="ka-perm__act" aria-hidden="true">
        {text}
      </span>
    </label>
  );
}

export default function PermissionMatrix({
  license,
  canEdit,
  isOwnLicense,
  onDirtyChange,
  onSaved,
}: PermissionMatrixProps) {
  const [matrix, setMatrix] = useState<LicensePermissionMatrix | null>(null);
  const [original, setOriginal] = useState<PermissionDraft>({});
  const [draft, setDraft] = useState<PermissionDraft>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);

  const apply = (next: LicensePermissionMatrix) => {
    const loaded = draftFromMenus(next.menus);
    setMatrix(next);
    setOriginal(loaded);
    setDraft(loaded);
  };

  const request = useCallback(
    () =>
      licenseModel
        .getPermissions(license.license_id)
        .then(apply)
        .catch((error) => {
          setMatrix(null);
          setLoadError(error instanceof Error ? error.message : 'โหลดสิทธิ์ของกลุ่มนี้ไม่สำเร็จ');
        })
        .finally(() => setLoading(false)),
    [license.license_id],
  );

  // Another license shows the loading state at once (during render); the effect only sends the request.
  const [requested, setRequested] = useState<string | null>(null);
  if (requested !== license.license_id) {
    setRequested(license.license_id);
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
  }

  useEffect(() => {
    void request();
  }, [request]);

  const load = () => {
    setLoading(true);
    setLoadError(null);
    setSaveError(null);
    return request();
  };

  const changed = useMemo(() => changedMenuIds(original, draft), [original, draft]);
  const dirty = changed.length > 0;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const groups = useMemo(() => groupMenus(matrix?.menus ?? []), [matrix]);
  const menuTitle = (menuName: string) => MENU_TITLES.get(menuName) ?? menuName;
  const editable = canEdit && !saving;

  // The save button is disabled while it saves, which drops its focus; a refused save gives it back.
  useEffect(() => {
    if (saveError && document.activeElement === document.body) saveRef.current?.focus();
  }, [saveError]);

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      apply(await licenseModel.savePermissions(license.license_id, toSavePayload(draft)));
      setSavedOpen(true);
      onSaved();
    } catch (error) {
      // The ticks stay as they are so the change can be corrected and resent.
      setSaveError(error instanceof Error ? error.message : 'บันทึกสิทธิ์ไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="ka-card min-w-0" aria-labelledby="permission-matrix-title" aria-busy={loading}>
      <div className="ka-card__head flex-wrap">
        <div className="min-w-0">
          <h2 ref={titleRef} tabIndex={-1} id="permission-matrix-title" className="ka-card__title break-words">
            สิทธิ์รายเมนู: {license.license_name}
          </h2>
          <p className="ka-help mt-1">
            {canEdit
              ? 'ติ๊กสิ่งที่กลุ่มนี้ทำได้ในแต่ละเมนู แล้วกดบันทึกครั้งเดียว มีผลกับพนักงานในกลุ่มตั้งแต่คำขอถัดไป'
              : 'ดูได้อย่างเดียว คุณไม่มีสิทธิ์แก้ไขสิทธิ์รายเมนู'}
          </p>
        </div>
        {isOwnLicense && <span className="ka-badge ka-badge--info">กลุ่มสิทธิ์ของคุณ</span>}
      </div>

      {loading && (
        <div className="space-y-3 p-6" aria-label="กำลังโหลดสิทธิ์">
          {Array.from({ length: 6 }, (_, index) => (
            <div key={index} className="ka-skel h-8 w-full" />
          ))}
        </div>
      )}

      {!loading && loadError && (
        <div className="space-y-3 p-6">
          <div role="alert" className="ka-banner ka-banner--danger">
            <span>{loadError}</span>
          </div>
          <button type="button" className="ka-btn" onClick={() => void load()}>
            ลองโหลดอีกครั้ง
          </button>
        </div>
      )}

      {!loading && matrix && (
        <>
          {saveError && (
            <div role="alert" className="ka-banner ka-banner--danger m-4 whitespace-pre-line">
              <span>
                <strong>บันทึกไม่สำเร็จ</strong> {saveError} ค่าที่ติ๊กไว้ยังอยู่
              </span>
            </div>
          )}

          {/* Below its own 500px the same table is laid out as one card per menu, so its roles are written out. */}
          <div className={canEdit ? 'ka-perm' : 'ka-perm ka-perm--readonly'}>
            <span id="permission-matrix-changed" hidden>
              แก้แล้ว ยังไม่บันทึก
            </span>
            {/* Shorter on a phone so the save buttons stay on the same screen as the cards. */}
            <div className="ka-table-scroll max-h-[max(52vh,280px)] md:max-h-[70vh]">
              <table role="table" className="ka-table">
                <caption className="sr-only">สิทธิ์ของกลุ่ม {license.license_name} แยกตามเมนูและการกระทำ</caption>
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader" scope="col">
                      <span className="ka-perm__menu">เมนู</span>
                      <span className="ka-perm__every">ทุกเมนู</span>
                    </th>
                    <th role="columnheader" scope="col" className="ka-perm__all text-center">
                      ทั้งแถว
                    </th>
                    {PERMISSION_ACTIONS.map((action) => (
                      <th key={action} role="columnheader" scope="col" className="ka-perm__tick text-center">
                        <span className="ka-perm__head">
                          <span className="ka-perm__label">{PERMISSION_ACTION_LABELS[action]}</span>
                          {canEdit && (
                            <TriStateCheckbox
                              state={columnState(draft, action)}
                              label={`${PERMISSION_ACTION_LABELS[action]} ทุกเมนู`}
                              text={PERMISSION_ACTION_LABELS[action]}
                              disabled={!editable}
                              onChange={(checked) => setDraft((current) => setColumn(current, action, checked))}
                            />
                          )}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  {groups.map((group) => (
                    <MatrixGroup key={group.group} group={group.group}>
                      {group.menus.map((menu) => {
                        const title = menuTitle(menu.menu_name);
                        const pages = adminPagesFor(menu.menu_name);
                        const flags = draft[menu.menu_id];
                        const isChanged = changed.includes(menu.menu_id);
                        return (
                          <tr key={menu.menu_id} role="row">
                            <th role="rowheader" scope="row">
                              <span className="ka-perm__name">
                                {title}
                                {isChanged && <span className="ka-badge ka-badge--warning">แก้แล้ว</span>}
                              </span>
                              <span className="ka-perm__sub">
                                {pages.length ? pages.join(', ') : 'ไม่ได้คุมหน้าใดใน Admin'}
                              </span>
                            </th>
                            <td role="cell" className="ka-perm__all text-center">
                              <TriStateCheckbox
                                state={rowState(draft, menu.menu_id)}
                                label={`ทุกการกระทำของ ${title}`}
                                text="ทุกการกระทำ"
                                disabled={!editable}
                                onChange={(checked) => setDraft((current) => setRow(current, menu.menu_id, checked))}
                              />
                            </td>
                            {PERMISSION_ACTIONS.map((action) => {
                              const ticked = flags?.[`permission_${action}`] === true;
                              const edited = ticked !== (original[menu.menu_id]?.[`permission_${action}`] === true);
                              return (
                                <td key={action} role="cell" className="ka-perm__tick text-center">
                                  <label className="ka-check-hit">
                                    <input
                                      type="checkbox"
                                      className={edited ? 'ka-check ka-perm__edited' : 'ka-check'}
                                      checked={ticked}
                                      disabled={!editable}
                                      aria-label={`${PERMISSION_ACTION_LABELS[action]} ${title}`}
                                      aria-describedby={edited ? 'permission-matrix-changed' : undefined}
                                      onChange={() => setDraft((current) => toggleCell(current, menu.menu_id, action))}
                                    />
                                    <span className="ka-perm__act" aria-hidden="true">
                                      {PERMISSION_ACTION_LABELS[action]}
                                    </span>
                                  </label>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </MatrixGroup>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {canEdit && (
            <div className="flex flex-col gap-3 border-t border-[var(--border)] p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-[var(--ink-muted)]" aria-live="polite">
                {dirty ? (
                  <strong className="text-[var(--warning)]">มีการเปลี่ยน {changed.length} เมนูที่ยังไม่บันทึก</strong>
                ) : (
                  'ไม่มีการเปลี่ยนแปลง'
                )}
              </p>
              <div className="flex gap-2 max-sm:*:flex-1">
                <button
                  type="button"
                  className="ka-btn min-h-11"
                  disabled={!dirty || saving}
                  onClick={() => {
                    setDraft(original);
                    setSaveError(null);
                    // This button is disabled by the reset, so focus would be lost with it.
                    titleRef.current?.focus({ preventScroll: true });
                  }}
                >
                  คืนค่าเดิม
                </button>
                <button
                  ref={saveRef}
                  type="button"
                  className="ka-btn ka-btn--primary min-h-11"
                  disabled={!dirty || saving}
                  aria-busy={saving}
                  onClick={() => void handleSave()}
                >
                  {saving ? 'กำลังบันทึก…' : 'บันทึกสิทธิ์'}
                </button>
              </div>
            </div>
          )}
        </>
      )}

      <ActionResultDialog
        isOpen={savedOpen}
        status="success"
        action="update"
        message={`บันทึกสิทธิ์ของกลุ่ม ${license.license_name} แล้ว`}
        onClose={() => {
          setSavedOpen(false);
          // The save button is disabled again by now, so there is no opener to return focus to.
          titleRef.current?.focus();
        }}
      />
    </section>
  );
}

function MatrixGroup({ group, children }: { group: string; children: React.ReactNode }) {
  return (
    <>
      <tr role="row">
        <th role="rowheader" scope="colgroup" colSpan={2 + PERMISSION_ACTIONS.length}>
          {group}
        </th>
      </tr>
      {children}
    </>
  );
}
