'use client';

import { useState } from 'react';
import MaterialModel from '@/models/material';
import type { Material } from '@/types/material';
import Modal from '@/components/Modal';
import ActionResultDialog from '@/components/ActionResultDialog';
import { EMPTY_MATERIAL, materialPayload, type MaterialFormErrors } from '@/lib/material-form';
import MaterialFields, { checkMaterial } from './material-fields';

interface UpdateMaterialFormProps {
	isOpen: boolean;
	onClose: () => void;
	onSuccess: () => void;
	initialData: Material;
}

const materialModel = new MaterialModel();

export default function UpdateMaterialForm({ isOpen, onClose, onSuccess, initialData }: UpdateMaterialFormProps) {
	const [values, setValues] = useState(EMPTY_MATERIAL);
	const [errors, setErrors] = useState<MaterialFormErrors>({});
	const [isSubmitting, setIsSubmitting] = useState(false);

	const [resultDialog, setResultDialog] = useState<{
		isOpen: boolean;
		status: 'success' | 'error';
		message: string;
	}>({
		isOpen: false,
		status: 'success',
		message: '',
	});

	// Reset form when opened or given another record (during render, so the old values never show).
	const [shownFor, setShownFor] = useState<[boolean, typeof initialData] | null>(null);
	if (!shownFor || shownFor[0] !== isOpen || shownFor[1] !== initialData) {
		setShownFor([isOpen, initialData]);
		if (isOpen) {
			setValues({
				name: initialData.material_name || '',
				description: initialData.material_description || '',
				price: String(initialData.material_price ?? ''),
				colorId: initialData.color_id ?? 0,
				sizeId: initialData.size_id ?? 0,
			});
			setErrors({});
		}
	}

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		const found = checkMaterial(values);
		setErrors(found ?? {});
		if (found) return;

		setIsSubmitting(true);
		try {
			await materialModel.updateMaterial({ material_id: initialData.material_id, ...materialPayload(values) });

			setResultDialog({
				isOpen: true,
				status: 'success',
				message: 'แก้ไขวัตถุดิบสำเร็จ',
			});
		} catch (submitError) {
			setResultDialog({
				isOpen: true,
				status: 'error',
				message: submitError instanceof Error ? submitError.message : 'เกิดข้อผิดพลาดในการแก้ไขวัตถุดิบ',
			});
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleResultDialogClose = () => {
		const isSuccess = resultDialog.status === 'success';
		setResultDialog((prev) => ({ ...prev, isOpen: false }));
		if (isSuccess) {
			onSuccess();
			onClose();
		}
	};

	const handleClose = () => {
		if (!isSubmitting) onClose();
	};

	if (!isOpen) {
		return null;
	}

	return (
		<>
			<Modal guardUnsaved={!isSubmitting}
				isOpen={isOpen}
				onClose={handleClose}
				title="แก้ไขวัตถุดิบ"
				size="lg"
				closeOnBackdrop={!isSubmitting && !resultDialog.isOpen}
				closeOnEscape={!isSubmitting && !resultDialog.isOpen}
				footer={
					<>
						<button
							type="button"
							onClick={handleClose}
							className="ka-btn"
							disabled={isSubmitting}
						>
							ยกเลิก
						</button>
						<button
							type="submit"
							form="update-material-form"
							disabled={isSubmitting}
							className="ka-btn ka-btn--primary"
						>
							{isSubmitting ? 'กำลังบันทึก...' : 'บันทึกการแก้ไข'}
						</button>
					</>
				}
			>
				<form id="update-material-form" onSubmit={handleSubmit} noValidate className="space-y-6">
					<MaterialFields
						values={values}
						errors={errors}
						onChange={(nextValues, nextErrors) => {
							setValues(nextValues);
							setErrors(nextErrors);
						}}
						disabled={isSubmitting}
					/>
				</form>
			</Modal>

			<ActionResultDialog
				isOpen={resultDialog.isOpen}
				status={resultDialog.status}
				action="update"
				message={resultDialog.message}
				onClose={handleResultDialogClose}
			/>
		</>
	);
}

