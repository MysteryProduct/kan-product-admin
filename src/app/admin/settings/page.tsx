'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Cookies from 'js-cookie';
import ActionResultDialog, { ActionResultDialogAction } from '@/components/ActionResultDialog';
import LoadingSkeletonProps from '@/components/LoadingSkeleton';
import BankAccountModel from '@/models/bank-account';
import SettingsModel from '@/models/settings';
import { BankAccount } from '@/types/bank-account';
import { AppSettings } from '@/types/settings';
import {
	SHOP_CONTACT_LIMITS,
	emptyShopContact,
	shopContactFrom,
	shopContactPayload,
	validateShopContact,
} from '@/lib/shop-contact';
import { usePermissions } from '@/hooks/usePermissions';
import LoadErrorBanner, { loadErrorText } from '@/components/LoadErrorBanner';
import CustomSelect from '@/components/CustomSelect';

const settingsModel = new SettingsModel();
const bankAccountModel = new BankAccountModel();

// TASK-0038: the shop's identity for full tax invoices. Every field may stay
// blank until the shop registers for VAT; a blank field is saved as empty.
const emptyShopIdentity = {
	shop_name: '',
	shop_address: '',
	shop_tax_id: '',
	shop_branch_type: '',
	shop_branch_code: '',
};

const shopIdentityFrom = (settings: AppSettings | null) => ({
	shop_name: settings?.shop_name ?? '',
	shop_address: settings?.shop_address ?? '',
	shop_tax_id: settings?.shop_tax_id ?? '',
	shop_branch_type: settings?.shop_branch_type ?? '',
	shop_branch_code: settings?.shop_branch_code ?? '',
});

const inputClass =
	'ka-input';

// TASK-0161: units at or below which a product variant counts as low on the Dashboard.
const DEFAULT_LOW_STOCK_THRESHOLD = 20;
const MAX_LOW_STOCK_THRESHOLD = 1_000_000;

