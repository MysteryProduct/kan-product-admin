import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'bank-account-create',
  title: 'เพิ่มบัญชีรับเงิน',
  page: 'bank-account',
  kind: 'task',
  steps: [
    { text: 'ที่หน้าบัญชีรับเงิน คลิก **เพิ่มบัญชีรับเงิน**' },
    { text: 'กรอก **เลขที่บัญชี**' },
    { text: 'กรอก **ชื่อบัญชี**' },
    { text: 'เลือก **ธนาคาร**' },
    { text: 'กรอก **สาขา** (ไม่บังคับ)' },
    { text: 'ตรวจเลขที่บัญชีให้ถูกต้อง' },
    {
      text: 'คลิก **บันทึก**',
      image: { src: '/manual/bank-account-create-1.png', alt: 'หน้าต่างเพิ่มบัญชีรับเงินที่กรอกข้อมูลตัวอย่าง', width: 1152, height: 495 },
    },
  ],
  result: 'เลือกบัญชีนี้ได้ตอนบันทึกใบเสร็จรับเงิน',
  problems: [
    { message: 'กรุณากรอกเลขที่บัญชี', fix: 'กรอกเลขที่บัญชี แล้วบันทึกอีกครั้ง' },
    { message: 'กรุณากรอกชื่อบัญชี', fix: 'กรอกชื่อบัญชี แล้วบันทึกอีกครั้ง' },
    { message: 'กรุณาเลือกธนาคาร', fix: 'เลือกธนาคาร แล้วบันทึกอีกครั้ง' },
  ],
};

export default article;
