import { test } from 'node:test';
import assert from 'node:assert/strict';
import sourceLoader from './load-source.mjs';

const load = sourceLoader();
const lib = load('src/lib/data-request.ts');
const { guestCopySections } = load('src/lib/guest-copy.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));

const DAY = 24 * 60 * 60 * 1000;
const NOON = new Date(2026, 11, 17, 12).getTime();
const due = (days, overdue = false) => plain(lib.dueLabel({ dueAt: new Date(NOON + days * DAY).toISOString(), overdue }, NOON));
const at = (iso, name) => ({ at: iso, by: name ? { employeeId: 'E1', name } : null });
const request = (change) => ({
  dataRequestId: 'D1', kind: 'deletion', status: 'new', member: { email: 'a@b.test', accountDeleted: false }, order: null,
  receivedAt: '2026-12-16T03:00:00Z', firstStepDueAt: '2026-12-17T03:00:00Z', dueAt: '2027-01-15T03:00:00Z', overdue: false,
  created: at('2026-12-16T03:00:00Z', 'สมชาย'), linkSent: null, linkResent: null, linkUsable: false, callback: null,
  dataShown: null, closed: null, ...change,
});
const steps = (change) => plain(lib.dataRequestSteps(request(change))).map(({ state, label }) => `${state} ${label}`);

test('the last week and what is overdue are said in words, not by colour alone', () => {
  assert.deepEqual(due(8), { text: 'เหลือ 8 วัน' });
  assert.deepEqual(due(7), { text: 'เหลือ 7 วัน', tone: 'warning' });
  assert.deepEqual(due(0), { text: 'ครบกำหนดวันนี้', tone: 'warning' });
  assert.deepEqual(due(0, true), { text: 'เกินกำหนดแล้ว', tone: 'danger' });
  assert.deepEqual(due(-3, true), { text: 'เกินกำหนด 3 วัน', tone: 'danger' });
});

test('each view and filter asks the API for its own rows', () => {
  const params = (change) => plain(lib.dataRequestListParams({ view: 'open', status: '', kind: '', subject: '', ...change }, 2, 20));
  assert.deepEqual(params({}), { page: 2, limit: 20, status: 'open' });
  assert.deepEqual(params({ status: 'verified', kind: 'copy', subject: 'guest' }), { page: 2, limit: 20, status: 'verified', kind: 'copy', subject: 'guest' });
  assert.deepEqual(params({ view: 'overdue' }), { page: 2, limit: 20, status: 'open', overdue: 'true' });
  assert.deepEqual(params({ view: 'closed' }), { page: 2, limit: 20, status: 'closed' });
});

test('the steps follow the request, and a closed one shows only what was done', () => {
  assert.deepEqual(steps({}), ['done รับคำขอ', 'now ส่งลิงก์', 'idle ลูกค้ากดลิงก์']);
  assert.deepEqual(steps({ linkSent: at('2026-12-16T04:00:00Z') }), ['done รับคำขอ', 'done ส่งลิงก์', 'now ลูกค้ากดลิงก์']);
  const guest = { member: null, order: { saleOrderCode: 'SO1', customRequestCode: null }, kind: 'copy' };
  assert.deepEqual(steps(guest), ['done รับคำขอ', 'now โทรยืนยันตัวตน', 'idle แจ้งข้อมูล']);
  assert.deepEqual(steps({ closed: { ...at('2026-12-17T03:00:00Z', 'สมชาย'), outcome: 'rejected', reason: 'x' } }), ['done รับคำขอ', 'refused ปฏิเสธ']);
});

test('the reason sent is the chosen one with its detail; the last choice is its detail alone', () => {
  assert.equal(lib.rejectReasonText('ติดต่อลูกค้าไม่ได้', '  '), 'ติดต่อลูกค้าไม่ได้');
  assert.equal(lib.rejectReasonText('ติดต่อลูกค้าไม่ได้', ' โทร 3 ครั้ง '), 'ติดต่อลูกค้าไม่ได้: โทร 3 ครั้ง');
  assert.equal(lib.rejectReasonText(lib.OTHER_REASON, ' ซ้ำ '), 'ซ้ำ');
});

test("every part of a Guest's copy is read out, and an empty part says so", () => {
  const place = { recipientName: 'ผู้รับ', recipientPhone: '0811111111', addressLine1: 'ที่อยู่ใหม่' };
  const before = { recipientName: 'คนเดิม', recipientPhone: '0822222222', addressLine1: 'ที่อยู่เก่า' };
  const when = '2026-12-01T03:00:00Z';
  const copy = {
    issuedAt: when,
    orders: [{
      ...place, saleOrderCode: 'SO1', status: 'paid', fulfillmentMethod: 'delivery', createdAt: when, guestPhone: '0833333333', linkedToAccountAt: '2026-12-05T03:00:00Z',
      subtotal: 100, shippingFee: 50, total: 150, items: [{ productName: 'แก้ว', quantity: 2, unitPrice: 50, lineTotal: 100 }],
      payments: [{ paidFor: 'order', method: 'card', amount: 150, status: 'successful', cardBrand: 'Visa', cardLastDigits: '4242', createdAt: when, paidAt: when }],
      shippingCharges: [{ reason: 'return', amount: 60, status: 'paid', issuedAt: when, paidAt: when, voidedAt: null }],
      pickup: { readyAt: when, dueAt: when, secondAppointmentAt: null, pickedUpAt: when, recipientName: 'คนมารับ' },
      deliveryConversion: { convertedAt: when, previousAddress: { addressLine1: 'ก่อนเปลี่ยนวิธีรับ' } },
      parcels: [{ ...place, carrierName: 'Kerry', trackingNumber: 'T123', status: 'shipped', shippedAt: when, returnedAt: null, items: [], previousAddresses: [{ ...before, changedAt: when }] }],
      returns: [{ reason: 'defective', createdAt: when, items: [{ productName: 'แก้วคืน', quantity: 1 }] }],
    }],
    customRequests: [{
      ...place, requestCode: 'CU1', saleOrderCode: 'SO2', status: 'shipped', buyerName: 'ผู้สั่งคัสตอม', buyerPhone: '0844444444', note: 'หมายเหตุลูกค้า', createdAt: when,
      payments: [{ kind: 'deposit', amount: 500, recordedAt: when }],
      revisions: [{ revision: 1, subtotal: 900, shippingFee: 100, total: 1000, depositRequired: 450, createdAt: when, items: [{ templateName: 'เสื้อ', saleUnit: 'ตัว', quantity: 5, unitPrice: 180, lineTotal: 900, options: [{ group: 'สี', value: 'ดำ' }], layers: [{ kind: 'text', text: 'ข้อความสกรีน' }, { kind: 'image', fileName: 'logo.png' }] }] }],
    }],
    taxInvoiceRequests: [{ buyerName: 'บริษัท ก', buyerAddress: 'ที่อยู่บริษัท', buyerTaxId: '0105500000000', buyerBranchType: 'branch', buyerBranchCode: '00001', createdAt: when }],
    cancellationRequests: [{ requestedBy: 'employee', reason: 'สั่งผิด', status: 'approved', decisionNote: 'ตกลง', createdAt: when, decidedAt: when, refundAccount: { bank: 'กสิกรไทย', lastDigits: '9876' } }],
    refunds: [{ kind: 'order', channel: 'manual_transfer', status: 'confirmed', amount: 150, confirmedAmount: 20, createdAt: when, confirmedAt: when, refundAccount: null }],
  };
  const text = JSON.stringify(guestCopySections(copy));
  for (const word of ['0833333333', 'เพิ่มเข้าบัญชีเมื่อ', '0811111111', 'ที่อยู่ใหม่', 'แก้ว 2 ชิ้น', 'Visa ลงท้าย 4242', '฿60.00', 'คนมารับ', 'ก่อนเปลี่ยนวิธีรับ', 'Kerry T123', 'คนเดิม 0822222222 ที่อยู่เก่า',
    'แก้วคืน', 'CU1', 'ผู้สั่งคัสตอม 0844444444', 'หมายเหตุลูกค้า', '"มัดจำ","value":"฿500.00"', 'สี: ดำ', 'ข้อความสกรีน', 'logo.png', '0105500000000', 'สาขา 00001', 'สั่งผิด', 'ตกลง', 'กสิกรไทย ลงท้าย 9876', 'คำสั่งซื้อ คืนเงินสำเร็จ',
    '"ยอดที่คืนแล้ว","value":"฿20.00"', '"ผู้ขอ","value":"ร้าน"', 'ตัดสินเมื่อ', 'เปลี่ยนเมื่อ', 'ตัวละ ฿180.00', '฿450.00'])
    assert.ok(text.includes(word), word);
  const empty = plain(guestCopySections({ ...copy, customRequests: [], taxInvoiceRequests: [], cancellationRequests: [], refunds: [] }));
  assert.deepEqual(empty.find((section) => section.title === 'ใบกำกับภาษี').groups, []);
});

test("a call to the recipient's number reads out the recipient and the goods only (TASK-0457 Q1)", () => {
  const sections = plain(guestCopySections({
    scope: 'recipient',
    orders: [{ saleOrderCode: 'SO1', fulfillmentMethod: 'delivery', createdAt: '2026-12-01T03:00:00Z', recipientName: 'ผู้รับ', recipientPhone: '0811111111',
      addressLine1: '9 ถนนทดสอบ', items: [{ productName: 'แก้ว', quantity: 2 }] }],
  }));
  assert.deepEqual(sections.map(({ title }) => title), ['ผู้รับและสินค้า']);
  assert.deepEqual(sections[0].groups[0].map(({ label }) => label), ['เลขคำสั่งซื้อ', 'สั่งเมื่อ', 'วิธีรับ', 'ผู้รับ', 'เบอร์ผู้รับ', 'ที่อยู่จัดส่ง', 'สินค้า']);
  assert.equal(sections[0].groups[0].at(-1).value, 'แก้ว 2 ชิ้น');
});
