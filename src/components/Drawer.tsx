'use client';

import type { ReactNode } from 'react';
import Modal from '@/components/Modal';

interface DrawerProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'standard' | 'wide';
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  /** A line above the title, such as the record's code. */
  eyebrow?: ReactNode;
  /** Buttons in the header before ×, such as the record's "⋯" menu. */
  headerActions?: ReactNode;
  /** Extra classes on the panel, for a page whose design sizes the drawer itself. */
  className?: string;
}

/** A side panel for forms too long for a dialog. Below 640px it becomes a bottom sheet. */
export default function Drawer({ size = 'wide', ...props }: DrawerProps) {
  return <Modal {...props} size={size} placement="drawer" />;
}
