import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'setup-order',
  title: 'เตรียมข้อมูลก่อนเริ่มขาย',
  page: 'overview',
  kind: 'task',
  requires: [
    { text: 'สีของสินค้า', article: 'color-create' },
    { text: 'ขนาดของสินค้า', article: 'size-create' },
    { text: 'วัตถุดิบ', article: 'material-create' },
    { text: 'หน่วยสินค้า', article: 'unit-create' },
    { text: 'ประเภทสินค้า', article: 'category-create' },
    { text: 'สินค้า', article: 'product-create' },
    { text: 'บัญชีรับเงิน', article: 'bank-account-create' },
  ],
  intro: 'ทำตามลำดับจากบนลงล่าง แต่ละข้อใช้ข้อมูลจากข้อก่อนหน้า ข้อมูลที่มีอยู่แล้วไม่ต้องเพิ่มซ้ำ',
  steps: [
    { text: 'เพิ่ม **สีของสินค้า** (จำเป็น)' },
    { text: 'เพิ่ม **ขนาดของสินค้า** (จำเป็น)' },
    { text: 'เพิ่ม **วัตถุดิบ** (จำเป็น)' },
    { text: 'ให้ฝ่ายจัดซื้อรับวัตถุดิบเข้าสต็อกด้วย **ใบรับสินค้า** (จำเป็น ถ้าวัตถุดิบไม่พอจะสร้างงานผลิตไม่ได้)' },
    { text: 'เพิ่ม **หน่วยสินค้า** (จำเป็นเมื่อเพิ่มสินค้า)' },
    { text: 'เพิ่ม **ประเภทสินค้า** (จำเป็นเมื่อเพิ่มสินค้า)' },
    { text: 'เพิ่ม **สินค้า** (จำเป็นเมื่อขายหน้าร้านออนไลน์ งานผลิตตามคำสั่งซื้อไม่เลือกสินค้าก็ได้)' },
    { text: 'เพิ่ม **บัญชีรับเงิน** (จำเป็นเมื่อรับเงินโอน ถ้ารับเงินสดอย่างเดียวข้ามได้)' },
  ],
  result: 'พร้อมสร้างงานผลิตงานแรก',
  next: 'job-order-create',
};

export default article;
