import type { Scenario } from '../../domain/types';
import { wc } from './helpers';

export const CUSTOM_ID = 'custom';

/** 사용자가 직접 BOM을 만드는 빈 작업본. 완제품 하나에서 시작한다. */
export const blankCustom = (): Scenario => ({
  id: CUSTOM_ID,
  code: 'M',
  name: '내 BOM',
  industry: '직접 구성',
  summary: '빈 완제품 하나에서 시작해 하위 품목을 붙여 가며 BOM을 직접 만듭니다.',
  strategy: 'MTO',
  process: 'discrete',
  learn: [],
  root: 'MY-1000',
  defaultQty: 10,
  items: [{ id: 'MY-1000', name: '내 제품', type: 'FG', procurement: 'MAKE', uom: 'EA', leadTime: 2, lotTracked: true }],
  boms: [{ parent: 'MY-1000', baseQty: 1, revision: 'A', effectiveFrom: '2026-01-01', lines: [] }],
  routings: [{ item: 'MY-1000', ops: [{ seq: 10, name: '조립', workCenter: 'WC-ASM', setup: 10, run: 5 }] }],
  workCenters: [wc('WC-ASM', '조립 작업장', 30000, 20000)],
  conversions: [],
  stock: [],
});
