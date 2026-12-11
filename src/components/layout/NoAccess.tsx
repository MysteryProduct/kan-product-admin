/** Shown in place of a page the employee's permissions do not open. */
export default function NoAccess() {
  return (
    <div className="p-6">
      <div className="surface max-w-xl rounded-xl p-6">
        <h2 className="mb-2 text-lg font-semibold text-[var(--color-text-primary)]">ไม่พบสิทธิ์การเข้าถึง</h2>
        <p className="text-sm text-[var(--color-text-secondary)]">คุณไม่มีสิทธิ์ดูหน้านี้ กรุณาติดต่อผู้ดูแลระบบ</p>
      </div>
    </div>
  );
}
