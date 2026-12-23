'use client';

import { useState } from 'react';
import Modal from '@/components/Modal';
import CustomCatalogModel from '@/models/custom-catalog';
import type { CustomProductType } from '@/types/custom-catalog';
import CustomSelect from '@/components/CustomSelect';
import {
  duplicateCodeMessage,
  templateFormErrors,
  typeFormErrors,
  type TemplateFormErrors,
  type TypeFormErrors,
} from '@/lib/custom-catalog-form';

const model = new CustomCatalogModel();

const messageOf = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

/** Puts focus on the first field of `ids` that has a message. */
function focusFirst<K extends string>(errors: Partial<Record<K, string>>, ids: Record<K, string>): boolean {
  const first = (Object.keys(ids) as K[]).find((key) => errors[key]);
  if (first) document.getElementById(ids[first])?.focus();
  return Boolean(first);
}

/** Ties a control to its message. */
const described = (id: string, message?: string) => ({
  id,
  'aria-invalid': message ? true : undefined,
  'aria-describedby': message ? `${id}-error` : undefined,
});

function FieldLabel({ htmlFor, children }: { htmlFor: string; children: string }) {
  return (
    <label className="ka-label" htmlFor={htmlFor}>
      {children} <span className="ka-req" aria-hidden="true">*</span>
    </label>
  );
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <p id={`${id}-error`} role="alert" className="ka-error">{message}</p> : null;
}

const TYPE_IDS = { code: 'type-code', name: 'type-name', unit: 'type-unit' };
const TEMPLATE_IDS = { code: 'tpl-code', name: 'tpl-name', typeId: 'tpl-type' };

interface TypeModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

/** A product type: a kind of job (mug, shirt, sticker) and what one unit sold is called. */
export function TypeModal({ isOpen, onClose, onSaved }: TypeModalProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('ชิ้น');
  const [errors, setErrors] = useState<TypeFormErrors>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const reset = () => {
    setCode('');
    setName('');
    setUnit('ชิ้น');
    setErrors({});
    setError('');
    onClose();
  };
  // The answer must land in the form that asked, so it stays open until then (the × included).
  const close = () => {
    if (!saving) reset();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const found = typeFormErrors({ code, name, unit });
    setErrors(found);
    setError('');
    if (focusFirst(found, TYPE_IDS)) return;
    try {
      setSaving(true);
      await model.createType({ type_code: code.trim(), type_name: name.trim(), sale_unit: unit.trim() });
      onSaved();
      reset();
    } catch (e) {
      const taken = duplicateCodeMessage(e);
      if (taken) {
        setErrors({ code: taken });
        focusFirst({ code: taken }, TYPE_IDS);
      } else {
        setError(messageOf(e, 'บันทึกประเภทงานไม่สำเร็จ'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal guardUnsaved={!saving}
      isOpen={isOpen}
      onClose={close}
      title="เพิ่มประเภทงาน"
      description="เช่น แก้ว เสื้อ สติกเกอร์ — กำหนดหน่วยที่ขาย (ชิ้น หรือ แผ่น)"
      size="md"
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
      footer={
        <>
          <button type="button" onClick={close} disabled={saving} className="ka-btn">
            ยกเลิก
          </button>
          <button type="submit" form="custom-type-form" disabled={saving} className="ka-btn ka-btn--primary">
            {saving ? 'กำลังบันทึก...' : 'บันทึก'}
          </button>
        </>
      }
    >
      <form id="custom-type-form" onSubmit={submit} noValidate className="space-y-4">
        <div className="ka-field">
          <FieldLabel htmlFor="type-code">รหัสประเภทงาน</FieldLabel>
          <input
            {...described(TYPE_IDS.code, errors.code)}
            className="ka-input"
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setErrors((current) => ({ ...current, code: undefined }));
            }}
            placeholder="เช่น mug"
            aria-required="true"
          />
          <FieldError id={TYPE_IDS.code} message={errors.code} />
        </div>
        <div className="ka-field">
          <FieldLabel htmlFor="type-name">ชื่อประเภทงาน</FieldLabel>
          <input
            {...described(TYPE_IDS.name, errors.name)}
            className="ka-input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((current) => ({ ...current, name: undefined }));
            }}
            aria-required="true"
          />
          <FieldError id={TYPE_IDS.name} message={errors.name} />
        </div>
        <div className="ka-field">
          <FieldLabel htmlFor="type-unit">หน่วยที่ขาย</FieldLabel>
          <input
            {...described(TYPE_IDS.unit, errors.unit)}
            className="ka-input"
            value={unit}
            onChange={(e) => {
              setUnit(e.target.value);
              setErrors((current) => ({ ...current, unit: undefined }));
            }}
            aria-required="true"
          />
          <FieldError id={TYPE_IDS.unit} message={errors.unit} />
          {!errors.unit && <p className="ka-help">จำนวนที่ลูกค้าสั่งเป็นจำนวนเต็มของหน่วยนี้ เช่น สติกเกอร์ขายเป็นแผ่น</p>}
        </div>
        {error && <p role="alert" className="ka-error whitespace-pre-line">{error}</p>}
      </form>
    </Modal>
  );
}