export default function SettingsPage() {
	const { can } = usePermissions();
	const canEditSettings = can('settings', 'edit');
	const canAddSettings = can('settings', 'add');

	const [loading, setLoading] = useState(true);
	const [bankAccountsError, setBankAccountsError] = useState<string | null>(null);
	const [saving, setSaving] = useState(false);
	const [settings, setSettings] = useState<AppSettings | null>(null);
	const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);

	const [formData, setFormData] = useState({
		setting_id: '',
		account_id: '',
		vat_rate: '7',
		low_stock_threshold: String(DEFAULT_LOW_STOCK_THRESHOLD),
		...emptyShopIdentity,
		...emptyShopContact,
	});
	const [errors, setErrors] = useState<Record<string, string>>({});

	const [resultDialog, setResultDialog] = useState<{
		isOpen: boolean;
		status: 'success' | 'error';
		action: ActionResultDialogAction;
		message: string;
	}>({
		isOpen: false,
		status: 'success',
		action: 'update',
		message: '',
	});

	useEffect(() => {
		const bootstrap = async () => {
			try {
				setLoading(true);
				// The bank accounts are only choices; when they fail the settings still load and the person
				// is told which list is missing.
				setBankAccountsError(null);
				const [settingsResult, bankAccountResult] = await Promise.allSettled([
					settingsModel.getSettings(),
					bankAccountModel.getBankAccounts(1, 200),
				]);
				if (settingsResult.status === 'rejected') throw settingsResult.reason;
				const settingsData = settingsResult.value;

				setSettings(settingsData);

				if (bankAccountResult.status === 'fulfilled') {
					setBankAccounts(bankAccountResult.value.data || []);
				} else {
					console.error('Failed to load bank accounts:', bankAccountResult.reason);
					setBankAccountsError(loadErrorText('บัญชีรับเงิน', bankAccountResult.reason));
				}
				setFormData({
					setting_id: settingsData?.setting_id || '',
					account_id: settingsData?.account_id || '',
					vat_rate: String(settingsData?.vat_rate ?? 7),
					low_stock_threshold: String(settingsData?.low_stock_threshold ?? DEFAULT_LOW_STOCK_THRESHOLD),
					...shopIdentityFrom(settingsData),
					...shopContactFrom(settingsData),
				});
			} catch (error) {
				setResultDialog({
					isOpen: true,
					status: 'error',
					action: 'update',
					message: error instanceof Error ? error.message : 'ไม่สามารถโหลดข้อมูลตั้งค่าได้',
				});
			} finally {
				setLoading(false);
			}
		};

		void bootstrap();
	}, []);

	// With no settings row the person is creating the first one, which needs the add permission.
	const hasSettingsRow = Boolean(settings?.setting_id);
	const canSave = hasSettingsRow ? canEditSettings : canAddSettings;

	const selectedBankLabel = useMemo(() => {
		const selected = bankAccounts.find((item) => item.account_id === formData.account_id);
		if (!selected) {
			return '-';
		}
		return `${selected.bank_name} - ${selected.account_number}`;
	}, [bankAccounts, formData.account_id]);

	const validate = () => {
		const nextErrors: Record<string, string> = {};
		const vatRate = Number(formData.vat_rate);

		if (!formData.account_id) {
			nextErrors.account_id = 'กรุณาเลือกบัญชีรับเงินเริ่มต้น';
		}

		if (Number.isNaN(vatRate) || vatRate < 0 || vatRate > 100) {
			nextErrors.vat_rate = 'อัตรา VAT ต้องอยู่ระหว่าง 0 - 100';
		}

		const lowStock = formData.low_stock_threshold.trim();
		if (
			!/^\d+$/.test(lowStock) ||
			Number(lowStock) > MAX_LOW_STOCK_THRESHOLD
		) {
			nextErrors.low_stock_threshold = 'เกณฑ์เหลือน้อยต้องเป็นจำนวนเต็มตั้งแต่ 0 ถึง 1,000,000';
		}

		const shopTaxId = formData.shop_tax_id.replace(/[\s-]/g, '');
		if (shopTaxId && !/^\d{13}$/.test(shopTaxId)) {
			nextErrors.shop_tax_id = 'เลขประจำตัวผู้เสียภาษีต้องเป็นตัวเลข 13 หลัก';
		}

		Object.assign(nextErrors, validateShopContact(formData));

		setErrors(nextErrors);
		return Object.keys(nextErrors).length === 0;
	};

	const handleSubmit = async (event: React.FormEvent) => {
		event.preventDefault();
		if (!validate()) {
			return;
		}

		try {
			setSaving(true);
			const user = Cookies.get('user') ? JSON.parse(Cookies.get('user') as string) : null;

			const fields = {
				account_id: formData.account_id,
				vat_rate: Number(formData.vat_rate),
				low_stock_threshold: Number(formData.low_stock_threshold.trim()),
				shop_name: formData.shop_name.trim() || null,
				shop_address: formData.shop_address.trim() || null,
				shop_tax_id: formData.shop_tax_id.replace(/[\s-]/g, '') || null,
				shop_branch_type:
					(formData.shop_branch_type as 'head_office' | 'branch' | '') || null,
				shop_branch_code:
					formData.shop_branch_type === 'branch'
						? formData.shop_branch_code.trim() || null
						: null,
				...shopContactPayload(formData),
			};
			// With no row yet there is nothing to edit: the first save creates it.
			const updated = settings?.setting_id
				? await settingsModel.updateSettings({ ...fields, setting_id: settings.setting_id })
				: await settingsModel.createSettings(fields);

			setSettings(updated);
			setResultDialog({
				isOpen: true,
				status: 'success',
				action: 'update',
				message: settings?.setting_id
					? 'บันทึกการตั้งค่าพื้นฐานสำเร็จ'
					: 'สร้างการตั้งค่าพื้นฐานสำเร็จ',
			});
		} catch (error) {
			setResultDialog({
				isOpen: true,
				status: 'error',
				action: 'update',
				message: error instanceof Error ? error.message : 'ไม่สามารถบันทึกการตั้งค่าได้',
			});
		} finally {
			setSaving(false);
		}
	};

	if (loading) {
		return (
			<div className="bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8">
				<LoadingSkeletonProps />
			</div>
		);
	}

	return (
		<div className="bg-[var(--bg-page)] p-2 sm:p-4 md:p-6 lg:p-8">
			<section className="rounded-2xl bg-[var(--bg-surface)] shadow-sm">
				<div className="border-b border-[var(--border)] p-4">
					<h2 className="text-lg font-semibold text-[var(--ink)]">ตั้งค่าพื้นฐานระบบ</h2>
				</div>

				<form onSubmit={handleSubmit} className="space-y-6 p-4 sm:p-6">
					<LoadErrorBanner message={bankAccountsError} />
					{!hasSettingsRow && (
						<p className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3 text-sm text-[var(--ink-muted)]">
							{canAddSettings
								? 'ยังไม่มีการตั้งค่าพื้นฐานในระบบ เลือกบัญชีรับเงินและอัตรา VAT แล้วกดบันทึกเพื่อสร้างการตั้งค่า'
								: 'ยังไม่มีการตั้งค่าพื้นฐานในระบบ และบัญชีนี้ไม่มีสิทธิ์สร้าง กรุณาติดต่อผู้ดูแลระบบ'}
						</p>
					)}
					{/* A first row needs a bank account; with none yet, say where to add one instead of leaving an empty list. */}
					{!hasSettingsRow && canAddSettings && !bankAccountsError && bankAccounts.length === 0 && (
						<p role="status" className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-3 text-sm text-[var(--ink-muted)]">
							ยังไม่มีบัญชีรับเงินในระบบ กรุณาเพิ่มบัญชีที่หน้า{' '}
							<Link href="/admin/bank-account" className="font-medium text-[var(--ink)] underline">
								บัญชีรับเงิน
							</Link>{' '}
							ก่อน แล้วกลับมาสร้างการตั้งค่าที่หน้านี้
						</p>
					)}
					<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
						<div>
							<label className="mb-2 block text-sm font-medium text-[var(--ink)]">บัญชีรับเงินเริ่มต้น</label>
							<CustomSelect aria-label="บัญชีรับเงินเริ่มต้น"
							  aria-invalid={!!errors.account_id}
							  value={formData.account_id}
							  onChange={(value) => setFormData((prev) => ({ ...prev, account_id: value }))}
							  options={bankAccounts.map((account) => ({ value: account.account_id, label: `${account.bank_name}- ${account.account_number}(${account.account_name})` }))}
							  placeholder="เลือกบัญชี"
							  disabled={!canSave || saving}
							/>
							{errors.account_id && <p className="mt-1 text-sm font-semibold text-[var(--danger)]">{errors.account_id}</p>}
						</div>

						<div>
							<label className="mb-2 block text-sm font-medium text-[var(--ink)]">อัตรา VAT (%)</label>
							<input
								type="number"
								min={0}
								max={100}
								step="0.01"
								value={formData.vat_rate}
								onChange={(event) => setFormData((prev) => ({ ...prev, vat_rate: event.target.value }))}
								aria-invalid={!!errors.vat_rate}
								className="ka-input"
								disabled={!canSave || saving}
							/>
							{errors.vat_rate && <p className="mt-1 text-sm font-semibold text-[var(--danger)]">{errors.vat_rate}</p>}
						</div>
					</div>

					<fieldset className="space-y-4">
						<legend className="text-sm font-semibold text-[var(--ink)]">สต็อกสินค้า (Dashboard)</legend>
						<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
							<div>
								<label htmlFor="low_stock_threshold" className="mb-2 block text-sm font-medium text-[var(--ink)]">
									เกณฑ์เหลือน้อย (ชิ้น)
								</label>
								<input
									id="low_stock_threshold"
									type="number"
									inputMode="numeric"
									min={0}
									max={MAX_LOW_STOCK_THRESHOLD}
									step={1}
									value={formData.low_stock_threshold}
									onChange={(event) => setFormData((prev) => ({ ...prev, low_stock_threshold: event.target.value }))}
									className={inputClass}
									aria-invalid={Boolean(errors.low_stock_threshold)}
									aria-describedby={`low_stock_threshold_hint${errors.low_stock_threshold ? ' low_stock_threshold_error' : ''}`}
									disabled={!canSave || saving}
								/>
								{errors.low_stock_threshold && (
									<p id="low_stock_threshold_error" className="mt-1 text-sm font-semibold text-[var(--danger)]">
										{errors.low_stock_threshold}
									</p>
								)}
							</div>
							<p id="low_stock_threshold_hint" className="text-[13px] text-[var(--ink-muted)] md:pt-8">
								ใช้ค่าเดียวทั้งระบบ นับจากจำนวนคงเหลือรวมทุกล็อตของแต่ละแบบสินค้า (สี/ขนาด): 1 ถึงค่านี้ = เหลือน้อย
								มากกว่าค่านี้ = ปกติ และ 0 หรือน้อยกว่า = หมด ตั้งเป็น 0 เพื่อไม่แสดงสถานะเหลือน้อย (สถานะหมดยังแสดง)
								เกณฑ์นี้ใช้เตือนบน Dashboard เท่านั้น ไม่เปลี่ยนจำนวนสต็อกหรือการขายหน้าร้าน
							</p>
						</div>
					</fieldset>

					<fieldset className="space-y-4">
						<legend className="text-sm font-semibold text-[var(--ink)]">ข้อมูลร้านสำหรับใบกำกับภาษี</legend>
						<p className="text-[13px] text-[var(--ink-muted)]">
							เว้นว่างได้จนกว่าร้านจะจดทะเบียน VAT
						</p>
						<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
							<div className="md:col-span-2">
								<label htmlFor="shop_name" className="mb-2 block text-sm font-medium text-[var(--ink)]">ชื่อร้านหรือบริษัท</label>
								<input
									id="shop_name"
									type="text"
									maxLength={200}
									value={formData.shop_name}
									onChange={(event) => setFormData((prev) => ({ ...prev, shop_name: event.target.value }))}
									className={inputClass}
									disabled={!canSave || saving}
								/>
							</div>
							<div>
								<label htmlFor="shop_tax_id" className="mb-2 block text-sm font-medium text-[var(--ink)]">เลขประจำตัวผู้เสียภาษี</label>
								<input
									id="shop_tax_id"
									type="text"
									inputMode="numeric"
									maxLength={17}
									value={formData.shop_tax_id}
									onChange={(event) => setFormData((prev) => ({ ...prev, shop_tax_id: event.target.value }))}
									className={inputClass}
									aria-invalid={Boolean(errors.shop_tax_id)}
									aria-describedby={errors.shop_tax_id ? 'shop_tax_id_error' : undefined}
									disabled={!canSave || saving}
								/>
								{errors.shop_tax_id && <p id="shop_tax_id_error" className="mt-1 text-sm font-semibold text-[var(--danger)]">{errors.shop_tax_id}</p>}
							</div>
							<div>
								<label htmlFor="shop_branch_type" className="mb-2 block text-sm font-medium text-[var(--ink)]">สำนักงานใหญ่/สาขา</label>
								<CustomSelect
								  id="shop_branch_type"
								  value={formData.shop_branch_type}
								  onChange={(value) => setFormData((prev) => ({ ...prev, shop_branch_type: value }))}
								  options={[
								    { value: "", label: 'ยังไม่ระบุ' },
								    { value: "head_office", label: 'สำนักงานใหญ่' },
								    { value: "branch", label: 'สาขา' },
								  ]}
								  disabled={!canSave || saving}
								/>
							</div>
							{formData.shop_branch_type === 'branch' && (
								<div>
									<label htmlFor="shop_branch_code" className="mb-2 block text-sm font-medium text-[var(--ink)]">ชื่อหรือเลขที่สาขา</label>
									<input
										id="shop_branch_code"
										type="text"
										maxLength={50}
										value={formData.shop_branch_code}
										onChange={(event) => setFormData((prev) => ({ ...prev, shop_branch_code: event.target.value }))}
										className={inputClass}
										disabled={!canSave || saving}
									/>
								</div>
							)}
						</div>
					</fieldset>

					<fieldset className="space-y-4">
						<legend className="text-sm font-semibold text-[var(--ink)]">ช่องทางติดต่อร้าน (แสดงบนหน้าร้าน)</legend>
						<p className="text-[13px] text-[var(--ink-muted)]">
							เว้นว่างช่องไหน หน้าร้านจะไม่แสดงช่องนั้น ทุกช่องในกลุ่มนี้เปิดเผยต่อผู้เข้าชมหน้าร้านทุกคน
						</p>
						<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
							{(
								[
									{ name: 'shop_phone', label: 'เบอร์โทร', inputMode: 'tel', placeholder: 'เช่น 0812345678' },
									{ name: 'shop_email', label: 'อีเมล', inputMode: 'email', placeholder: 'เช่น shop@example.com' },
									{ name: 'shop_line', label: 'LINE (ไอดีที่ขึ้นต้นด้วย @ หรือลิงก์ line.me / lin.ee)', inputMode: 'text', placeholder: 'เช่น @shopname' },
									{ name: 'shop_hours', label: 'เวลาทำการ', inputMode: 'text', placeholder: 'เช่น 09.00-17.30 น.' },
								] as const
							).map((field) => (
								<div key={field.name}>
									<label htmlFor={field.name} className="mb-2 block text-sm font-medium text-[var(--ink)]">{field.label}</label>
									<input
										id={field.name}
										type="text"
										inputMode={field.inputMode}
										maxLength={SHOP_CONTACT_LIMITS[field.name]}
										placeholder={field.placeholder}
										value={formData[field.name]}
										onChange={(event) => setFormData((prev) => ({ ...prev, [field.name]: event.target.value }))}
										className={inputClass}
										aria-invalid={Boolean(errors[field.name])}
										aria-describedby={errors[field.name] ? `${field.name}_error` : undefined}
										disabled={!canSave || saving}
									/>
									{errors[field.name] && <p id={`${field.name}_error`} className="mt-1 text-sm font-semibold text-[var(--danger)]">{errors[field.name]}</p>}
								</div>
							))}
							<div className="md:col-span-2">
								<label htmlFor="promptpay_account_name" className="mb-2 block text-sm font-medium text-[var(--ink)]">ชื่อบัญชีพร้อมเพย์</label>
								<input
									id="promptpay_account_name"
									type="text"
									maxLength={SHOP_CONTACT_LIMITS.promptpay_account_name}
									placeholder="เช่น บจก. กันโปรดักส์"
									value={formData.promptpay_account_name}
									onChange={(event) => setFormData((prev) => ({ ...prev, promptpay_account_name: event.target.value }))}
									className={inputClass}
									aria-invalid={Boolean(errors.promptpay_account_name)}
									aria-describedby={
										errors.promptpay_account_name
											? 'promptpay_account_name_error promptpay_account_name_hint'
											: 'promptpay_account_name_hint'
									}
									disabled={!canSave || saving}
								/>
								<p id="promptpay_account_name_hint" className="mt-1 text-[13px] text-[var(--ink-muted)]">
									ต้องตรงกับชื่อที่แอปธนาคารแสดงเมื่อสแกน QR ของร้าน หน้าชำระเงินแสดงชื่อนี้ให้ลูกค้าเทียบก่อนกดยืนยัน เว้นว่างได้ (หน้าชำระเงินจะให้ลูกค้าตรวจยอดเงินอย่างเดียว)
								</p>
								{errors.promptpay_account_name && (
									<p id="promptpay_account_name_error" className="mt-1 text-sm font-semibold text-[var(--danger)]">
										{errors.promptpay_account_name}
									</p>
								)}
							</div>
							<div className="md:col-span-2">
								<label htmlFor="shop_address" className="mb-2 block text-sm font-medium text-[var(--ink)]">ที่อยู่ร้าน (แสดงบนหน้าร้าน และใช้เป็นที่อยู่บนใบกำกับภาษี)</label>
								<textarea
									id="shop_address"
									rows={3}
									maxLength={500}
									value={formData.shop_address}
									onChange={(event) => setFormData((prev) => ({ ...prev, shop_address: event.target.value }))}
									className={`${inputClass} h-auto py-2`}
									disabled={!canSave || saving}
								/>
							</div>
						</div>
					</fieldset>

					<div className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-4">
						<h3 className="text-sm font-semibold text-[var(--ink)]">ข้อมูลตั้งค่าปัจจุบัน</h3>
						<div className="mt-2 grid grid-cols-1 gap-2 text-sm text-[var(--ink-muted)] md:grid-cols-2">
							<p>
								บัญชีที่ใช้งาน: <span className="font-medium text-[var(--ink)]">{selectedBankLabel}</span>
							</p>
							<p>
								VAT ปัจจุบัน: <span className="font-medium text-[var(--ink)]">{settings?.vat_rate ?? Number(formData.vat_rate)}%</span>
							</p>
							<p>
								เกณฑ์เหลือน้อย:{' '}
								<span className="font-medium text-[var(--ink)]">
									{settings?.low_stock_threshold ?? DEFAULT_LOW_STOCK_THRESHOLD} ชิ้น
								</span>
							</p>
						</div>
					</div>

					<div className="flex justify-end">
						<button
							type="submit"
							disabled={!canSave || saving}
							className="ka-btn ka-btn--primary"
						>
							{saving ? 'กำลังบันทึก...' : 'บันทึกการตั้งค่า'}
						</button>
					</div>
				</form>
			</section>

			<ActionResultDialog
				isOpen={resultDialog.isOpen}
				status={resultDialog.status}
				action={resultDialog.action}
				message={resultDialog.message}
				onClose={() => setResultDialog((prev) => ({ ...prev, isOpen: false }))}
			/>
		</div>
	);
}
