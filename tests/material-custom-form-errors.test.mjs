import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AxiosError } from 'axios';
import sourceLoader from './load-source.mjs';

const same = (actual, expected) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);
const focused = [];
const load = sourceLoader({}, { document: { getElementById: (id) => ({ focus: () => focused.push(id) }) } });
const { EMPTY_MATERIAL, materialErrors, materialPayload } = load('src/lib/material-form.ts');
const { typeFormErrors, templateFormErrors, duplicateCodeMessage } = load('src/lib/custom-catalog-form.ts');
const GOOD = { name: ' แก้ว ', description: ' แก้วเปล่า ', price: '45.50', colorId: 2, sizeId: 9 };

test('material: an empty form names every wrong field at once', () => {
  same(materialErrors(EMPTY_MATERIAL), {
    name: 'กรุณากรอกชื่อวัตถุดิบ',
    description: 'กรุณากรอกรายละเอียดวัตถุดิบ',
    price: 'กรุณากรอกราคา',
    colorId: 'กรุณาเลือกสี',
    sizeId: 'กรุณาเลือกขนาด',
  });
  same(Object.keys(materialErrors({ ...GOOD, name: '  ', sizeId: 0 })), ['name', 'sizeId']);
});

test('material: the price stays inside what numeric(10,2) keeps, and an empty one is not 0', () => {
  const price = (text) => materialErrors({ ...GOOD, price: text }).price;
  for (const text of ['0', '0.01', '1.10', '45.00', '1005.15', '99999999.99']) assert.equal(price(text), undefined, text);
  assert.equal(price(''), 'กรุณากรอกราคา');
  assert.equal(price('-1'), 'ราคาต้องไม่ติดลบ');
  assert.equal(price('0.001'), 'ราคาใส่ทศนิยมได้ไม่เกิน 2 ตำแหน่ง');
  assert.equal(price('100000000'), 'ราคาต้องไม่เกิน 99,999,999.99 บาท');
});

test('material: a correct form sends the same body as before', () => {
  same(materialPayload(GOOD), {
    material_name: 'แก้ว',
    material_description: 'แก้วเปล่า',
    material_price: 45.5,
    size_id: 9,
    color_id: 2,
  });
  assert.equal(materialPayload({ ...GOOD, price: '0' }).material_price, 0);
});

test('material: the check moves to the first wrong field, in the order of the form', () => {
  const { checkMaterial } = load('src/app/admin/materials/components/material-fields.tsx');
  focused.length = 0;
  assert.equal(checkMaterial(GOOD), null);
  same(focused, []);
  checkMaterial({ ...GOOD, sizeId: 0, price: '' });
  same(focused, ['material-price']);
});

test('material: each wrong field is tied to its own words', () => {
  const { default: MaterialFields } = load('src/app/admin/materials/components/material-fields.tsx');
  const render = (errors) =>
    renderToStaticMarkup(createElement(MaterialFields, { values: EMPTY_MATERIAL, errors, onChange() {}, disabled: false }));
  const html = render(materialErrors(EMPTY_MATERIAL));
  for (const field of ['name', 'description', 'price', 'colorId', 'sizeId']) {
    const control = new RegExp(`<(?:input|textarea|button)[^>]*id="material-${field}"[^>]*>`).exec(html)?.[0] ?? '';
    assert.match(control, /aria-invalid="true"/, field);
    assert.match(control, new RegExp(`aria-describedby="material-${field}-error"`), field);
    assert.match(html, new RegExp(`id="material-${field}-error" role="alert"`), field);
    assert.match(html, new RegExp(`<label[^>]*for="material-${field}"`), field);
  }
  assert.doesNotMatch(render({}), /aria-invalid|ka-error/);
});

test('product type: every wrong field, and the limits of the API', () => {
  same(typeFormErrors({ code: '', name: ' ', unit: '' }), {
    code: 'กรุณากรอกรหัสประเภทงาน',
    name: 'กรุณากรอกชื่อประเภทงาน',
    unit: 'กรุณากรอกหน่วยที่ขาย',
  });
  const good = { code: 'mug-1', name: 'แก้ว', unit: 'ชิ้น' };
  same(typeFormErrors(good), {});
  same(typeFormErrors({ code: 'a'.repeat(40), name: 'ก'.repeat(100), unit: 'ก'.repeat(30) }), {});
  same(Object.keys(typeFormErrors({ code: 'a'.repeat(41), name: 'ก'.repeat(101), unit: 'ก'.repeat(31) })), ['code', 'name', 'unit']);
  for (const code of ['-a', 'MUG', 'a b', 'แก้ว']) assert.match(typeFormErrors({ ...good, code }).code, /^ใช้ a-z 0-9/, code);
});

test('custom template: every wrong field, and the limits of the API', () => {
  same(templateFormErrors({ code: '', name: '', typeId: '' }), {
    code: 'กรุณากรอกรหัสแบบสินค้า',
    name: 'กรุณากรอกชื่อแบบสินค้า',
    typeId: 'กรุณาเลือกประเภทงาน',
  });
  same(templateFormErrors({ code: 'A'.repeat(40), name: 'ก'.repeat(150), typeId: 'x' }), {});
  same(templateFormErrors({ code: 'AB', name: 'ก', typeId: 'x' }), {});
  same(Object.keys(templateFormErrors({ code: 'A'.repeat(41), name: 'ก'.repeat(151), typeId: 'x' })), ['code', 'name']);
  assert.match(templateFormErrors({ code: 'A', name: 'ก', typeId: 'x' }).code, /2–40/);
});

test('only a taken code goes under the code field; a locked row and a refusal do not', () => {
  const answer = (status, message) => new AxiosError('x', 'E', {}, {}, { status, data: { message } });
  assert.equal(duplicateCodeMessage(answer(409, 'รหัสประเภทงานนี้ถูกใช้แล้ว')), 'รหัสประเภทงานนี้ถูกใช้แล้ว');
  assert.equal(duplicateCodeMessage(answer(409, 'รหัสแบบสินค้านี้ถูกใช้แล้ว')), 'รหัสแบบสินค้านี้ถูกใช้แล้ว');
  assert.equal(duplicateCodeMessage(answer(409, 'มีผู้ใช้อื่นกำลังแก้ไขข้อมูลนี้อยู่')), null);
  assert.equal(duplicateCodeMessage(answer(400, 'รหัสแบบสินค้านี้ถูกใช้แล้ว')), null);
  assert.equal(duplicateCodeMessage(new Error('x')), null);
});
