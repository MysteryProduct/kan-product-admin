import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'sale-order-edit',
  title: 'แก้ไขใบสั่งขาย',
  page: 'sale-orders',
  kind: 'task',
  requires: [
    { text: 'ใบสั่งขายที่ยังรออนุมัติ', article: 'sale-order-create' },
  ],
  steps: [
    { text: 'ที่หน้าใบสั่งขาย เปิดใบที่ต้องการแก้' },
    {
      text: 'คลิก **แก้ไข**',
      image: { src: '/manual/sale-order-detail-1.png', alt: 'ใบสั่งขายที่รออนุมัติ มีปุ่มแก้ไขอยู่มุมขวาบน', width: 1725, height: 630 },
    },
    { text: 'แก้ข้อมูลหรือจำนวนสินค้า' },
    { text: 'คลิก **บันทึกการแก้ไข**' },
  ],
  result: 'ใบสั่งขายเปลี่ยนตามที่แก้ ถ้าแก้จำนวน ระบบปรับสินค้าพร้อมขายให้ตรงกันเอง',
  problems: [
    { message: 'ไม่มีปุ่มแก้ไข', fix: 'ใบที่อนุมัติหรือยกเลิกแล้ว และใบจากหน้าร้านออนไลน์ แก้ไขไม่ได้' },
    { message: 'เกินจำนวนพร้อมขาย', fix: 'ลดจำนวนให้ไม่เกินจำนวนพร้อมขายที่แสดงใต้ชื่อสินค้า' },
  ],
  next: 'sale-order-approve',
};

export default article;
