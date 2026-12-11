import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'color-create',
  title: 'เพิ่มสี',
  page: 'colors',
  kind: 'task',
  steps: [
    { text: 'ที่หน้าสีของสินค้า คลิก **เพิ่มข้อมูล**' },
    { text: 'กรอก **ชื่อสี**' },
    { text: 'กรอก **รหัสสี (HEX)** เช่น #FF0000 คือสีแดง' },
    {
      text: 'คลิก **บันทึกข้อมูล**',
      image: { src: '/manual/color-create-1.png', alt: 'หน้าต่างเพิ่มสีใหม่ที่กรอกครบแล้ว', width: 864, height: 785 },
    },
  ],
  result: 'เลือกสีนี้ได้ในสินค้า วัตถุดิบ และงานผลิต',
  problems: [
    { message: 'กรุณากรอกชื่อสี', fix: 'กรอกชื่อสี แล้วบันทึกอีกครั้ง' },
    { message: 'รูปแบบรหัสสี HEX ไม่ถูกต้อง', fix: 'ใช้เครื่องหมาย # ตามด้วยตัวเลขหรือตัวอักษร A ถึง F รวม 6 ตัว เช่น #FFFFFF' },
  ],
};

export default article;
