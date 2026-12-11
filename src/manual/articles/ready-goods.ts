import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'ready-goods',
  title: 'สินค้าพร้อมขายมาจากไหน',
  page: 'sale-orders',
  alsoOn: ['job-orders'],
  kind: 'knowledge',
  intro: 'สินค้าพร้อมขาย คือของที่ผลิตเสร็จและยังไม่ถูกขาย ระบบนับให้เอง ไม่ต้องปรับจำนวนด้วยมือ',
  steps: [
    {
      text: 'ของเข้ามาเมื่อปิดงานผลิตแบบ **ตามคำสั่งซื้อ** จำนวนที่ได้คือจำนวนที่ผลิตได้จริง หักจำนวนที่เสียหาย',
      image: { src: '/manual/ready-goods-1.png', alt: 'รายการสินค้าพร้อมขายที่หน้าใบสั่งขาย', width: 686, height: 399 },
    },
    { text: 'ของออกไปเมื่อบันทึกใบสั่งขาย ตามจำนวนที่ขาย' },
    { text: 'ถ้าแก้จำนวนก่อนอนุมัติ ระบบปรับสินค้าพร้อมขายให้ตรงกัน' },
    { text: 'ถ้ายกเลิกหรือลบใบก่อนอนุมัติ ของจะกลับมาที่สินค้าพร้อมขาย' },
    { text: 'งานแบบ **ขายบน Website** และ **สินค้า Custom** ไม่เข้าสินค้าพร้อมขาย' },
  ],
  next: 'sale-order-create',
};

export default article;
