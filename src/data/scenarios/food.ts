import type { Scenario } from '../../domain/types';
import { bom, buy, make, wc } from './helpers';

/** 시나리오 D. 식품 제조 — 배합표, 배치 생산, 수율, LOT 혼합·분할, 유효기간 */
export const food: Scenario = {
  id: 'food',
  code: 'D',
  name: '식품 (파스타 소스)',
  industry: '식품 · 공정 제조',
  summary:
    '원재료를 배합비대로 섞어 벌크 소스를 한 배치 만들고, 병에 나눠 담는다. 부품 개수가 아니라 비율과 수율이 BOM의 중심이다.',
  strategy: 'MTS',
  process: 'process',
  learn: ['배합표(Formula/Recipe)', '기준수량과 배합 비율', '공정 수율과 생산손실', 'LOT 혼합과 분할', '유효기간', '단위 환산 (G ↔ KG)'],
  root: 'FD-500',
  defaultQty: 1200,
  items: [
    make('FD-500', '토마토 파스타 소스 500g', 'FG', 'EA', {
      leadTime: 1, lotTracked: true, lotSize: 600, shelfLifeDays: 365, note: '팔레트(600병) 단위로 LOT 를 나눈다.',
    }),
    make('SF-BULK', '소스 벌크', 'SEMI', 'KG', { leadTime: 1, lotTracked: true, shelfLifeDays: 2, note: '배치 탱크 하나가 LOT 하나다.' }),
    buy('RM-TOM', '토마토 페이스트', 'RAW', 'KG', 2400, { leadTime: 14, lotTracked: true, shelfLifeDays: 540, minOrder: 200, multiple: 200 }),
    buy('RM-ONI', '양파 퓨레', 'RAW', 'KG', 1800, { leadTime: 7, lotTracked: true, shelfLifeDays: 180, minOrder: 50 }),
    buy('RM-WTR', '정제수', 'RAW', 'KG', 2, { leadTime: 0 }),
    buy('RM-OIL', '올리브유', 'RAW', 'KG', 9500, { leadTime: 21, lotTracked: true, shelfLifeDays: 365 }),
    buy('RM-SUG', '설탕', 'RAW', 'KG', 1100, { leadTime: 5, lotTracked: true }),
    buy('RM-SLT', '정제염', 'RAW', 'KG', 600, { leadTime: 5 }),
    buy('RM-SPC', '혼합 향신료', 'RAW', 'KG', 18000, { leadTime: 14, lotTracked: true, shelfLifeDays: 365 }),
    buy('PK-JAR', '유리병 500g', 'PACKAGING', 'EA', 210, { leadTime: 10, lotTracked: true, minOrder: 1200, multiple: 1200 }),
    buy('PK-CAP', '트위스트 캡', 'PACKAGING', 'EA', 45, { leadTime: 10, lotTracked: true, minOrder: 1000, multiple: 1000 }),
    buy('PK-LBL', '제품 라벨', 'PACKAGING', 'EA', 15, { leadTime: 7, minOrder: 2000, multiple: 2000 }),
    buy('PK-CTN', '카톤 박스 (12입)', 'PACKAGING', 'EA', 380, { leadTime: 7 }),
    { id: 'BP-RES', name: '여과 잔사 (사료 원료)', type: 'BYPRODUCT', procurement: 'NONE', uom: 'KG', price: 150, leadTime: 0, note: '여과 공정에서 함께 나오는 부산물. 사료 원료로 판다.' },
  ],
  boms: [
    bom('FD-500', 12, [
      { child: 'SF-BULK', qty: 6000, uom: 'G', scrap: 0.015, op: 10, note: '병당 500 g. 충전 손실 1.5%' },
      { child: 'PK-JAR', qty: 12, scrap: 0.01, op: 10 },
      { child: 'PK-CAP', qty: 12, scrap: 0.01, op: 10 },
      { child: 'PK-LBL', qty: 12, scrap: 0.02, op: 20 },
      { child: 'PK-CTN', qty: 1, op: 30 },
    ]),
    bom(
      'SF-BULK', 100,
      [
        { child: 'RM-TOM', qty: 52, op: 10 },
        { child: 'RM-ONI', qty: 12, op: 10 },
        { child: 'RM-WTR', qty: 25, op: 10 },
        { child: 'RM-OIL', qty: 4, op: 10 },
        { child: 'RM-SUG', qty: 5, op: 10 },
        { child: 'RM-SLT', qty: 1.2, op: 10 },
        { child: 'RM-SPC', qty: 0.8, op: 10 },
      ],
      { byProducts: [{ item: 'BP-RES', qty: 1.5 }] },
    ),
  ],
  routings: [
    {
      item: 'FD-500',
      ops: [
        { seq: 10, name: '충전·캡핑', workCenter: 'WC-FIL', machine: '로터리 충전기', setup: 30, run: 0.05, yield: 0.99 },
        { seq: 20, name: '살균·라벨링', workCenter: 'WC-FIL', machine: '터널 살균기', setup: 15, run: 0.04, queue: 60 },
        { seq: 30, name: '검사·카톤 포장', workCenter: 'WC-PKG', setup: 10, run: 0.03, inspect: true },
      ],
    },
    {
      item: 'SF-BULK',
      ops: [
        { seq: 10, name: '계량·배합', workCenter: 'WC-MIX', machine: '배합 탱크 1톤', setup: 20, run: 0.1 },
        { seq: 20, name: '가열·농축', workCenter: 'WC-CKR', machine: '스팀 케틀', setup: 15, run: 0.25, yield: 0.95, note: '수분 증발로 5% 감량' },
        { seq: 30, name: '여과·품질검사', workCenter: 'WC-CKR', setup: 10, run: 0.05, inspect: true, note: '당도·산도·점도 검사' },
      ],
    },
  ],
  workCenters: [
    wc('WC-MIX', '배합실', 26000, 30000),
    wc('WC-CKR', '조리실', 26000, 55000),
    wc('WC-FIL', '충전 라인', 24000, 70000),
    wc('WC-PKG', '포장 라인', 22000, 12000),
  ],
  conversions: [{ from: 'G', to: 'KG', factor: 0.001 }],
  stock: [
    {
      item: 'RM-TOM', onHand: 300,
      lots: [
        { lot: 'TOM-IT2406', qty: 180, supplier: 'Mutti', date: '2024-06-18', expiry: '2025-12-10' },
        { lot: 'TOM-IT2408', qty: 120, supplier: 'Mutti', date: '2024-08-22', expiry: '2026-02-13' },
      ],
    },
    { item: 'RM-ONI', onHand: 90, lots: [{ lot: 'ONI-0911', qty: 90, supplier: '무안농협', date: '2024-09-11', expiry: '2025-03-10' }] },
    { item: 'RM-WTR', onHand: 5000 },
    { item: 'RM-OIL', onHand: 40, lots: [{ lot: 'OIL-ES2407', qty: 40, supplier: 'Borges', date: '2024-07-30', expiry: '2025-07-30' }] },
    { item: 'RM-SUG', onHand: 200, lots: [{ lot: 'SUG-0820', qty: 200, supplier: 'CJ제일제당', date: '2024-08-20' }] },
    { item: 'RM-SLT', onHand: 50 },
    { item: 'RM-SPC', onHand: 4, lots: [{ lot: 'SPC-0905', qty: 4, supplier: '오뚜기', date: '2024-09-05', expiry: '2025-09-05' }] },
    { item: 'PK-JAR', onHand: 900, lots: [{ lot: 'JAR-2436', qty: 900, supplier: '금비', date: '2024-09-06' }] },
    { item: 'PK-CAP', onHand: 2000, lots: [{ lot: 'CAP-2434', qty: 2000, supplier: '삼화왕관', date: '2024-08-26' }] },
    { item: 'PK-LBL', onHand: 3000 },
    { item: 'PK-CTN', onHand: 60 },
  ],
};
