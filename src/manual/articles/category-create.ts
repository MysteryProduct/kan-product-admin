import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'category-create',
  title: 'เพิ่มประเภทสินค้า',
  page: 'categories',
  kind: 'task',
  steps: [
    { text: 'ที่หน้าประเภทสินค้า คลิก **เพิ่มข้อมูล**' },
    { text: 'กรอก **ชื่อประเภทสินค้า**' },
    { text: 'ที่ **Size ที่เชื่อมโยง** เลือกทุกขนาดที่ประเภทนี้ใช้ ถ้าไม่เลือกเลย จะใช้ได้ทุกขนาด' },
    {
      text: 'คลิก **บันทึก**',
      image: { src: '/manual/category-create-1.png', alt: 'หน้าต่างเพิ่มประเภทสินค้าที่กรอกครบแล้ว', width: 1152, height: 543 },
    },
  ],
  result: 'เลือกประเภทนี้ได้ตอนเพิ่มสินค้า',
  problems: [
    { message: 'กรุณากรอกชื่อประเภทสินค้า', fix: 'กรอกชื่อประเภทสินค้า แล้วบันทึกอีกครั้ง' },
  ],
};

export default article;
