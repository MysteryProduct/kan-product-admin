import axios from 'axios';

/** Limits of `CreateProductTypeDto` and `CreateTemplateDto`; the API answers a longer value in English. */
const TYPE_NAME_MAX = 100;
const SALE_UNIT_MAX = 30;
const TEMPLATE_NAME_MAX = 150;

export interface TypeForm {
  code: string;
  name: string;
  unit: string;
}
export type TypeFormErrors = Partial<Record<keyof TypeForm, string>>;

/** Every wrong field, in the order of the form; an empty object means it can be sent. */
export function typeFormErrors({ code, name, unit }: TypeForm): TypeFormErrors {
  const errors: TypeFormErrors = {};
  if (!code.trim()) errors.code = 'กรุณากรอกรหัสประเภทงาน';
  else if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(code.trim()))
    errors.code = 'ใช้ a-z 0-9 และ - ไม่เกิน 40 ตัว ไม่ขึ้นต้นด้วย -';
  if (!name.trim()) errors.name = 'กรุณากรอกชื่อประเภทงาน';
  else if (name.trim().length > TYPE_NAME_MAX) errors.name = `ชื่อยาวได้ไม่เกิน ${TYPE_NAME_MAX} ตัวอักษร`;
  if (!unit.trim()) errors.unit = 'กรุณากรอกหน่วยที่ขาย';
  else if (unit.trim().length > SALE_UNIT_MAX) errors.unit = `หน่วยยาวได้ไม่เกิน ${SALE_UNIT_MAX} ตัวอักษร`;
  return errors;
}

export interface TemplateForm {
  code: string;
  name: string;
  typeId: string;
}
export type TemplateFormErrors = Partial<Record<keyof TemplateForm, string>>;

export function templateFormErrors({ code, name, typeId }: TemplateForm): TemplateFormErrors {
  const errors: TemplateFormErrors = {};
  if (!code.trim()) errors.code = 'กรุณากรอกรหัสแบบสินค้า';
  else if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(code.trim()))
    errors.code = 'ใช้ A-Z 0-9 และ - ยาว 2–40 ตัว ไม่ขึ้นต้นด้วย -';
  if (!name.trim()) errors.name = 'กรุณากรอกชื่อแบบสินค้า';
  else if (name.trim().length > TEMPLATE_NAME_MAX) errors.name = `ชื่อยาวได้ไม่เกิน ${TEMPLATE_NAME_MAX} ตัวอักษร`;
  if (!typeId) errors.typeId = 'กรุณาเลือกประเภทงาน';
  return errors;
}

/** The API's words when the code is taken. A 409 alone is not enough: a locked row answers 409 too. */
export function duplicateCodeMessage(error: unknown): string | null {
  if (!axios.isAxiosError<{ message?: unknown }>(error) || error.response?.status !== 409) return null;
  const message = error.response.data?.message;
  return typeof message === 'string' && /^รหัส.*ถูกใช้แล้ว$/.test(message) ? message : null;
}