interface TemplateModalProps {
  isOpen: boolean;
  types: CustomProductType[];
  onClose: () => void;
  onCreated: (id: string) => void;
}

export function TemplateModal({ isOpen, types, onClose, onCreated }: TemplateModalProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [typeId, setTypeId] = useState('');
  const [errors, setErrors] = useState<TemplateFormErrors>({});
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const active = types.filter((t) => t.is_active);

  const reset = () => {
    setCode('');
    setName('');
    setTypeId('');
    setErrors({});
    setError('');
    onClose();
  };
  // The answer must land in the form that asked, so it stays open until then (the × included).
  const close = () => {
    if (!saving) reset();
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const found = templateFormErrors({ code, name, typeId });
    setErrors(found);
    setError('');
    if (focusFirst(found, TEMPLATE_IDS)) return;
    try {
      setSaving(true);
      const created = await model.createTemplate({
        template_code: code.trim(),
        template_name: name.trim(),
        custom_product_type_id: typeId,
      });
      onCreated(created.custom_template_id);
      reset();
    } catch (e) {
      const taken = duplicateCodeMessage(e);
      if (taken) {
        setErrors({ code: taken });
        focusFirst({ code: taken }, TEMPLATE_IDS);
      } else {
        setError(messageOf(e, 'สร้างแบบสินค้าไม่สำเร็จ'));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal guardUnsaved={!saving}
      isOpen={isOpen}
      onClose={close}
      title="เพิ่มแบบสินค้า Custom"
      description="สร้างแล้วจะเป็นฉบับร่าง ลูกค้ายังไม่เห็นจนกว่าจะเผยแพร่"
      size="md"
      closeOnBackdrop={!saving}
      closeOnEscape={!saving}
      footer={
        <>
          <button type="button" onClick={close} disabled={saving} className="ka-btn">
            ยกเลิก
          </button>
          <button type="submit" form="custom-template-form" disabled={saving} className="ka-btn ka-btn--primary">
            {saving ? 'กำลังสร้าง...' : 'สร้างและแก้ไขต่อ'}
          </button>
        </>
      }
    >
      <form id="custom-template-form" onSubmit={submit} noValidate className="space-y-4">
        <div className="ka-field">
          <FieldLabel htmlFor="tpl-code">รหัสแบบสินค้า</FieldLabel>
          <input
            {...described(TEMPLATE_IDS.code, errors.code)}
            className="ka-input"
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase());
              setErrors((current) => ({ ...current, code: undefined }));
            }}
            placeholder="เช่น MUG-11OZ"
            aria-required="true"
          />
          <FieldError id={TEMPLATE_IDS.code} message={errors.code} />
          {!errors.code && <p className="ka-help">ใช้อ้างอิงในคำขอของลูกค้า แก้ไขภายหลังไม่ได้</p>}
        </div>
        <div className="ka-field">
          <FieldLabel htmlFor="tpl-name">ชื่อแบบสินค้า</FieldLabel>
          <input
            {...described(TEMPLATE_IDS.name, errors.name)}
            className="ka-input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setErrors((current) => ({ ...current, name: undefined }));
            }}
            aria-required="true"
          />
          <FieldError id={TEMPLATE_IDS.name} message={errors.name} />
        </div>
        <div className="ka-field">
          <FieldLabel htmlFor="tpl-type">ประเภทงาน</FieldLabel>
          <CustomSelect
            {...described(TEMPLATE_IDS.typeId, errors.typeId)}
            required
            value={typeId}
            onChange={(value) => {
              setTypeId(value);
              setErrors((current) => ({ ...current, typeId: undefined }));
            }}
            options={active.map((t) => ({ value: t.custom_product_type_id, label: `${t.type_name}(${t.sale_unit})` }))}
            placeholder="เลือกประเภทงาน"
          />
          <FieldError id={TEMPLATE_IDS.typeId} message={errors.typeId} />
          {active.length === 0 && <p className="ka-help">ยังไม่มีประเภทงานที่เปิดใช้ กรุณาเพิ่มประเภทงานก่อน</p>}
        </div>
        {error && <p role="alert" className="ka-error whitespace-pre-line">{error}</p>}
      </form>
    </Modal>
  );
}
