/** What the material form holds: the price stays the text typed, so an emptied field is not 0. */
export interface MaterialFormValues {
  name: string;
  description: string;
  price: string;
  colorId: number;
  sizeId: number;
}

export type MaterialField = keyof MaterialFormValues;
export type MaterialFormErrors = Partial<Record<MaterialField, string>>;

export const EMPTY_MATERIAL: MaterialFormValues = { name: '', description: '', price: '', colorId: 0, sizeId: 0 };

/** The order of the fields on screen, so focus goes to the first wrong one. */
export const MATERIAL_FIELDS: MaterialField[] = ['name', 'description', 'price', 'colorId', 'sizeId'];

// material.material_price is numeric(10,2).
const MAX_PRICE = 99_999_999.99;

function priceError(text: string): string | undefined {
  if (!text.trim()) return 'กรุณากรอกราคา';
  const price = Number(text);
  if (!Number.isFinite(price)) return 'กรุณากรอกราคาเป็นตัวเลข';
  if (price < 0) return 'ราคาต้องไม่ติดลบ';
  if (price > MAX_PRICE) return 'ราคาต้องไม่เกิน 99,999,999.99 บาท';
  if (Number(price.toFixed(2)) !== price) return 'ราคาใส่ทศนิยมได้ไม่เกิน 2 ตำแหน่ง';
  return undefined;
}

/** Every wrong field at once; an empty object means the form can be sent. */
export function materialErrors(values: MaterialFormValues): MaterialFormErrors {
  const errors: MaterialFormErrors = {};
  if (!values.name.trim()) errors.name = 'กรุณากรอกชื่อวัตถุดิบ';
  if (!values.description.trim()) errors.description = 'กรุณากรอกรายละเอียดวัตถุดิบ';
  const price = priceError(values.price);
  if (price) errors.price = price;
  if (!values.colorId) errors.colorId = 'กรุณาเลือกสี';
  if (!values.sizeId) errors.sizeId = 'กรุณาเลือกขนาด';
  return errors;
}

export function materialPayload(values: MaterialFormValues) {
  return {
    material_name: values.name.trim(),
    material_description: values.description.trim(),
    material_price: Number(values.price),
    size_id: values.sizeId,
    color_id: values.colorId,
  };
}
