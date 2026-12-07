import type { CreateJobOrderDto, JobOrder, JobOrderType } from '@/types/job-order';

/**
 * TASK-0382: what the one job form (create, copy and edit) starts with and what it locks. Plain
 * functions, so the unit test reads the same rules the form uses.
 */
export type JobFormMode = 'create' | 'edit';

export interface FormMaterial {
  material_id: string;
  material_qty: number;
  material_name?: string;
}

export interface JobFormStart {
  type: JobOrderType;
  variantId: string;
  name: string;
  description: string;
  qty: string;
  price: string;
  targetDate: string;
  sizeId: string;
  colorId: string;
  /** One empty row when the job or seed has none, so there is a row to fill. */
  materials: FormMaterial[];
}

export const JOB_TYPES: { value: JobOrderType; label: string; hint: string }[] = [
  { value: 'website', label: 'ขายบน Website', hint: 'เติมสต็อกหน้าร้าน' },
  { value: 'purchase', label: 'ตามคำสั่งซื้อ', hint: 'ผูกกับใบขาย' },
  { value: 'custom', label: 'สินค้า Custom', hint: 'จากแบบของลูกค้า ไม่เข้าสต็อกขาย' },
];

const EMPTY_ROW: FormMaterial = { material_id: '', material_qty: 1 };
const knownType = (value: unknown): JobOrderType | null =>
  JOB_TYPES.some((item) => item.value === value) ? (value as JobOrderType) : null;
const text = (value: unknown) => (value === null || value === undefined ? '' : String(value));

/**
 * The values a form opens with. Create starts from the seed (a copy, a day on the calendar, a product from
 * `?create=1&product=`) with today as the target date and no price unless the seed has one; edit starts from
 * the job as it is, an undated job with an empty date (it must be picked before saving, F3).
 */
export function formStart(mode: JobFormMode, today: string, seed?: Partial<CreateJobOrderDto> | null, job?: JobOrder | null): JobFormStart {
  if (mode === 'edit' && job) {
    const materials = job.jobOrderMaterials || job.job_order_materials || [];
    return {
      type: knownType(job.job_order_type) ?? 'website',
      variantId: text(job.product_variant_id),
      name: job.job_order_name || '',
      description: job.job_order_description || '',
      qty: typeof job.job_order_qty === 'number' ? String(job.job_order_qty) : text(job.job_order_qty),
      price: job.job_order_price ? String(job.job_order_price) : '0',
      targetDate: job.target_date ? String(job.target_date).slice(0, 10) : '',
      sizeId: job.size_id ? String(job.size_id) : '',
      colorId: job.color_id ? String(job.color_id) : '',
      materials: materials.length
        ? materials.map((item) => ({ material_id: item.material_id, material_qty: Number(item.material_qty) || 1, material_name: item.material?.material_name }))
        : [{ ...EMPTY_ROW }],
    };
  }
  return {
    type: knownType(seed?.job_order_type) ?? 'website',
    variantId: text(seed?.product_variant_id),
    name: seed?.job_order_name || '',
    description: seed?.job_order_description || '',
    qty: typeof seed?.job_order_qty === 'number' ? String(seed.job_order_qty) : '1',
    price: typeof seed?.job_order_price === 'number' ? String(seed.job_order_price) : '0',
    targetDate: seed?.target_date ? String(seed.target_date).slice(0, 10) : today,
    sizeId: seed?.size_id ? String(seed.size_id) : '',
    colorId: seed?.color_id ? String(seed.color_id) : '',
    materials: seed?.jobOrderMaterials?.length
      ? seed.jobOrderMaterials.map((item) => ({ material_id: item.material_id, material_qty: Number(item.material_qty) || 1, material_name: item.material_name }))
      : [{ ...EMPTY_ROW }],
  };
}

export interface FormLocks {
  /** The job types that cannot be chosen. */
  lockedTypes: JobOrderType[];
  /** "งาน Custom เปลี่ยนประเภทไม่ได้" under the type cards. */
  typeNote: boolean;
  /** A job made from a Custom request: quantity and materials are its request's (TASK-0211 D1). */
  fromRequest: boolean;
}

/**
 * F5: an edited job moves neither into nor out of Custom (the API refuses it, TASK-0219), and a job a
 * Custom request points at keeps its quantity and materials. Create locks nothing.
 */
export function formLocks(mode: JobFormMode, job?: JobOrder | null): FormLocks {
  if (mode !== 'edit' || !job) return { lockedTypes: [], typeNote: false, fromRequest: false };
  const custom = job.job_order_type === 'custom';
  return {
    lockedTypes: custom ? ['website', 'purchase', 'custom'] : ['custom'],
    typeNote: true,
    fromRequest: custom && Boolean(job.custom_request),
  };
}

/**
 * F9: the materials whose stock is still to be read. Each material is read once per opening of the form,
 * so changing one row reads that row's material only.
 */
export function stockToRead(materialIds: string[], requested: ReadonlySet<string>): string[] {
  return [...new Set(materialIds.filter((id) => id && !requested.has(id)))];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const count = (value: number) => new Intl.NumberFormat('th-TH').format(value);

/** "วันพฤหัสบดี · อีก 3 วัน" under the target date (F2), counted in calendar days from `today`. */
export function targetDateHelp(date: string, today: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const target = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(target.getTime())) return '';
  const days = Math.round((target.getTime() - new Date(`${today}T00:00:00Z`).getTime()) / DAY_MS);
  const weekday = new Intl.DateTimeFormat('th-TH', { weekday: 'long', timeZone: 'UTC' }).format(target);
  const away = days === 0 ? 'วันนี้' : days > 0 ? `อีก ${count(days)} วัน` : `ผ่านมาแล้ว ${count(-days)} วัน`;
  return `${weekday} · ${away}`;
}

/** Who the job belongs to: the signed-in person when creating, the job's assignee when editing (F3). */
export function ownerLabel(mode: JobFormMode, job: JobOrder | null | undefined, me: string): string {
  if (mode === 'create') return `${me} (คุณ)`;
  const person = job?.employee;
  const name = person?.employee_fullname || `${person?.employee_firstname || ''} ${person?.employee_lastname || ''}`.trim();
  return name || 'ยังไม่มอบหมาย';
}
