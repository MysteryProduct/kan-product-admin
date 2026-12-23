import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'sale-order-cancel',
  title: 'ยกเลิกเอกสาร',
  page: 'sale-orders',
  kind: 'task',
  requires: [
    { text: 'ใบสั่งขายที่ยังรออนุมัติ', article: 'sale-order-create' },
  ],
  steps: [
    { text: 'ที่หน้าใบสั่งขาย เปิดใบที่ต้องการยกเลิก' },
    { text: 'คลิกปุ่ม **⋯** ที่มุมขวาบน' },
    {
      text: 'เลือก **ยกเลิกเอกสาร**',
      image: { src: '/manual/sale-order-cancel-1.png', alt: 'เมนูเพิ่มเติมของใบสั่งขาย มียกเลิกเอกสารและลบ', width: 924, height: 450 },
    },
    { text: 'กรอก **เหตุผล**' },
    {
      text: 'คลิก **ยืนยันยกเลิก**',
      image: { src: '/manual/sale-order-cancel-2.png', alt: 'หน้าต่างยกเลิกใบสั่งขาย กรอกเหตุผลแล้ว', width: 660, height: 563 },
    },
  ],
  result: 'ใบสั่งขายเป็น **ยกเลิก** และสินค้ากลับไปที่สินค้าพร้อมขาย',
  problems: [
    { message: 'ไม่มีเมนูยกเลิกเอกสาร', fix: 'ใบที่อนุมัติแล้วยกเลิกที่นี่ไม่ได้ ส่วนใบจากหน้าร้านออนไลน์ยกเลิกเมื่อลูกค้าขอ โดยพิจารณาคำขอที่หน้าจัดส่งพัสดุ ถ้าเป็นงาน Custom ดูหัวข้อ พิจารณาคำขอยกเลิกงาน Custom' },
    { message: 'ยกเลิกได้เฉพาะใบขายก่อนอนุมัติ', fix: 'มีคนอนุมัติใบนี้ไปก่อนแล้ว เปิดใบนี้อีกครั้งเพื่อดูสถานะล่าสุด' },
  ],
};

export default article;
