'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import axios from '@/lib/axios';
import Button from '@/components/Button';
import ConfirmDialog from '@/components/ConfirmDialog';
import CustomSelect from '@/components/CustomSelect';
import DateField from '@/components/DateField';
import Drawer from '@/components/Drawer';
import Popover from '@/components/Popover';
import { useToast } from '@/components/Toast';
import JobOrderModel from '@/models/job-order';
import type { CreateJobOrderDto, JobOrder, JobOrderType } from '@/types/job-order';
import { todayLocalIso } from '@/lib/date-format';
import { getUserFromCookie } from '../board-model';
import { formLocks, formStart, JOB_TYPES, ownerLabel, stockToRead, targetDateHelp, type FormMaterial, type JobFormMode } from '../job-form-model';
import type { FormLists } from '../use-form-lists';

interface MaterialRow extends FormMaterial {
  id: string;
}

interface VariantChoice {
  value: string;
  productName: string;
  productCode?: string;
  sizeId?: number;
  colorId?: number;
  sizeName: string;
  colorName: string;
  colorHex?: string;
  price?: number;
  materials: FormMaterial[];
}

interface JobFormProps {
  mode: JobFormMode;
  /** The job being edited. */
  job?: JobOrder | null;
  /** What a new job starts with: a copied job, a day on the calendar or a product. */
  seed?: Partial<CreateJobOrderDto> | null;
  /** The page's materials, products, colours and sizes, loaded once per visit (F9). */
  lists: FormLists;
  onClose: () => void;
  /** Gets the job as the API returned it after a save. */
  onSaved: (saved: JobOrder | undefined) => void;
}

const jobOrderModel = new JobOrderModel();
const count = (value: number) => new Intl.NumberFormat('th-TH').format(value);
const withId = (item: FormMaterial): MaterialRow => ({ id: crypto.randomUUID(), ...item });

/** `GET /stock-materials/material/:id` needs the stock-material view permission; without it the form still saves, only the warning is missing. */
const STOCK_FORBIDDEN = -1;
const SHORT_ERROR = 'วัตถุดิบไม่พอสำหรับจอง บันทึกได้เมื่อรับของเข้าแล้ว หรือลดจำนวนที่ผลิต';

/** Remaining stock of each material, summed over the lots a job can draw from (`available` and `partial`, as the job-order service does). */
async function readStock(ids: string[]): Promise<Map<string, number>> {
  const entries = await Promise.all(
    ids.map(async (id) => {
      try {
        const response = await axios.get<{ stock_material_remain_qty?: number; stock_material_status?: string }[]>(`/stock-materials/material/${id}`);
        const total = (response.data || [])
          .filter((lot) => ['available', 'partial'].includes(lot.stock_material_status || 'available'))
          .reduce((sum, lot) => sum + Number(lot.stock_material_remain_qty || 0), 0);
        return [id, total] as const;
      } catch (error) {
        const status = (error as { response?: { status?: number } }).response?.status;
        return [id, status === 403 ? STOCK_FORBIDDEN : Number.NaN] as const;
      }
    }),
  );
  return new Map(entries);
}

const Icon = ({ d }: { d: string }) => (
  <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d={d} /></svg>
);

/**
 * TASK-0382: the one form that creates, copies and edits a job, in a 600px drawer (a full-screen sheet
 * below 640px). The product, size and colour are one choice; the materials come from that variant's
 * recipe and are multiplied by the quantity, with the stock read for each so a shortage is shown before
 * the job is saved. The page mounts it for each opening, so it always starts from the job or the seed.
 */
