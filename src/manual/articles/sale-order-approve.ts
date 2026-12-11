import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'sale-order-approve',
  title: 'อนุมัติและตัดสต็อก',
  page: 'sale-orders',
  kind: 'task',
  requires: [
    { text: 'ใบสั่งขายที่ยังรออนุมัติ', article: 'sale-order-create' },
  ],
  steps: [
    { text: 'ที่หน้าใบสั่งขาย เปิดใบที่ต้องการอนุมัติ' },
    { text: 'ตรวจรายการสินค้า ราคา และยอดสุทธิ' },
    { text: 'คลิก **อนุมัติ**' },
    {
      text: 'คลิก **อนุมัติใบสั่งขาย** ถ้าใบนี้ขายจากสต็อก ปุ่มจะเขียนว่า **อนุมัติและตัดสต็อก**',
      image: { src: '/manual/sale-order-approve-1.png', alt: 'หน้าต่างยืนยันอนุมัติใบสั่งขาย', width: 660, height: 432 },
    },
  ],
  result: 'ใบสั่งขายเป็น **อนุมัติแล้ว** และรับชำระได้ ใบที่ขายจากสินค้าพร้อมขายไม่ตัดจำนวนเพิ่ม เพราะออกจากสินค้าพร้อมขายตั้งแต่ตอนบันทึก ใบที่ขายจากสต็อกจะตัดสต็อกตามจำนวนที่จองไว้',
  problems: [
    { message: 'อนุมัติแล้วพบว่าข้อมูลผิด', fix: 'ใบที่อนุมัติแล้วแก้ไขหรือยกเลิกไม่ได้ ตรวจให้ครบก่อนอนุมัติ' },
  ],
  next: 'receive-payment',
};

export default article;
