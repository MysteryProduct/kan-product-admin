import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'unit-create',
  title: 'เพิ่มหน่วยสินค้า',
  page: 'product-unit',
  kind: 'task',
  steps: [
    { text: 'ที่หน้าหน่วยสินค้า คลิก **เพิ่มข้อมูล**' },
    { text: 'กรอก **ชื่อหน่วยสินค้า** เช่น ใบ หรือ ชิ้น' },
    {
      text: 'คลิก **บันทึก**',
      image: { src: '/manual/unit-create-1.png', alt: 'หน้าต่างเพิ่มหน่วยสินค้าที่กรอกครบแล้ว', width: 864, height: 405 },
    },
  ],
  result: 'เลือกหน่วยนี้ได้ตอนเพิ่มสินค้า',
  problems: [
    { message: 'กรุณากรอกชื่อหน่วยสินค้า', fix: 'กรอกชื่อหน่วยสินค้า แล้วบันทึกอีกครั้ง' },
  ],
};

export default article;
