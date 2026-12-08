'use client';

import { useId } from 'react';
import DateField from '@/components/DateField';
import { MAX_DAYS, PRESETS, datesProblem, type PeriodPreset } from '@/components/dashboard/salesPeriod';

interface SalesRangeProps {
  preset: PeriodPreset;
  custom: { from: string; to: string };
  /** The newest day that can be picked: today. */
  max: string;
  onPreset: (preset: PeriodPreset) => void;
  onCustom: (custom: { from: string; to: string }) => void;
}

/**
 * The one period control of the page: everything below it follows it. "กำหนดเอง" shows two date
 * fields and says in words why a pair of days cannot be used, instead of silently doing nothing.
 */
export default function SalesRange({ preset, custom, max, onPreset, onCustom }: SalesRangeProps) {
  const problemId = useId();
  const problem = preset === 'custom' ? datesProblem(custom.from, custom.to) : null;

  return (
    <div className="ka-range">
      <div className="ka-seg" role="group" aria-label="ช่วงเวลา">
        {PRESETS.map((item) => (
          <button key={item.key} type="button" aria-pressed={preset === item.key} onClick={() => onPreset(item.key)}>
            {item.label}
          </button>
        ))}
      </div>
      {preset === 'custom' && (
        <div className="ka-range__custom">
          <label className="ka-field">
            <span className="ka-label">ตั้งแต่วันที่</span>
            <DateField
              label="ตั้งแต่วันที่"
              value={custom.from}
              max={max}
              presets={[]}
              aria-describedby={problem ? problemId : undefined}
              aria-invalid={problem ? true : undefined}
              onChange={(value) => onCustom({ ...custom, from: value })}
            />
          </label>
          <label className="ka-field">
            <span className="ka-label">ถึงวันที่</span>
            <DateField
              label="ถึงวันที่"
              value={custom.to}
              max={max}
              presets={[]}
              aria-describedby={problem ? problemId : undefined}
              aria-invalid={problem ? true : undefined}
              onChange={(value) => onCustom({ ...custom, to: value })}
            />
          </label>
          <p id={problemId} className={problem ? 'ka-error' : 'ka-help'} role={problem ? 'alert' : undefined}>
            {problem ?? `เลือกได้ไม่เกิน ${MAX_DAYS} วัน`}
          </p>
        </div>
      )}
    </div>
  );
}
