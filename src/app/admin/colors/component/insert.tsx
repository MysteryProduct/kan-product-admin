'use client';

import { useState } from 'react';
import { CreateColorDto } from '@/types/color';
import ColorModel from '@/models/color';
import ActionResultDialog from '@/components/ActionResultDialog';
import Modal from '@/components/Modal';
import Button from '@/components/Button';

interface ColorFormProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export default function ColorForm({ isOpen, onClose, onSuccess }: ColorFormProps) {
  const [formData, setFormData] = useState({
    color_name: '',
    color_hex: '#000000',
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resultDialog, setResultDialog] = useState<{
    isOpen: boolean;
    status: 'success' | 'error';
    message: string;
  }>({
    isOpen: false,
    status: 'success',
    message: '',
  });

  // Reset form when opened (during render, so the old values never show).
  const [openedAt, setOpenedAt] = useState(false);
  if (openedAt !== isOpen) {
    setOpenedAt(isOpen);
    if (isOpen) {
      setFormData({
        color_name: '',
        color_hex: '#000000',
      });
      setError(null);
      setResultDialog((prev) => ({ ...prev, isOpen: false }));
    }
  }
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      // Validate inputs
      if (!formData.color_name.trim()) {
        setError('กรุณากรอกชื่อสี');
        setLoading(false);
        return;
      }

      if (!formData.color_hex.match(/^#[0-9A-F]{6}$/i)) {
        setError('รูปแบบรหัสสี HEX ไม่ถูกต้อง');
        setLoading(false);
        return;
      }

      const colorData: CreateColorDto = {
        color_name: formData.color_name.trim(),
        color_hex: formData.color_hex,
      };

      const colorModel = new ColorModel();
      await colorModel.createColor(colorData);
      setResultDialog({
        isOpen: true,
        status: 'success',
        message: 'บันทึกข้อมูลสีสำเร็จ',
      });
      
      // Reset form
      setFormData({
        color_name: '',
        color_hex: '#000000',
      });

    } catch (err: unknown) {
      setResultDialog({
        isOpen: true,
        status: 'error',
        message: err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการบันทึกข้อมูล',
      });
      console.error('Error creating color:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleResultDialogClose = () => {
    const isSuccess = resultDialog.status === 'success';
    setResultDialog((prev) => ({ ...prev, isOpen: false }));

    if (isSuccess) {
      onClose();
      onSuccess?.();
    }
  };

  return (
    <>
      <Modal guardUnsaved
        isOpen={isOpen}
        onClose={onClose}
        title="เพิ่มสีใหม่"
        description="กำหนดชื่อและรหัสสีที่ใช้กับสินค้า"
        size="md"
        closeOnBackdrop={!loading}
        closeOnEscape={!loading}
        footer={
          <>
            <Button variant="ghost" onClick={onClose} disabled={loading}>
              ยกเลิก
            </Button>
            <Button variant="action" type="submit" form="create-color-form" loading={loading}>
              {loading ? 'กำลังบันทึก…' : 'บันทึกข้อมูล'}
            </Button>
          </>
        }
      >
        <form id="create-color-form" onSubmit={handleSubmit} className="space-y-5">
          {/* Error Message */}
          {error && (
            <div role="alert" className="rounded-lg border border-[var(--color-error)] bg-[var(--color-bg-secondary)] p-4">
              <p className="text-sm text-[var(--color-error)]">{error}</p>
            </div>
          )}

          {/* Color Name Field */}
          <div>
            <label htmlFor="color_name" className="mb-2 block text-sm font-medium text-[var(--color-text-primary)]">
              ชื่อสี
            </label>
            <input
              id="color_name"
              type="text"
              name="color_name"
              value={formData.color_name}
              onChange={handleChange}
              placeholder="เช่น สีแดง, สีน้ำเงิน"
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 py-2.5 text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)]"
              disabled={loading}
            />
          </div>

          {/* Color Picker Field */}
          <div>
            <label htmlFor="hexCode" className="mb-2 block text-sm font-medium text-[var(--color-text-primary)]">
              รหัสสี (HEX)
            </label>
            <div className="flex gap-3">
              <input
                id="hexCode"
                type="color"
                name="color_hex"
                value={formData.color_hex}
                onChange={handleChange}
                className="h-11 w-14 cursor-pointer rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-primary)]"
                disabled={loading}
              />
              <input
                type="text"
                name="color_hex"
                value={formData.color_hex}
                onChange={handleChange}
                placeholder="#000000"
                aria-label="รหัสสี HEX"
                className="min-w-0 flex-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-primary)] px-4 py-2 text-sm text-[var(--color-text-primary)] placeholder:text-[var(--color-text-secondary)]"
                disabled={loading}
              />
            </div>
            <p className="mt-1 text-[13px] text-[var(--color-text-secondary)]">
              ตัวอย่าง: #FF0000 (สีแดง), #0000FF (สีน้ำเงิน), #00FF00 (สีเขียว)
            </p>
          </div>

          {/* Preview */}
          <div>
            <p className="mb-2 text-sm font-medium text-[var(--color-text-primary)]">
              ตัวอย่างสี
            </p>
            <div
              className="h-20 w-full rounded-lg border border-[var(--color-border)]"
              aria-label={`ตัวอย่างสี ${formData.color_hex}`}
              style={{ backgroundColor: formData.color_hex }}
            ></div>
          </div>
        </form>
      </Modal>
      <ActionResultDialog
        isOpen={resultDialog.isOpen}
        status={resultDialog.status}
        action="insert"
        message={resultDialog.message}
        onClose={handleResultDialogClose}
      />
    </>
  );
}
