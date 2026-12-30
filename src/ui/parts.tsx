import type { ReactNode } from 'react';
import { PROC_LABEL, TYPE_LABEL } from '../domain/format';
import type { Item, ItemType } from '../domain/types';
import { useStore } from '../state/store';

const ICONS: Record<string, string> = {
  play: 'M5 3.5v9l7.5-4.5z',
  pause: 'M4.5 3.5h2.5v9H4.5zM9 3.5h2.5v9H9z',
  next: 'M4 3.5v9l6-4.5zM11 3.5h1.5v9H11z',
  prev: 'M12 3.5v9L6 8zM3.5 3.5H5v9H3.5z',
  reset: 'M8 3a5 5 0 1 0 4.9 6h-1.6A3.5 3.5 0 1 1 8 4.5c.9 0 1.7.4 2.3 1L8.5 7.3H13V2.8l-1.6 1.6A5 5 0 0 0 8 3z',
  search: 'M7 2.5a4.5 4.5 0 1 0 2.7 8.1l3 3 1-1-3-3A4.5 4.5 0 0 0 7 2.5zm0 1.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z',
  sun: 'M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM7.3 1h1.4v2.2H7.3zM7.3 12.8h1.4V15H7.3zM1 7.3h2.2v1.4H1zM12.8 7.3H15v1.4h-2.2zM3 4l1-1 1.6 1.6-1 1zM10.4 11.4l1-1L13 12l-1 1zM3 12l1.6-1.6 1 1L4 13zM10.4 4.6 12 3l1 1-1.6 1.6z',
  moon: 'M9.5 2A6 6 0 1 0 14 10.5 5 5 0 0 1 9.5 2z',
  right: 'M6 3.5 10.5 8 6 12.5 5 11.5 8.5 8 5 4.5z',
  left: 'M10 3.5 5.5 8l4.5 4.5 1-1L7.5 8 11 4.5z',
  down: 'M3.5 6 8 10.5 12.5 6l-1-1L8 8.5 4.5 5z',
  up: 'M3.5 10 8 5.5l4.5 4.5-1 1L8 7.5 4.5 11z',
  folder: 'M1.5 3.5h4.3l1.4 1.5h7.3v8.5h-13zM3 6.5V12h10V6.5z',
  cloud: 'M4.6 12.5a3.1 3.1 0 0 1-.5-6.2 4.1 4.1 0 0 1 7.9.9 2.7 2.7 0 0 1-.4 5.3zm0-1.5h7a1.2 1.2 0 0 0 0-2.4h-1v-.7a2.6 2.6 0 0 0-5.2-.3l-.1.6h-.7a1.6 1.6 0 0 0 0 2.8z',
  download: 'M7.25 2h1.5v6.2l2.2-2.2 1.05 1.05L8 11.1 3.95 7.05 5 6l2.25 2.2zM3 12.5h10V14H3z',
  upload: 'M7.25 11.1h1.5V4.9l2.2 2.2L12 6.05 8 2 3.95 6.05 5 7.1l2.25-2.2zM3 12.5h10V14H3z',
  copy: 'M5 2h8.5v9H12V3.5H5zM2.5 4.5H11V14H2.5zM4 6v6.5h5.5V6z',
  trash: 'M6 2h4l.6 1.5H14V5H2V3.5h3.4zM3.5 6H5l.5 6.5h5L11 6h1.5l-.6 8H4.1z',
  plus: 'M7.25 3h1.5v4.25H13v1.5H8.75V13h-1.5V8.75H3v-1.5h4.25z',
  minus: 'M3 7.25h10v1.5H3z',
  close: 'M4.1 3 8 6.9 11.9 3l1.1 1.1L9.1 8l3.9 3.9-1.1 1.1L8 9.1 4.1 13 3 11.9 6.9 8 3 4.1z',
  fit: 'M2.5 2.5H6V4H4v2H2.5zM10 2.5h3.5V6H12V4h-2zM2.5 10H4v2h2v1.5H2.5zM12 10h1.5v3.5H10V12h2z',
  warn: 'M8 1.8 15 14H1zM7.3 6v4h1.4V6zM7.3 11v1.4h1.4V11z',
  check: 'M6.4 11.6 2.8 8l1-1 2.6 2.5 5.8-5.8 1 1z',
  book: 'M3 2.5h7.5A2.5 2.5 0 0 1 13 5v8.5H5.5A2.5 2.5 0 0 1 3 11zm1.5 1.5v6.2c.3-.1.6-.2 1-.2h6V5a1 1 0 0 0-1-1zm1 7.5a1 1 0 0 0 0 .5h6v-.5z',
  edit: 'M11.2 2.3 13.7 4.8 6 12.5 3 13l.5-3zM10.2 4.3 4.9 9.6l-.2 1.6 1.6-.2 5.3-5.3z',
};

