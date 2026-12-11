import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'material-create',
  title: 'เพิ่มวัตถุดิบ',
  page: 'materials',
  kind: 'task',
  requires: [
    { text: 'สี', article: 'color-create' },
    { text: 'ขนาด', article: 'size-create' },
  ],
  steps: [
    { text: 'ที่หน้าวัตถุดิบ คลิก **เพิ่มข้อมูล**' },
    { text: 'กรอก **ชื่อวัตถุดิบ**' },
    { text: 'กรอก **รายละเอียดวัตถุดิบ**' },
    { text: 'กรอก **ราคา**' },
    { text: 'เลือก **สี**' },
    { text: 'เลือก **ขนาด**' },
    {
      text: 'คลิก **บันทึก**',
      image: { src: '/manual/material-create-1.png', alt: 'หน้าต่างเพิ่มวัตถุดิบที่กรอกครบแล้ว', width: 1152, height: 954 },
    },
  ],
  result: 'วัตถุดิบอยู่ในรายการ แต่ยังไม่มีของในสต็อกจนกว่าฝ่ายจัดซื้อจะรับของเข้าด้วยใบรับสินค้า',
  problems: [
    { message: 'กรุณากรอกชื่อวัตถุดิบ', fix: 'กรอกชื่อวัตถุดิบ แล้วบันทึกอีกครั้ง' },
    { message: 'กรุณาเลือกสี', fix: 'เลือกสี ถ้าไม่มีสีที่ต้องการให้เพิ่มสีก่อน' },
    { message: 'กรุณาเลือกขนาด', fix: 'เลือกขนาด ถ้าไม่มีขนาดที่ต้องการให้เพิ่มขนาดก่อน' },
  ],
};

export default article;
