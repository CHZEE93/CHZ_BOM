import type { Scenario } from '../../domain/types';
import { bom, buy, make, wc } from './helpers';

/** 시나리오 B. 철제 프레임 — 반제품 입고 방식 vs 단일 오더 재공 방식 */
export const frame: Scenario = {
  id: 'frame',
  code: 'B',
  name: '철제 프레임',
  industry: '철구조 · 제관',
  summary:
    '각관과 철판을 절단·가공하고 용접한 뒤 도장해 설비 프레임을 만든다. 공정은 길지만 중간 품번을 둘지 말지는 회사의 선택이다.',
  strategy: 'MTO',
  process: 'discrete',
  learn: ['공정과 반제품의 차이', '단일 오더(재공) 방식', '단계별 반제품 입고 방식', '단위 환산 (M ↔ KG)', '스크랩률'],
  root: 'FR-2000',
  defaultQty: 5,
  items: [
    make('FR-2000', '설비 베이스 프레임', 'FG', 'EA', { leadTime: 2, lotTracked: true, spec: '2000×1200×450' }),
    make('SF-WLD', '용접 프레임 (도장 전)', 'SEMI', 'EA', { leadTime: 2, lotTracked: true }),
    make('SF-CUT', '절단·가공 부재 세트', 'SEMI', 'SET', { leadTime: 1, lotTracked: true }),
    buy('RM-SQP', '각관 100×100×6t', 'RAW', 'KG', 1150, { leadTime: 5, lotTracked: true, note: 'BOM 은 길이(M), 재고는 중량(KG). 1 M = 17 kg.' }),
    buy('RM-PL12', '철판 SS400 12t', 'RAW', 'KG', 1180, { leadTime: 5, lotTracked: true, minOrder: 100 }),
    buy('CS-WIRE', '용접 와이어 1.2Ø', 'CONSUMABLE', 'KG', 4200, { leadTime: 3 }),
    buy('CS-PRM', '하도 프라이머', 'CONSUMABLE', 'L', 9800, { leadTime: 3, minOrder: 4, multiple: 4 }),
    buy('CS-TOP', '상도 도료', 'CONSUMABLE', 'L', 13500, { leadTime: 3, minOrder: 4, multiple: 4 }),
    buy('PT-FOOT', '레벨링 풋 M16', 'PART', 'EA', 3200, { leadTime: 7, minOrder: 10 }),
    buy('PK-WRAP', '방청 포장재', 'PACKAGING', 'M', 900, { leadTime: 3 }),
  ],
  boms: [
    bom('FR-2000', 1, [
      { child: 'SF-WLD', qty: 1, op: 10 },
      { child: 'CS-PRM', qty: 0.8, scrap: 0.1, op: 10 },
      { child: 'CS-TOP', qty: 1.0, scrap: 0.1, op: 20 },
      { child: 'PT-FOOT', qty: 4, op: 30 },
      { child: 'PK-WRAP', qty: 6, op: 40 },
    ]),
    bom('SF-WLD', 1, [
      { child: 'SF-CUT', qty: 1, op: 10 },
      { child: 'CS-WIRE', qty: 1.2, scrap: 0.05, op: 20 },
    ]),
    bom('SF-CUT', 1, [
      { child: 'RM-SQP', qty: 8.4, uom: 'M', scrap: 0.04, op: 10, note: '절단 여유와 자투리 4%' },
      { child: 'RM-PL12', qty: 38, scrap: 0.08, op: 10, note: '판재 네스팅 손실 8%' },
    ]),
  ],
  routings: [
    {
      item: 'FR-2000',
      ops: [
        { seq: 10, name: '쇼트·하도', workCenter: 'WC-PNT', setup: 30, run: 25 },
        { seq: 20, name: '상도·건조', workCenter: 'WC-PNT', setup: 20, run: 20, queue: 480, note: '건조 대기 8시간' },
        { seq: 30, name: '최종 검사·부속 조립', workCenter: 'WC-QC', setup: 10, run: 20, inspect: true },
        { seq: 40, name: '포장', workCenter: 'WC-PKG', setup: 5, run: 15 },
      ],
    },
    {
      item: 'SF-WLD',
      ops: [
        { seq: 10, name: '가용접 (취부)', workCenter: 'WC-WLD', setup: 30, run: 40, crew: 2 },
        { seq: 20, name: '본용접', workCenter: 'WC-WLD', machine: 'CO₂ 용접기', setup: 15, run: 75, crew: 2 },
        { seq: 30, name: '용접부 검사', workCenter: 'WC-QC', setup: 10, run: 15, inspect: true },
      ],
    },
    {
      item: 'SF-CUT',
      ops: [
        { seq: 10, name: '절단', workCenter: 'WC-CUT', machine: '레이저·밴드쏘', setup: 25, run: 30, move: 20 },
        { seq: 20, name: '드릴·면취 가공', workCenter: 'WC-MCT', setup: 20, run: 35 },
      ],
    },
  ],
  workCenters: [
    wc('WC-CUT', '절단반', 28000, 24000),
    wc('WC-MCT', '가공반', 30000, 26000),
    wc('WC-WLD', '용접반', 34000, 16000, 960),
    wc('WC-PNT', '도장반', 26000, 22000),
    wc('WC-QC', '검사반', 30000, 8000),
    wc('WC-PKG', '포장반', 22000, 5000),
  ],
  conversions: [{ item: 'RM-SQP', from: 'M', to: 'KG', factor: 17 }],
  stock: [
    {
      item: 'RM-SQP', onHand: 620,
      lots: [
        { lot: 'SQP-0828', qty: 320, supplier: '현대제철', date: '2024-08-28' },
        { lot: 'SQP-0915', qty: 300, supplier: '현대제철', date: '2024-09-15' },
      ],
    },
    { item: 'RM-PL12', onHand: 150, lots: [{ lot: 'PL12-0902', qty: 150, supplier: '동국제강', date: '2024-09-02' }] },
    { item: 'CS-WIRE', onHand: 15 },
    { item: 'CS-PRM', onHand: 3 },
    { item: 'CS-TOP', onHand: 10 },
    { item: 'PT-FOOT', onHand: 12 },
    { item: 'PK-WRAP', onHand: 100 },
  ],
};
