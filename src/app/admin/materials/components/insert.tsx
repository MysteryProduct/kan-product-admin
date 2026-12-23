'use client';

import { useState } from 'react';
import MaterialModel from '@/models/material';
import Modal from '@/components/Modal';
import ActionResultDialog from '@/components/ActionResultDialog';
import { EMPTY_MATERIAL, materialPayload, type MaterialFormErrors } from '@/lib/material-form';
import MaterialFields, { checkMaterial } from './material-fields';

interface InsertMaterialFormProps {
	isOpen: boolean;
	onClose: () => void;
	onSuccess: () => void;
}

const materialModel = new MaterialModel();

export default function InsertMaterialForm({ isOpen, onClose, onSuccess }: InsertMaterialFormProps) {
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

	const resetForm = () => {
		setValues(EMPTY_MATERIAL);
		setErrors({});
	};

	const handleSubmit = async (e: React.FormEvent) => {
		e.preventDefault();
		const found = checkMaterial(values);
		setErrors(found ?? {});
		if (found) return;

		setIsSubmitting(true);
		try {
			await materialModel.createMaterial(materialPayload(values));

			setResultDialog({
				isOpen: true,
				status: 'success',
				message: 'เพิ่มวัตถุดิบสำเร็จ',
			});
		} catch (submitError) {
			setResultDialog({
				isOpen: true,
				status: 'error',
				message: submitError instanceof Error ? submitError.message : 'เกิดข้อผิดพลาดในการเพิ่มวัตถุดิบ',
			});
		} finally {
			setIsSubmitting(false);
		}
	};

	const handleResultDialogClose = () => {
		const isSuccess = resultDialog.status === 'success';
		setResultDialog((prev) => ({ ...prev, isOpen: false }));
		if (isSuccess) {
			resetForm();
			onSuccess();
			onClose();
		}
	};

	const handleClose = () => {
		if (isSubmitting) {
			return;
		}
		resetForm();
		onClose();
	};

	if (!isOpen) {
		return null;
	}

	return (
		<>
			<Modal guardUnsaved={!isSubmitting}
				isOpen={isOpen}
				onClose={handleClose}
				title="เพิ่มวัตถุดิบ"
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
							form="insert-material-form"
							disabled={isSubmitting}
							className="ka-btn ka-btn--primary"
						>
							{isSubmitting ? 'กำลังบันทึก...' : 'บันทึก'}
						</button>
					</>
				}
			>
				<form id="insert-material-form" onSubmit={handleSubmit} noValidate className="space-y-6">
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
				action="insert"
				message={resultDialog.message}
				onClose={handleResultDialogClose}
			/>
		</>
	);
}

