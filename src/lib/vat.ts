export type VatType = 'none' | 'include' | 'exclude';

export interface VatSummary {
  vatType: VatType;
  subtotal: number;
  vatAmount: number;
  total: number;
}

export const DEFAULT_VAT_RATE_PERCENT = 7;

const sanitizeVatRatePercent = (vatRatePercent?: number): number => {
  if (!Number.isFinite(vatRatePercent) || vatRatePercent === undefined) {
    return DEFAULT_VAT_RATE_PERCENT;
  }

  if (vatRatePercent < 0) {
    return 0;
  }

  return vatRatePercent;
};

const toMoney = (value: number): number => {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 100) / 100;
};

/**
 * The rate the API will save an edited document at: the one it carries, or the shop's
 * when it has no VAT yet, since such a document stores 0 (TASK-0424).
 */
export function editVatRate(source: { vat_type?: string | null; vat_rate?: number | string | null } | null | undefined, shopRate: number): number {
  if (!source || (source.vat_type || 'none') === 'none' || source.vat_rate === null || source.vat_rate === undefined) return shopRate;
  const saved = Number(source.vat_rate);
  return Number.isFinite(saved) ? saved : shopRate;
}

export function calculateVatSummary(baseAmount: number, vatType: VatType, vatRatePercent?: number): VatSummary {
  const amount = Math.max(0, Number(baseAmount || 0));
  const vatRate = sanitizeVatRatePercent(vatRatePercent) / 100;

  if (vatType === 'exclude') {
    const vatAmount = toMoney(amount * vatRate);
    return {
      vatType,
      subtotal: toMoney(amount),
      vatAmount,
      total: toMoney(amount + vatAmount),
    };
  }

  if (vatType === 'include') {
    const vatAmount = toMoney((amount * vatRate) / (1 + vatRate));
    return {
      vatType,
      subtotal: toMoney(amount - vatAmount),
      vatAmount,
      total: toMoney(amount),
    };
  }

  return {
    vatType,
    subtotal: toMoney(amount),
    vatAmount: 0,
    total: toMoney(amount),
  };
}

export const SUPPLIER_VAT_OPTIONS = [
  { label: 'จด VAT', value: 'true' },
  { label: 'ไม่จด VAT', value: 'false' },
];

export function supplierVatLabel(registered?: boolean): string {
  return SUPPLIER_VAT_OPTIONS.find((option) => option.value === String(registered))?.label ?? '-';
}

/** The VAT a purchase order starts with, as the API books it; null when the registration is unknown. */
export function supplierVatType(registered?: boolean): VatType | null {
  if (registered === undefined) return null;
  return registered ? 'exclude' : 'none';
}

export const VAT_TYPE_OPTIONS: Array<{ label: string; value: VatType }> = [
  { label: 'ไม่คิด VAT', value: 'none' },
  { label: 'ราคารวม VAT (Include)', value: 'include' },
  { label: 'ราคาไม่รวม VAT (Exclude)', value: 'exclude' },
];

export const VAT_TYPE_LABELS: Record<VatType, string> = {
  none: 'ไม่คิด VAT',
  include: 'รวม VAT',
  exclude: 'แยก VAT',
};
