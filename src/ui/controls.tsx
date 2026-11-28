import type { ReactNode } from 'react';
import { colorInputValue } from '../utils/color';

export function Slider({ label, value, min, max, step, onChange, format = (v: number) => v.toFixed(2), reset, help }: {
  label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void;
  format?: (v: number) => string; reset?: number; help?: string;
}) {
  return (
    <div className="param" title={help ?? (reset !== undefined ? 'Double-click to reset' : undefined)}>
      <label>{label}<span className="value">{format(value)}</span></label>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => reset !== undefined && onChange(reset)} />
    </div>
  );
}

export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const px = (v: number) => `${Math.round(v)}px`;

export function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="param inline">
      <label>{label}</label>
      <input className="swatch" type="color" value={colorInputValue(value)} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="param inline" style={{ cursor: 'pointer' }}>
      <span style={{ fontSize: 12, color: 'var(--text-2)' }}>{label}</span>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} style={{ accentColor: 'var(--accent)' }} />
    </label>
  );
}

export function Chips<T extends string>({ label, value, options, onChange, columns = 3 }: {
  label?: string; value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void; columns?: number;
}) {
  return (
    <div className="field">
      {label && <span className="label">{label}</span>}
      <div className="chip-grid" style={{ gridTemplateColumns: `repeat(${columns}, 1fr)` }}>
        {options.map((o) => <button key={o.value} className={`chip${o.value === value ? ' on' : ''}`} onClick={() => onChange(o.value)}>{o.label}</button>)}
      </div>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <div className="section-title">{title}</div>
      {children}
    </>
  );
}
