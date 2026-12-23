'use client';

import { useEffect, useRef, useState } from 'react';
import ColorModel from '@/models/color';
import SizeModel from '@/models/size';
import CustomSelect, { type SelectOption } from '@/components/CustomSelect';
import LoadErrorBanner, { loadErrorText } from '@/components/LoadErrorBanner';
import {
  MATERIAL_FIELDS,
  materialErrors,
  type MaterialField,
  type MaterialFormErrors,
  type MaterialFormValues,
} from '@/lib/material-form';

const colorModel = new ColorModel();
const sizeModel = new SizeModel();

const fieldId = (field: MaterialField) => `material-${field}`;

/** Checks the form; when something is wrong, moves to the first wrong field and returns every message. */
export function checkMaterial(values: MaterialFormValues): MaterialFormErrors | null {
  const errors = materialErrors(values);
  const first = MATERIAL_FIELDS.find((field) => errors[field]);
  if (!first) return null;
  document.getElementById(fieldId(first))?.focus();
  return errors;
}

interface MaterialFieldsProps {
  values: MaterialFormValues;
  errors: MaterialFormErrors;
  onChange: (values: MaterialFormValues, errors: MaterialFormErrors) => void;
  disabled: boolean;
}

/** The fields of the add and edit forms; mounted only while the form is open. */
export default function MaterialFields({ values, errors, onChange, disabled }: MaterialFieldsProps) {
  const [colors, setColors] = useState<SelectOption[]>([]);
  const [sizes, setSizes] = useState<SelectOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<{ text: string; field: MaterialField } | null>(null);
  // Counts the retries; `field` is the first list the last attempt left out.
  const [attempt, setAttempt] = useState<{ count: number; field: MaterialField | null }>({ count: 0, field: null });
  const bannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let current = true;
    void (async () => {
      const [color, size] = await Promise.allSettled([colorModel.getAllColors(), sizeModel.getAllSizes()]);
      if (!current) return;
      if (color.status === 'fulfilled')
        setColors(color.value.data.map((c) => ({ value: c.color_id, label: c.color_name, color: c.color_hex })));
      if (size.status === 'fulfilled')
        setSizes(size.value.data.map((s) => ({ value: s.size_id, label: s.size_name })));
      const failed: string[] = [];
      if (color.status === 'rejected') failed.push('สี');
      if (size.status === 'rejected') failed.push('ขนาด');
      const reason = [color, size].find((result) => result.status === 'rejected') as PromiseRejectedResult | undefined;
      // The retry button leaves with its message; whoever is still on it goes to the list it filled.
      const onRetry = bannerRef.current?.contains(document.activeElement);
      setLoadError(
        reason
          ? { text: loadErrorText(failed.join('และ'), reason.reason), field: color.status === 'rejected' ? 'colorId' : 'sizeId' }
          : null,
      );
      setLoading(false);
      if (!reason && onRetry && attempt.field) document.getElementById(fieldId(attempt.field))?.focus();
    })();
    return () => {
      current = false;
    };
  }, [attempt]);

  const set = <F extends MaterialField>(field: F, value: MaterialFormValues[F]) =>
    onChange({ ...values, [field]: value }, { ...errors, [field]: undefined });

  const aria = (field: MaterialField) => ({
    id: fieldId(field),
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `${fieldId(field)}-error` : undefined,
  });

  const message = (field: MaterialField) =>
    errors[field] && (
      <p id={`${fieldId(field)}-error`} role="alert" className="ka-error">
        {errors[field]}
      </p>
    );

  const label = (field: MaterialField, text: string) => (
    <label htmlFor={fieldId(field)} className="ka-label">
      {text}{' '}
      <span className="ka-req" aria-hidden="true">
        *
      </span>
    </label>
  );

  return (
    <>
      <div className="ka-field">
        {label('name', 'ชื่อวัตถุดิบ')}
        <input
          {...aria('name')}
          type="text"
          value={values.name}
          onChange={(e) => set('name', e.target.value)}
          className="ka-input"
          placeholder="กรอกชื่อวัตถุดิบ"
          aria-required="true"
          disabled={disabled}
        />
        {message('name')}
      </div>

      <div className="ka-field">
        {label('description', 'รายละเอียดวัตถุดิบ')}
        <textarea
          {...aria('description')}
          rows={5}
          value={values.description}
          onChange={(e) => set('description', e.target.value)}
          className="ka-textarea resize-none"
          placeholder="กรอกรายละเอียดวัตถุดิบ"
          aria-required="true"
          disabled={disabled}
        />
        {message('description')}
      </div>

      <div className="ka-field">
        {label('price', 'ราคา')}
        <input
          {...aria('price')}
          type="number"
          min="0"
          step="0.01"
          value={values.price}
          onChange={(e) => set('price', e.target.value)}
          className="ka-input"
          placeholder="0.00"
          aria-required="true"
          disabled={disabled}
        />
        {message('price')}
      </div>

      {loadError && (
        <div ref={bannerRef}>
          <LoadErrorBanner
            message={loadError.text}
            onRetry={() => {
              setLoading(true);
              setAttempt(({ count }) => ({ count: count + 1, field: loadError.field }));
            }}
          />
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <div className="ka-field">
          <CustomSelect
            {...aria('colorId')}
            label="สี"
            required
            value={values.colorId}
            onChange={(value) => set('colorId', Number(value))}
            options={colors}
            placeholder={loading ? 'กำลังโหลด...' : 'เลือกสี'}
            showColor
            disabled={disabled}
          />
          {message('colorId')}
        </div>

        <div className="ka-field">
          <CustomSelect
            {...aria('sizeId')}
            label="ขนาด"
            required
            value={values.sizeId}
            onChange={(value) => set('sizeId', Number(value))}
            options={sizes}
            placeholder={loading ? 'กำลังโหลด...' : 'เลือกขนาด'}
            disabled={disabled}
          />
          {message('sizeId')}
        </div>
      </div>
    </>
  );
}