export default function JobForm({ mode, job = null, seed = null, lists, onClose, onSaved }: JobFormProps) {
  const toast = useToast();
  const uid = useId();
  const isEdit = mode === 'edit';
  const user = useMemo(() => getUserFromCookie() as { employee_id?: string; employee_firstname?: string; employee_lastname?: string; employee_fullname?: string; employee_username?: string } | null, []);
  const me = user?.employee_fullname || `${user?.employee_firstname || ''} ${user?.employee_lastname || ''}`.trim() || user?.employee_username || '-';
  const [today] = useState(() => todayLocalIso());
  const [start] = useState(() => formStart(mode, today, seed, job));
  const locks = useMemo(() => formLocks(mode, job), [mode, job]);

  const [type, setType] = useState<JobOrderType>(start.type);
  const [variantId, setVariantId] = useState(start.variantId);
  const [name, setName] = useState(start.name);
  const [description, setDescription] = useState(start.description);
  const [qty, setQty] = useState(start.qty);
  const [price, setPrice] = useState(start.price);
  const [targetDate, setTargetDate] = useState(start.targetDate);
  const [sizeId, setSizeId] = useState(start.sizeId);
  const [colorId, setColorId] = useState(start.colorId);
  const [rows, setRows] = useState<MaterialRow[]>(() => start.materials.map(withId));
  const [stock, setStock] = useState<Map<string, number>>(new Map());

  // Errors show from the first save on and follow every change after it, so a fixed field loses its message.
  const [tried, setTried] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const pickerRef = useRef<HTMLButtonElement>(null);
  const bannerRef = useRef<HTMLDivElement>(null);

  const { materials, products, colors, sizes, ensure: ensureLists } = lists;
  // The lists load on the first opening of the page's form; later openings reuse them (F9).
  useEffect(() => {
    ensureLists();
  }, [ensureLists]);

  const variants = useMemo<VariantChoice[]>(() => {
    const list: VariantChoice[] = [];
    for (const product of products) {
      for (const variant of product.product_variants || product.productVariants || []) {
        if (!variant.product_variant_id) continue;
        list.push({
          value: String(variant.product_variant_id),
          productName: product.product_name,
          productCode: product.product_code,
          sizeId: variant.size_id,
          colorId: variant.color_id,
          sizeName: variant.size?.size_name || '-',
          colorName: variant.color?.color_name || '-',
          colorHex: variant.color?.color_hex,
          price: variant.product_variant_price,
          materials: (variant.product_materials || variant.productMaterials || []).map((item) => ({
            material_id: item.material_id,
            material_qty: Number(item.material_qty) || 1,
            material_name: item.material?.material_name,
          })),
        });
      }
    }
    return list;
  }, [products]);
  const chosen = variants.find((item) => item.value === variantId);

  // Stock is read once per opening for each material on the form, so changing one row reads that row only (F9).
  // Requests are not dropped on re-run: StrictMode runs this twice and the second run asks nothing.
  const requested = useRef(new Set<string>());
  const materialIds = rows.map((row) => row.material_id).filter(Boolean).join(',');
  useEffect(() => {
    const ids = stockToRead(materialIds.split(','), requested.current);
    if (ids.length === 0) return;
    ids.forEach((id) => requested.current.add(id));
    void readStock(ids).then((result) => {
      // A read that failed is asked again the next time the materials change.
      result.forEach((have, id) => { if (Number.isNaN(have)) requested.current.delete(id); });
      setStock((prev) => new Map([...prev, ...result]));
    });
  }, [materialIds]);

  const touch = () => setDirty(true);

  const fillFromVariant = (choice: VariantChoice) => {
    setVariantId(choice.value);
    setName(`${choice.productName} · ${choice.colorName}`);
    setSizeId(choice.sizeId ? String(choice.sizeId) : '');
    setColorId(choice.colorId ? String(choice.colorId) : '');
    setPrice(choice.price !== undefined && choice.price !== null ? String(choice.price) : '0');
    // A Custom request's job keeps its materials (F5).
    if (choice.materials.length > 0 && !locks.fromRequest) setRows(choice.materials.map(withId));
  };

  // A seed with only a variant (the stock menu's "สั่งผลิต") fills like picking it, once the list has it,
  // and leaves the form clean. A copied job carries its own name and values, so it is left as seeded.
  const [filledSeed, setFilledSeed] = useState(false);
  if (!isEdit && !filledSeed && chosen && seed?.product_variant_id && !seed.job_order_name) {
    setFilledSeed(true);
    fillFromVariant(chosen);
  }

  const pickVariant = (choice: VariantChoice) => {
    touch();
    fillFromVariant(choice);
    setPickerOpen(false);
    setPickerQuery('');
  };

  const quantity = Math.max(0, Number(qty) || 0);
  const materialName = (id: string) => materials.find((item) => item.material_id === id);
  const shortages = rows
    .filter((row) => row.material_id)
    .map((row) => {
      const need = row.material_qty * quantity;
      const have = stock.get(row.material_id);
      return { row, need, have, short: have !== undefined && !Number.isNaN(have) && have !== STOCK_FORBIDDEN ? Math.max(0, need - have) : 0 };
    });
  const shortCount = shortages.filter((item) => item.short > 0).length;
  // The API takes the reservation back and reserves again on every save, and refuses a shortfall (Q1: blocked
  // as on create). A Custom request's job cannot change what it reserves, so it is never blocked here.
  const blocked = shortCount > 0 && !locks.fromRequest;

  const findErrors = () => {
    const next: Record<string, string> = {};
    if (type === 'website' && !variantId) next.variant = 'เลือกสินค้าที่ผลิต';
    if (!name.trim()) next.name = 'กรอกชื่องานผลิต';
    if (!qty.trim() || !Number.isInteger(Number(qty)) || Number(qty) < 1) next.qty = 'จำนวนที่ผลิตต้องเป็นจำนวนเต็มอย่างน้อย 1';
    if (!targetDate) next.targetDate = 'เลือกวันที่เป้าหมาย';
    if (!sizeId) next.size = 'เลือกขนาด';
    if (!colorId) next.color = 'เลือกสี';
    if (price.trim() !== '' && (Number.isNaN(Number(price)) || Number(price) < 0)) next.price = 'ราคาต้องเป็นตัวเลข 0 ขึ้นไป';
    const used = rows.filter((row) => row.material_id);
    if (used.length === 0) next.materials = 'เพิ่มวัตถุดิบอย่างน้อย 1 รายการ';
    else if (used.some((row) => !Number.isInteger(row.material_qty) || row.material_qty < 1)) next.materials = 'จำนวนวัตถุดิบต่อชิ้นต้องเป็นจำนวนเต็มอย่างน้อย 1';
    else if (new Set(used.map((row) => row.material_id)).size !== used.length) next.materials = 'มีวัตถุดิบซ้ำ';
    else if (blocked) next.materials = SHORT_ERROR;
    return next;
  };
  const errors: Record<string, string> = tried ? findErrors() : {};
  // "ยังกรอกไม่ครบ" is for fields to fill; a shortfall alone has its own banner above the buttons.
  const incomplete = Object.entries(errors).some(([key, message]) => !(key === 'materials' && message === SHORT_ERROR));

  const jobMaterials = () =>
    rows
      .filter((row) => row.material_id && row.material_qty > 0)
      .map((row) => ({ material_id: row.material_id, material_qty: row.material_qty, material_name: row.material_name || materialName(row.material_id)?.material_name }));

  const save = async () => {
    if (saving) return;
    setSaveError(null);
    setTried(true);
    // A shortfall also disables the save button; Ctrl+Enter stops here too (Q1).
    if (Object.keys(findErrors()).length > 0) {
      // The banner is at the top of the form, which may be scrolled away from the footer that saved.
      requestAnimationFrame(() => bannerRef.current?.scrollIntoView({ block: 'nearest' }));
      return;
    }
    setSaving(true);
    try {
      let saved: JobOrder | undefined;
      if (isEdit && job) {
        // The same body as the edit dialog sent before (G5).
        saved = await jobOrderModel.updateJobOrder({
          job_order_id: job.job_order_id,
          job_order_name: name.trim(),
          job_order_description: description.trim(),
          job_order_qty: Number(qty) || 0,
          job_order_price: Number(price) || 0,
          job_order_type: type,
          product_variant_id: type === 'website' ? variantId : null,
          size_id: sizeId ? Number(sizeId) : null,
          color_id: colorId ? Number(colorId) : null,
          target_date: targetDate,
          update_by: user?.employee_id,
          jobOrderMaterials: jobMaterials(),
        });
        toast({ message: `บันทึกการแก้ไข ${job.job_order_code} แล้ว` });
      } else {
        const payload: CreateJobOrderDto = {
          job_order_name: name.trim(),
          job_order_description: description.trim(),
          job_order_qty: Number(qty) || 0,
          job_order_price: Number(price) || 0,
          job_order_type: type,
          job_order_status: 'pending',
          product_variant_id: type === 'website' ? variantId : null,
          size_id: sizeId ? Number(sizeId) : null,
          color_id: colorId ? Number(colorId) : null,
          target_date: targetDate,
          employee_id: user?.employee_id,
          create_by: user?.employee_id,
          jobOrderMaterials: jobMaterials(),
        };
        saved = await jobOrderModel.createJobOrder(payload);
        toast({ message: `สร้างงานผลิต ${saved?.job_order_code ?? ''} แล้ว อยู่ในคอลัมน์ “รอดำเนินการ”`.replace('  ', ' ') });
      }
      setDirty(false);
      onSaved(saved);
      onClose();
    } catch (error) {
      setSaveError(error instanceof Error && error.message ? error.message : 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้');
      setSaving(false);
    }
  };

  // Ctrl/⌘+Enter saves from anywhere in the form's panel, its header and footer included (F7). The leave
  // dialog is outside the panel, so the shortcut does nothing while it is open. A link keeps its own
  // Ctrl/⌘+Enter (open in a new tab), so the purchase-order link can open beside the form.
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key !== 'Enter') return;
      if (!(event.target instanceof Element) || !event.target.closest('.ka-jo-form')) return;
      if (event.target.closest('a[href]')) return;
      event.preventDefault();
      void saveRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  // A failed save is shown at the top of the form too.
  useEffect(() => {
    if (saveError) bannerRef.current?.scrollIntoView({ block: 'nearest' });
  }, [saveError]);

  const close = () => {
    if (saving) return;
    if (dirty) setLeaving(true);
    else onClose();
  };

  const filteredVariants = variants.filter((item) => {
    const q = pickerQuery.trim().toLowerCase();
    return !q || `${item.productCode ?? ''} ${item.productName} ${item.sizeName} ${item.colorName}`.toLowerCase().includes(q);
  });

  const fieldError = (id: string) => (errors[id] ? <span id={`${uid}-${id}-error`} className="ka-error" role="alert">{errors[id]}</span> : null);
  const aria = (id: string) => ({ 'aria-invalid': errors[id] ? true : undefined, 'aria-describedby': errors[id] ? `${uid}-${id}-error` : undefined });
  const shortId = `${uid}-short`;
  const groupId = `${uid}-mats`;
  const typeLabelId = `${uid}-type`;
  const lockedQty = locks.fromRequest;
  const lockedMats = locks.fromRequest;
  const request = job?.custom_request;

  return (
    <>
      <Drawer
        isOpen
        onClose={close}
        title={isEdit ? 'แก้ไขงานผลิต' : 'สร้างงานผลิต'}
        description={isEdit ? [job?.job_order_code, locks.fromRequest && request ? [request.code, request.sale_order_code].filter(Boolean).join(' · ') : ''].filter(Boolean).join('\n') : 'งานใหม่จะอยู่ในคอลัมน์ “รอดำเนินการ”'}
        closeLabel="ปิด"
        closeOnBackdrop={!saving}
        closeOnEscape={!saving}
        className="ka-jo-form"
        footer={
          <>
            {blocked && (
              <div id={shortId} role="alert" className="ka-banner ka-banner--warning ka-jo-form__short">
                <Icon d="M12 4l9 16H3zM12 10v4M12 17h.01" />
                <span>
                  {isEdit ? (
                    <><b className="numeric">วัตถุดิบไม่พอ {count(shortCount)} รายการ</b> ระบบจองวัตถุดิบตอนบันทึก จึงยังบันทึกไม่ได้ รับของเข้าก่อน หรือลดจำนวนที่ผลิต</>
                  ) : (
                    <><b className="numeric">วัตถุดิบไม่พอ {count(shortCount)} รายการ</b> ระบบจองวัตถุดิบตอนสร้างงาน จึงยังบันทึกงานนี้ไม่ได้ รับของเข้าก่อน หรือลดจำนวนที่ผลิต</>
                  )}
                </span>
                <Link href="/admin/purchase-orders" className="ka-jo-form__po">สร้างใบสั่งซื้อ →</Link>
              </div>
            )}
            <div className="ka-jo-form__acts">
              <span className="ka-jo-form__kbd"><kbd>Ctrl</kbd> + <kbd>Enter</kbd> เพื่อบันทึก</span>
              <Button onClick={close} disabled={saving}>ยกเลิก</Button>
              <button
                type="button"
                className="ka-btn ka-btn--primary"
                disabled={blocked}
                aria-disabled={saving || undefined}
                aria-describedby={blocked ? shortId : undefined}
                onClick={() => void save()}
              >
                {saving ? (
                  <><span className="ka-jo-spin" aria-hidden="true" />กำลังบันทึก…</>
                ) : isEdit ? 'บันทึกการแก้ไข' : 'บันทึกงานผลิต'}
              </button>
            </div>
          </>
        }
      >
        <form
          className="ka-jo-form__body"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div ref={bannerRef} className="ka-jo-form__alerts">
            {lists.failed && (
              <div role="alert" className="ka-banner ka-banner--danger ka-jo-form__load">
                <span>โหลดรายการ{lists.failed}ไม่สำเร็จ</span>
                <Button size="sm" onClick={ensureLists}>ลองอีกครั้ง</Button>
              </div>
            )}
            {saveError && (
              <div role="alert" className="ka-banner ka-banner--danger">
                <Icon d="M12 8v5M12 16h.01M10.3 3.7 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.7a2 2 0 0 0-3.4 0Z" />
                <span><b>บันทึกไม่สำเร็จ</b> {saveError} ข้อมูลที่กรอกยังอยู่ ลองอีกครั้ง</span>
              </div>
            )}
            {incomplete && !saveError && <div role="alert" className="ka-banner ka-banner--danger"><span>ยังกรอกไม่ครบ ตรวจช่องที่มีข้อความสีแดง</span></div>}
            {locks.fromRequest && (
              <div role="status" className="ka-banner ka-jo-form__custom">
                <Icon d="M12 16v-5M12 8h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
                <span><b>งานจากคำขอ Custom</b> · แก้จำนวนและวัตถุดิบไม่ได้</span>
              </div>
            )}
          </div>

          <div className="ka-field">
            <span id={typeLabelId} className="ka-label">ประเภทงาน <span className="ka-req" aria-hidden="true">*</span></span>
            <div className="ka-jo-types" role="radiogroup" aria-labelledby={typeLabelId} aria-required="true">
              {JOB_TYPES.map((item) => {
                const locked = locks.lockedTypes.includes(item.value);
                return (
                  <label key={item.value} className="ka-jo-typecard">
                    <input
                      type="radio"
                      name={`${uid}-type`}
                      value={item.value}
                      checked={type === item.value}
                      disabled={locked}
                      onChange={() => {
                        touch();
                        setType(item.value);
                        if (item.value !== 'website') setVariantId('');
                      }}
                    />
                    <span className="ka-jo-typecard__text">
                      <span className="ka-jo-typecard__label">{item.label}</span>
                      <span className="ka-jo-typecard__hint">{item.hint}</span>
                    </span>
                  </label>
                );
              })}
            </div>
            {locks.typeNote && (
              <span className="ka-help ka-jo-form__lock">
                <Icon d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
                งาน Custom เปลี่ยนประเภทไม่ได้
              </span>
            )}
          </div>

          <div className="ka-field">
            <span className="ka-label">สินค้าที่ผลิต {type === 'website' && <span className="ka-req" aria-hidden="true">*</span>}</span>
            <button
              ref={pickerRef}
              type="button"
              className="ka-jo-pick"
              aria-haspopup="dialog"
              aria-expanded={pickerOpen}
              aria-label={`สินค้าที่ผลิต${type === 'website' ? ' (จำเป็น)' : ''}: ${chosen ? [chosen.productName, chosen.sizeName, chosen.colorName].join(' · ') : 'ยังไม่ได้เลือก'} ${chosen ? 'เปลี่ยน' : 'เลือก'}`}
              onClick={() => setPickerOpen((value) => !value)}
              {...aria('variant')}
            >
              <span className="ka-jo-pick__swatch" aria-hidden="true" style={chosen?.colorHex ? { background: chosen.colorHex } : undefined} />
              <span className={`ka-jo-pick__text${chosen ? '' : ' ka-jo-pick__text--empty'}`}>
                {chosen ? (
                  <>
                    {chosen.productName} · {chosen.sizeName} · {chosen.colorName}
                    {chosen.productCode && <span className="ka-jo-pick__code numeric"> {chosen.productCode}</span>}
                  </>
                ) : type === 'website' ? 'เลือกสินค้า ขนาด และสี' : 'ไม่ผูกกับสินค้า (เลือกได้ถ้าต้องการสูตรวัตถุดิบ)'}
              </span>
              <span className="ka-btn ka-btn--sm ka-jo-pick__btn" aria-hidden="true">{chosen ? 'เปลี่ยน' : 'เลือก'}</span>
            </button>
            <span className="ka-help">ค้นหาครั้งเดียว ได้ทั้งสินค้า ขนาด และสี</span>
            {fieldError('variant')}
            <Popover open={pickerOpen} onClose={() => setPickerOpen(false)} anchorRef={pickerRef} title="เลือกสินค้าที่ผลิต" width={440}>
              <div className="ka-input-wrap mb-2">
                <svg fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                <input type="search" className="ka-input" aria-label="ค้นหาสินค้า ขนาด หรือสี" placeholder="ชื่อ รหัส ขนาด หรือสี" value={pickerQuery} onChange={(event) => setPickerQuery(event.target.value)} />
              </div>
              <div className="ka-menu max-h-72 overflow-y-auto" role="listbox" aria-label="สินค้า">
                {filteredVariants.length === 0 && (
                  <p className="ka-panel__note px-2 py-2">{lists.loading ? 'กำลังโหลดรายการสินค้า…' : variants.length === 0 ? 'ยังไม่มีสินค้าที่มีแบบ' : 'ไม่พบสินค้าที่ตรงกับคำค้น'}</p>
                )}
                {filteredVariants.slice(0, 60).map((item) => (
                  <button key={item.value} type="button" role="option" aria-selected={item.value === variantId} className="ka-menu__item" onClick={() => pickVariant(item)}>
                    <span className="min-w-0 flex-1">
                      <span className="block">{item.productName}</span>
                      <span className="ka-todo__cap">{[item.productCode, item.sizeName, item.colorName].filter(Boolean).join(' · ')}</span>
                    </span>
                    {item.colorHex && <i className="ka-swatch" style={{ background: item.colorHex, marginRight: 0 }} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </Popover>
          </div>

          <div className="ka-field">
            <label htmlFor={`${uid}-name`} className="ka-label">ชื่องานผลิต <span className="ka-req" aria-hidden="true">*</span></label>
            <input id={`${uid}-name`} className="ka-input" value={name} maxLength={255} aria-required="true" onChange={(event) => { touch(); setName(event.target.value); }} {...aria('name')} />
            <span className="ka-help">ตั้งจากสินค้าที่เลือก แก้ได้</span>
            {fieldError('name')}
          </div>

          <div className="ka-jo-form__grid">
            <div className="ka-field">
              <label htmlFor={`${uid}-qty`} className="ka-label">จำนวนที่ผลิต <span className="ka-req" aria-hidden="true">*</span></label>
              <div className="ka-jo-step">
                <button type="button" aria-label="ลดจำนวน" disabled={lockedQty} onClick={() => { touch(); setQty(String(Math.max(1, (Number(qty) || 1) - 1))); }}>−</button>
                <input id={`${uid}-qty`} type="number" min={1} step={1} inputMode="numeric" className="ka-input numeric" value={qty} disabled={lockedQty} aria-required="true" onChange={(event) => { touch(); setQty(event.target.value); }} {...aria('qty')} />
                <button type="button" aria-label="เพิ่มจำนวน" disabled={lockedQty} onClick={() => { touch(); setQty(String((Number(qty) || 0) + 1)); }}>+</button>
              </div>
              <span className="ka-help">{lockedQty ? 'ล็อกตามคำขอ Custom' : 'จำนวนเต็มอย่างน้อย 1'}</span>
              {fieldError('qty')}
            </div>
            <div className="ka-field">
              <span className="ka-jo-form__labelrow">
                <label htmlFor={`${uid}-date`} className="ka-label">วันที่เป้าหมาย <span className="ka-req" aria-hidden="true">*</span></label>
                {isEdit && <span className="ka-jo-form__tag">ใหม่ในฟอร์มแก้ไข</span>}
              </span>
              <DateField id={`${uid}-date`} label="วันที่เป้าหมาย" value={targetDate} required onChange={(value) => { touch(); setTargetDate(value); }} {...aria('targetDate')} />
              <span className="ka-help">{targetDateHelp(targetDate, today)}</span>
              {fieldError('targetDate')}
            </div>
            <div className="ka-field">
              <label htmlFor={`${uid}-size`} className="ka-label">ขนาด <span className="ka-req" aria-hidden="true">*</span></label>
              <CustomSelect
                id={`${uid}-size`}
                value={sizeId}
                onChange={(value) => { touch(); setSizeId(value); }}
                options={sizes.map((size) => ({ value: size.size_id, label: size.size_name }))}
                placeholder="เลือกขนาด"
                {...aria('size')}
              />
              {fieldError('size')}
            </div>
            <div className="ka-field">
              <label htmlFor={`${uid}-color`} className="ka-label">สี <span className="ka-req" aria-hidden="true">*</span></label>
              <CustomSelect
                id={`${uid}-color`}
                value={colorId}
                onChange={(value) => { touch(); setColorId(value); }}
                options={colors.map((color) => ({ value: color.color_id, label: color.color_name, color: color.color_hex }))}
                showColor
                placeholder="เลือกสี"
                {...aria('color')}
              />
              {fieldError('color')}
            </div>
            <div className="ka-field">
              <label htmlFor={`${uid}-owner`} className="ka-label">ผู้รับผิดชอบ</label>
              <input id={`${uid}-owner`} className="ka-input" readOnly value={ownerLabel(mode, job, me)} />
            </div>
            <div className="ka-field">
              <label htmlFor={`${uid}-price`} className="ka-label">ราคาสินค้า (บาท)</label>
              <input id={`${uid}-price`} type="number" min={0} step="0.01" inputMode="decimal" className="ka-input numeric" value={price} onChange={(event) => { touch(); setPrice(event.target.value); }} {...aria('price')} />
              <span className="ka-help">ดึงจากราคาของแบบที่เลือก</span>
              {fieldError('price')}
            </div>
          </div>

          <div className="ka-field">
            <label htmlFor={`${uid}-desc`} className="ka-label">รายละเอียด</label>
            <textarea id={`${uid}-desc`} className="ka-input ka-textarea ka-jo-form__desc" placeholder="รายละเอียดเพิ่มเติมสำหรับฝ่ายผลิต" value={description} onChange={(event) => { touch(); setDescription(event.target.value); }} />
          </div>

          <div className="ka-jo-mats" role="group" aria-labelledby={groupId}>
            <div className="ka-jo-mats__head">
              <span id={groupId} className="ka-label">วัตถุดิบที่ต้องใช้</span>
              <span className="ka-help numeric">{chosen ? 'จากสูตรของแบบ' : 'ต่อชิ้น'} × {count(quantity)} ชิ้น</span>
            </div>
            <div className="ka-jo-mats__cols" aria-hidden="true"><span>วัตถุดิบ</span><span>ต่อชิ้น</span><span>รวม</span><span /></div>
            {rows.map((row, index) => {
              const info = shortages.find((item) => item.row === row);
              const taken = new Set(rows.filter((other) => other.id !== row.id && other.material_id).map((other) => other.material_id));
              const known = materialName(row.material_id);
              const label = known ? `${known.material_code ? `${known.material_code} · ` : ''}${known.material_name}` : row.material_name || `วัตถุดิบ ${index + 1}`;
              // A material the list does not hold (a Custom request's) still shows its name.
              const options = materials.map((material) => ({ value: material.material_id, label: `${material.material_code ? `${material.material_code} · ` : ''}${material.material_name}`, disabled: taken.has(material.material_id) }));
              if (row.material_id && !known) options.unshift({ value: row.material_id, label, disabled: false });
              return (
                <div key={row.id} className="ka-jo-mat">
                  <div className="ka-jo-mat__pick">
                    <CustomSelect
                      aria-label={`วัตถุดิบ ${index + 1}`}
                      value={row.material_id}
                      disabled={lockedMats}
                      onChange={(value) => {
                        touch();
                        const next = materialName(value);
                        setRows((prev) => prev.map((other) => (other.id === row.id ? { ...other, material_id: value, material_name: next?.material_name } : other)));
                      }}
                      options={options}
                      placeholder="เลือกวัตถุดิบ"
                    />
                  </div>
                  {row.material_id && info && (
                    <span className="ka-jo-mat__cap numeric" data-tone={info.short > 0 ? 'short' : info.have !== undefined && !Number.isNaN(info.have) && info.have !== STOCK_FORBIDDEN ? 'enough' : undefined}>
                      {info.have === undefined ? 'กำลังอ่านสต็อก…' : info.have === STOCK_FORBIDDEN ? 'ไม่มีสิทธิ์ดูสต็อกวัตถุดิบ' : Number.isNaN(info.have) ? 'อ่านสต็อกไม่ได้' : `คงเหลือ ${count(info.have)} · ${info.short > 0 ? `ขาด ${count(info.short)}` : 'พอ'}`}
                    </span>
                  )}
                  <span className="ka-jo-mat__perl" aria-hidden="true">ต่อชิ้น</span>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    inputMode="numeric"
                    className="ka-input numeric ka-jo-mat__per"
                    aria-label={`จำนวนวัตถุดิบ ${index + 1} ต่อชิ้น`}
                    value={row.material_qty}
                    disabled={lockedMats}
                    onChange={(event) => { touch(); setRows((prev) => prev.map((other) => (other.id === row.id ? { ...other, material_qty: Math.max(0, Number(event.target.value)) } : other))); }}
                  />
                  <span className="ka-jo-mat__total numeric">รวม {count(row.material_qty * quantity)} ชิ้น</span>
                  <Button variant="ghost" icon className="ka-jo-mat__rm" aria-label={`ลบวัตถุดิบ ${index + 1}`} disabled={rows.length === 1 || lockedMats} onClick={() => { touch(); setRows((prev) => prev.filter((other) => other.id !== row.id)); }}>
                    <Icon d="M6 18L18 6M6 6l12 12" />
                  </Button>
                </div>
              );
            })}
            {fieldError('materials')}
            <div>
              <Button aria-label="เพิ่มวัตถุดิบ" disabled={lockedMats} onClick={() => { touch(); setRows((prev) => [...prev, withId({ material_id: '', material_qty: 1 })]); }}>
                <Icon d="M12 5v14m7-7H5" />
                เพิ่ม
              </Button>
            </div>
          </div>
        </form>
      </Drawer>

      <ConfirmDialog
        isOpen={leaving}
        title="ยังไม่ได้บันทึกงานผลิต"
        message={`ถ้าออกตอนนี้ ข้อมูล${name.trim() ? ` “${name.trim()}”` : ''} ที่กรอกไว้จะหายไป`}
        confirmLabel="ทิ้งการแก้ไข"
        cancelLabel="แก้ไขต่อ"
        onCancel={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          setDirty(false);
          onClose();
        }}
      />
    </>
  );
}