export function Icon({ name, size = 14 }: { name: keyof typeof ICONS | string; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      <path d={ICONS[name] ?? ''} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}

const GLYPH: Record<ItemType, ReactNode> = {
  FG: <path d="M8 1.8 13.5 5v6L8 14.2 2.5 11V5zM8 8 2.9 5.1M8 8l5.1-2.9M8 8v6" />,
  SEMI: <path d="M8 2 13.2 5v6L8 14 2.8 11V5zM8 5.6A2.4 2.4 0 1 0 8 10.4 2.4 2.4 0 0 0 8 5.6z" />,
  RAW: <path d="M2.5 11.5h11v2h-11zM4 8h8v2H4zM5.5 4.5h5v2h-5z" />,
  PART: <path d="M8 2.5A5.5 5.5 0 1 0 8 13.5 5.5 5.5 0 0 0 8 2.5zM8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z" />,
  PHANTOM: <path d="M3 3h10v10H3z" strokeDasharray="2.2 1.8" />,
  CONSUMABLE: <path d="M8 2.2C8 2.2 4 6.6 4 9.6a4 4 0 0 0 8 0c0-3-4-7.4-4-7.4z" />,
  PACKAGING: <path d="M2.5 5 8 2.5 13.5 5v6.5L8 14l-5.5-2.5zM2.5 5 8 7.5 13.5 5M8 7.5V14M5.2 3.8l5.6 2.5" />,
  BYPRODUCT: <path d="M3 13V8.5C3 6 5 5 8 5h4.5M10 2.5 12.5 5 10 7.5M3 13h10" />,
};

export function Glyph({ type, size = 16 }: { type: ItemType; size?: number }) {
  return (
    <svg className="glyph" width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
      {GLYPH[type]}
    </svg>
  );
}

/** 품목 유형 표시: 색 + 도형 + 글자를 함께 써서 색만으로 구분하지 않는다 */
export function TypeTile({ type, size = 26 }: { type: ItemType; size?: number }) {
  return (
    <span className={`tile t-${type}`} style={{ width: size, height: size }} title={TYPE_LABEL[type]}>
      <Glyph type={type} size={Math.round(size * 0.6)} />
    </span>
  );
}

export function TypeBadge({ item }: { item: Item }) {
  const show = useStore((s) => s.showConcept);
  return (
    <span className="badges">
      <button className={`badge t-${item.type}`} onClick={() => show(`type.${item.type}`)} title="유형 설명 보기">
        <Glyph type={item.type} size={11} />
        {TYPE_LABEL[item.type]}
      </button>
      {item.procurement !== 'NONE' && (
        <button className="badge plain" onClick={() => show(`proc.${item.procurement}`)} title="조달 방식 설명 보기">
          {PROC_LABEL[item.procurement]}
        </button>
      )}
    </span>
  );
}

export interface SegOption<T extends string> {
  value: T;
  label: string;
  disabled?: boolean;
  title?: string;
}

export function Seg<T extends string>({ value, options, onChange, label, size }: {
  value: T;
  options: SegOption<T>[];
  onChange: (v: T) => void;
  label?: string;
  size?: 'sm';
}) {
  return (
    <div className={`seg${size ? ` seg-${size}` : ''}`} role="tablist" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} role="tab" aria-selected={o.value === value} className={o.value === value ? 'on' : ''} disabled={o.disabled} title={o.title} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Check({ checked, onChange, children, title }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; title?: string }) {
  return (
    <label className="check" title={title}>
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{children}</span>
    </label>
  );
}

/** 용어 링크: 누르면 우측 패널에 개념 설명을 띄운다 */
export function TermLink({ k, children }: { k: string; children: ReactNode }) {
  const show = useStore((s) => s.showConcept);
  return (
    <button className="term" onClick={() => show(k)}>
      {children}
    </button>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}

export function Kv({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="kv">
      {rows.map(([k, v], i) => (
        <div key={i}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
