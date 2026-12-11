import type { ManualArticle } from '../types';

const article: ManualArticle = {
  id: 'receipt-print',
  title: 'พิมพ์ใบเสร็จรับเงิน',
  page: 'payment-receipts',
  kind: 'task',
  requires: [
    { text: 'ใบเสร็จที่ออกแล้ว', article: 'receive-payment' },
  ],
  steps: [
    { text: 'ที่หน้าใบเสร็จรับเงิน เปิดใบที่ต้องการพิมพ์' },
    {
      text: 'คลิก **พิมพ์ / PDF**',
      image: { src: '/manual/receipt-print-1.png', alt: 'หน้าใบเสร็จรับเงิน มีปุ่มพิมพ์ / PDF อยู่มุมขวาบน', width: 1734, height: 420 },
    },
    { text: 'ในหน้าต่างพิมพ์ เลือกเครื่องพิมพ์ หรือเลือกบันทึกเป็น PDF' },
    { text: 'ยืนยันในหน้าต่างพิมพ์' },
  ],
  result: 'ได้ใบเสร็จเป็นกระดาษหรือไฟล์ PDF',
};

export default article;
