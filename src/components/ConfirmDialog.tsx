import type { ComponentProps, ReactNode } from 'react';
import Modal from '@/components/Modal';

interface ConfirmDialogProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  title?: string;
  message: string;
  bottom_className?: string;
  /** The verb on the confirm button: "ลบสินค้า", not "ตกลง", for a step that cannot be undone. */
  confirmLabel?: string;
  cancelLabel?: string;
  /** `danger` (default) for deleting or cancelling; `neutral` for an ordinary confirmation. */
  tone?: 'danger' | 'neutral';
  /** Facts under the message, such as what a deletion takes away. */
  children?: ReactNode;
  /** The line under the title; the default asks to check before confirming. */
  description?: string;
  size?: ComponentProps<typeof Modal>['size'];
  placement?: ComponentProps<typeof Modal>['placement'];
  /** Extra classes on the dialog panel, for a page whose design draws its own dialog. */
  className?: string;
  /** A status icon before the title, for a dialog that draws no icon beside its message. */
  icon?: ReactNode;
  /**
   * `false` keeps the dialog open after the confirm button, for a caller that saves and closes it
   * itself on success; by default the dialog closes at once, as before.
   */
  closeOnConfirm?: boolean;
  /** While the confirmed command runs: the buttons wait, the dialog cannot close, the confirm button reads `busyLabel`. */
  busy?: boolean;
  busyLabel?: string;
  /** Why the command failed, shown in the dialog so it can be tried again. */
  error?: string | null;
}

export default function ConfirmDialog({
  isOpen,
  onConfirm,
  onCancel,
  title = 'ยืนยันการดำเนินการ',
  message,
  bottom_className = '',
  confirmLabel = 'ยืนยัน',
  cancelLabel = 'ยกเลิก',
  tone = 'danger',
  children,
  description = 'โปรดตรวจสอบข้อมูลก่อนยืนยัน',
  size = 'compact',
  placement,
  className,
  icon,
  closeOnConfirm = true,
  busy = false,
  busyLabel = 'กำลังดำเนินการ…',
  error = null,
}: ConfirmDialogProps) {
  // × calls onClose regardless of closeOnEscape, so a busy dialog ignores it here.
  const cancel = () => {
    if (!busy) onCancel();
  };
  return (
    <Modal
      isOpen={isOpen}
      onClose={cancel}
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      title={title}
      description={description}
      size={size}
      placement={placement}
      className={`ka-modal--confirm ${className ?? ''}`}
      icon={icon}
      iconTone="danger"
      footer={
        <>
          <button type="button" onClick={cancel} disabled={busy} className="ka-btn min-h-11">
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              onConfirm();
              if (closeOnConfirm) onCancel();
            }}
            className={`${bottom_className || `ka-btn ${tone === 'danger' ? 'ka-btn--danger' : 'ka-btn--primary'}`} min-h-11`}
          >
            {busy ? busyLabel : confirmLabel}
          </button>
        </>
      }
    >
      <div className="flex gap-4">
        <div className={`ka-dialog__icon ka-dialog__icon--still ${tone === 'danger' ? '' : 'ka-dialog__icon--warning'} h-11 w-11 shrink-0`} aria-hidden="true">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v4m0 4h.01M10.3 3.7 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z" />
          </svg>
        </div>
        <p className="break-words pt-2 text-[var(--ink-muted)]">{message}</p>
      </div>
      {children}
      {error && <p role="alert" className="ka-banner ka-banner--danger mt-3 break-words">{error}</p>}
    </Modal>
  );
}
