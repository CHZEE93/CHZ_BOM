import type { ItemType, MvType, Procurement } from './types';

/** 수량 표기: 불필요한 소수 자리는 버린다 */
export function fmt(n: number, digits = 3): string {
  if (!Number.isFinite(n)) return '–';
  const r = Math.round(n * 10 ** digits) / 10 ** digits;
  return r.toLocaleString('ko-KR', { maximumFractionDigits: digits });
}

/** 금액 표기 (원) */
export function won(n: number): string {
  if (!Number.isFinite(n)) return '–';
  return `${Math.round(n).toLocaleString('ko-KR')}원`;
}

/** 축약 금액: 1,234,000 → 123.4만 */
export function wonShort(n: number): string {
  const a = Math.abs(n);
  if (a >= 1e8) return `${fmt(n / 1e8, 2)}억`;
  if (a >= 1e4) return `${fmt(n / 1e4, 1)}만`;
  return fmt(n, 0);
}

export const signed = (n: number, f: (x: number) => string = (x) => fmt(x)): string => (n > 0 ? `+${f(n)}` : n < 0 ? `−${f(-n)}` : f(0));

export const pct = (n: number, digits = 1): string => `${fmt(n * 100, digits)}%`;

export const TYPE_LABEL: Record<ItemType, string> = {
  FG: '완제품',
  SEMI: '반제품',
  RAW: '원자재',
  PART: '부품',
  PHANTOM: '가상품',
  CONSUMABLE: '소모품',
  PACKAGING: '포장재',
  BYPRODUCT: '부산물',
};

export const TYPE_ORDER: ItemType[] = ['FG', 'SEMI', 'PHANTOM', 'RAW', 'PART', 'CONSUMABLE', 'PACKAGING', 'BYPRODUCT'];

export const PROC_LABEL: Record<Procurement, string> = {
  MAKE: '제조',
  BUY: '구매',
  SUBCON: '외주',
  NONE: '–',
};

export const MV_LABEL: Record<MvType, string> = {
  ORDER: '오더 생성',
  RESERVE: '자재 예약',
  PO_RECEIPT: '구매입고',
  PICK: '피킹',
  ISSUE: '자재불출',
  BACKFLUSH: '자동불출',
  OP_CONFIRM: '공정 실적',
  SCRAP: '불량·폐기',
  RETURN: '자재반납',
  RECEIPT: '생산입고',
  SUBCON_ISSUE: '외주불출',
  SUBCON_RECEIPT: '외주입고',
  QC: '품질검사',
  SHIP: '출하',
  ADJUST: '실사 조정',
  SETTLE: '오더 정산',
};
