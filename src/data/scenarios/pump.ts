import type { Scenario } from '../../domain/types';
import { buy, make, phantom, wc } from './helpers';

/** 시나리오 A. 산업용 펌프 — 다단계 BOM, 반제품, 구매품, 공정별 투입, LOT 추적 */
export const pump: Scenario = {
  id: 'pump',
  code: 'A',
  name: '산업용 펌프',
  industry: '기계 · 조선기자재',
  summary:
    '주물 케이싱과 가공 임펠러·샤프트를 반제품으로 만들고, 구매한 모터·베어링과 조립해 펌프를 완성한다. 4단계 BOM의 기본형이다.',
  strategy: 'MTO',
  process: 'discrete',
  learn: ['다단계 BOM과 레벨', '반제품과 구매품', '공정별 자재 투입', '공통 부품 소요량 합산', 'LOT 추적'],
  root: 'P-1000',
  defaultQty: 10,
  items: [
    make('P-1000', '원심펌프 P-1000', 'FG', 'EA', { leadTime: 2, lotTracked: true, serialTracked: true, spec: '3.7kW · 80A' }),
    make('SA-ROT', '회전체 Assy', 'SEMI', 'EA', { leadTime: 1, lotTracked: true }),
    make('SA-CAS', '케이싱 (가공품)', 'SEMI', 'EA', { leadTime: 2, lotTracked: true }),
    make('SA-IMP', '임펠러', 'SEMI', 'EA', { leadTime: 2, lotTracked: true }),
    make('SA-SHF', '샤프트', 'SEMI', 'EA', { leadTime: 2, lotTracked: true }),
    {
      id: 'SA-BAS', name: '베이스 플레이트', type: 'SEMI', procurement: 'SUBCON', uom: 'EA', price: 18000, leadTime: 4,
      lotTracked: true, note: '철판을 사급하고 외주처에서 절단·용접·도금한다. 가격은 단위당 외주가공비.',
    },
    phantom('PH-FST', '체결 키트 M12', 'SET', '볼트·너트·와셔 묶음. 재고 없이 상위 오더로 전개된다.'),
    buy('RM-CST', '케이싱 주물 소재', 'RAW', 'EA', 85000, { leadTime: 14, lotTracked: true, spec: 'FC250' }),
    buy('RM-SUS', 'SUS304 봉재 Ø120', 'RAW', 'KG', 6200, { leadTime: 7, lotTracked: true, minOrder: 50 }),
    buy('RM-S45', 'S45C 환봉 Ø40', 'RAW', 'KG', 1900, { leadTime: 5, lotTracked: true, minOrder: 100 }),
    buy('RM-PLT', '철판 SS400 9t', 'RAW', 'KG', 1200, { leadTime: 5, lotTracked: true, note: 'BOM 은 장(SHT) 단위, 재고는 KG 단위.' }),
    buy('PT-MTR', '모터 3.7kW', 'PART', 'EA', 320000, { leadTime: 21, serialTracked: true }),
    buy('PT-BRG', '베어링 6306', 'PART', 'EA', 8500, { leadTime: 10, lotTracked: true, safetyStock: 4 }),
    buy('PT-BRG2', '베어링 6306 (대체 제조사)', 'PART', 'EA', 9200, { leadTime: 6, lotTracked: true }),
    buy('PT-BRH', '베어링 6306 C3 (고온용)', 'PART', 'EA', 11200, { leadTime: 12, lotTracked: true }),
    buy('PT-SEL', '메카니컬 씰', 'PART', 'EA', 42000, { leadTime: 14, lotTracked: true }),
    buy('PT-GSK', '가스켓', 'PART', 'EA', 1800, { leadTime: 5 }),
    buy('PT-ORG', 'O-링 P80', 'PART', 'EA', 900, { leadTime: 5 }),
    buy('PT-KEY', '평행키 8×7×40', 'PART', 'EA', 600, { leadTime: 5 }),
    buy('PT-BLT', '육각볼트 M12×40', 'PART', 'EA', 180, { leadTime: 3, safetyStock: 50, minOrder: 100, multiple: 100 }),
    buy('PT-NUT', '육각너트 M12', 'PART', 'EA', 60, { leadTime: 3, minOrder: 100, multiple: 100 }),
    buy('PT-WSH', '평와셔 M12', 'PART', 'EA', 25, { leadTime: 3, minOrder: 100, multiple: 100 }),
    buy('CS-PNT', '에폭시 도료', 'CONSUMABLE', 'L', 14000, { leadTime: 3 }),
    buy('CS-CUT', '절삭유', 'CONSUMABLE', 'L', 5500, { leadTime: 3, note: '수량과 무관하게 작업 1회당 일정량을 쓴다 (고정 소요량).' }),
    buy('PK-BOX', '목재 포장 박스', 'PACKAGING', 'EA', 22000, { leadTime: 4 }),
  ],
  boms: [
    {
      parent: 'P-1000', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01',
      lines: [
        { child: 'SA-CAS', qty: 1, op: 10 },
        { child: 'SA-ROT', qty: 1, op: 10 },
        { child: 'PT-SEL', qty: 1, op: 10 },
        { child: 'PT-MTR', qty: 1, op: 20 },
        { child: 'SA-BAS', qty: 1, op: 20 },
        { child: 'PH-FST', qty: 2, op: 20, note: '모터 고정용 1세트 + 케이싱 고정용 1세트' },
        { child: 'CS-PNT', qty: 0.3, scrap: 0.1, op: 40 },
        { child: 'PK-BOX', qty: 1, op: 50 },
      ],
    },
    {
      parent: 'SA-ROT', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01',
      lines: [
        { child: 'SA-IMP', qty: 1, op: 10 },
        { child: 'SA-SHF', qty: 1, op: 10 },
        { child: 'PT-KEY', qty: 1, op: 10 },
        { child: 'PT-BRG', qty: 2, op: 20, substitutes: ['PT-BRG2'] },
      ],
    },
    {
      parent: 'SA-CAS', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01',
      lines: [
        { child: 'RM-CST', qty: 1, op: 10 },
        { child: 'PT-GSK', qty: 1, op: 30 },
        { child: 'PT-BLT', qty: 4, op: 30, note: '커버 체결용. 체결 키트의 볼트와 같은 품번이다.' },
      ],
    },
    {
      parent: 'SA-IMP', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01',
      lines: [
        { child: 'RM-SUS', qty: 4.2, scrap: 0.03, op: 10 },
        { child: 'CS-CUT', qty: 2, fixed: true, op: 20 },
      ],
    },
    {
      parent: 'SA-SHF', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01',
      lines: [{ child: 'RM-S45', qty: 6.5, scrap: 0.02, op: 10 }],
    },
    {
      parent: 'SA-BAS', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01',
      lines: [{ child: 'RM-PLT', qty: 0.06, uom: 'SHT', note: '철판 1장(210 kg)에서 약 16개를 뜬다.' }],
    },
    {
      parent: 'PH-FST', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01',
      lines: [
        { child: 'PT-BLT', qty: 4 },
        { child: 'PT-NUT', qty: 4 },
        { child: 'PT-WSH', qty: 8 },
      ],
    },
  ],
  routings: [
    {
      item: 'P-1000',
      ops: [
        { seq: 10, name: '펌프부 조립', workCenter: 'WC-ASM', setup: 30, run: 45, crew: 2 },
        { seq: 20, name: '모터·베이스 결합', workCenter: 'WC-ASM', setup: 15, run: 30, crew: 2 },
        { seq: 30, name: '시운전 검사', workCenter: 'WC-TST', machine: '성능시험 벤치', setup: 20, run: 25, inspect: true },
        { seq: 40, name: '도장', workCenter: 'WC-PNT', setup: 30, run: 15, queue: 240, note: '건조 대기 4시간' },
        { seq: 50, name: '포장', workCenter: 'WC-PKG', setup: 5, run: 10 },
      ],
    },
    {
      item: 'SA-ROT',
      ops: [
        { seq: 10, name: '임펠러 압입', workCenter: 'WC-ASM', setup: 15, run: 12 },
        { seq: 20, name: '베어링 조립·밸런싱', workCenter: 'WC-BAL', machine: '동적 밸런싱 머신', setup: 20, run: 18, inspect: true },
      ],
    },
    {
      item: 'SA-CAS',
      ops: [
        { seq: 10, name: '황삭 가공', workCenter: 'WC-MCT', machine: '수평 MCT', setup: 40, run: 35, move: 20 },
        { seq: 20, name: '정삭 가공', workCenter: 'WC-MCT', machine: '수평 MCT', setup: 20, run: 25, move: 20 },
        { seq: 30, name: '내압 검사·부속 조립', workCenter: 'WC-TST', setup: 15, run: 12, inspect: true },
      ],
    },
    {
      item: 'SA-IMP',
      ops: [
        { seq: 10, name: '소재 절단', workCenter: 'WC-CUT', machine: '밴드쏘', setup: 10, run: 4, move: 15 },
        { seq: 20, name: 'CNC 선삭·밀링', workCenter: 'WC-MCT', machine: '5축 가공기', setup: 45, run: 40, queue: 60 },
        { seq: 30, name: '밸런싱 검사', workCenter: 'WC-BAL', setup: 10, run: 8, inspect: true },
      ],
    },
    {
      item: 'SA-SHF',
      ops: [
        { seq: 10, name: '소재 절단', workCenter: 'WC-CUT', machine: '밴드쏘', setup: 10, run: 3, move: 15 },
        { seq: 20, name: '선삭', workCenter: 'WC-MCT', machine: 'CNC 선반', setup: 30, run: 22, queue: 60 },
        { seq: 30, name: '연삭', workCenter: 'WC-GRD', machine: '원통 연삭기', setup: 20, run: 15 },
      ],
    },
  ],
  workCenters: [
    wc('WC-CUT', '절단반', 28000, 15000),
    wc('WC-MCT', '기계가공반', 32000, 42000, 960),
    wc('WC-GRD', '연삭반', 30000, 30000),
    wc('WC-BAL', '밸런싱실', 30000, 22000),
    wc('WC-ASM', '조립반', 26000, 9000, 960),
    wc('WC-TST', '시험실', 30000, 18000),
    wc('WC-PNT', '도장반', 25000, 20000),
    wc('WC-PKG', '포장반', 22000, 5000),
  ],
  conversions: [{ item: 'RM-PLT', from: 'SHT', to: 'KG', factor: 210 }],
  stock: [
    { item: 'RM-CST', onHand: 6, lots: [{ lot: 'CST-2409A', qty: 6, supplier: '대한주물', date: '2024-09-03' }] },
    {
      item: 'RM-SUS', onHand: 30,
      lots: [
        { lot: 'SUS-H2291', qty: 18, supplier: '포스코특수강', date: '2024-08-21' },
        { lot: 'SUS-H2305', qty: 12, supplier: '포스코특수강', date: '2024-09-10' },
      ],
    },
    { item: 'RM-S45', onHand: 120, lots: [{ lot: 'S45-K771', qty: 120, supplier: '세아베스틸', date: '2024-09-01' }] },
    { item: 'RM-PLT', onHand: 400, lots: [{ lot: 'PLT-0912', qty: 400, supplier: '동국제강', date: '2024-09-12' }] },
    { item: 'PT-MTR', onHand: 4, onOrder: 4 },
    { item: 'PT-BRG', onHand: 12, lots: [{ lot: 'BRG-N5521', qty: 12, supplier: 'NSK', date: '2024-08-30' }] },
    { item: 'PT-BRG2', onHand: 20, lots: [{ lot: 'BRG-F1180', qty: 20, supplier: 'FAG', date: '2024-09-05' }] },
    { item: 'PT-SEL', onHand: 5, lots: [{ lot: 'SEL-J0832', qty: 5, supplier: '존크레인', date: '2024-08-15' }] },
    { item: 'PT-GSK', onHand: 40 },
    { item: 'PT-KEY', onHand: 50 },
    { item: 'PT-BLT', onHand: 150, reserved: 60 },
    { item: 'PT-NUT', onHand: 200 },
    { item: 'PT-WSH', onHand: 300 },
    { item: 'CS-PNT', onHand: 8 },
    { item: 'CS-CUT', onHand: 20 },
    { item: 'PK-BOX', onHand: 3 },
    { item: 'SA-IMP', onHand: 2, lots: [{ lot: 'IMP-240902', qty: 2, date: '2024-09-02' }] },
  ],
  eco: {
    id: 'ECO-24-017',
    title: '고온 사양 대응: 베어링 상향, 가스켓→O-링, 체결 보강',
    reason: '고온 유체 현장에서 베어링 조기 마모와 가스켓 누설 클레임이 접수되었다.',
    fromRev: 'A',
    toRev: 'B',
    effectiveFrom: '2024-11-01',
    changes: [
      { kind: 'replace', parent: 'SA-ROT', child: 'PT-BRG', by: 'PT-BRH' },
      { kind: 'remove', parent: 'SA-CAS', child: 'PT-GSK' },
      { kind: 'add', parent: 'SA-CAS', line: { child: 'PT-ORG', qty: 2, op: 30 } },
      { kind: 'qty', parent: 'SA-CAS', child: 'PT-BLT', qty: 6 },
    ],
  },
  views: [
    {
      id: 'E',
      label: 'E-BOM',
      summary: '설계자가 본 구조. 기능 단위(유체부·구동부·구조부)로 묶고, 원자재·도료·포장재·제조용 묶음은 없다.',
      root: 'P-1000',
      items: [
        { id: 'EA-HYD', name: '유체부 (Hydraulic End)', type: 'SEMI', procurement: 'NONE', uom: 'EA', leadTime: 0, note: '설계상의 기능 조립 단위. 제조 현장에는 이 단위의 재고가 없다.' },
        { id: 'EA-DRV', name: '구동부 (Drive End)', type: 'SEMI', procurement: 'NONE', uom: 'EA', leadTime: 0, note: '설계상의 기능 조립 단위.' },
        { id: 'EA-STR', name: '구조부 (Structure)', type: 'SEMI', procurement: 'NONE', uom: 'EA', leadTime: 0, note: '설계상의 기능 조립 단위.' },
      ],
      boms: [
        { parent: 'P-1000', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [{ child: 'EA-HYD', qty: 1 }, { child: 'EA-DRV', qty: 1 }, { child: 'EA-STR', qty: 1 }] },
        { parent: 'EA-HYD', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [{ child: 'SA-CAS', qty: 1 }, { child: 'SA-IMP', qty: 1 }, { child: 'PT-SEL', qty: 1 }, { child: 'PT-GSK', qty: 1 }] },
        { parent: 'EA-DRV', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [{ child: 'PT-MTR', qty: 1 }, { child: 'SA-SHF', qty: 1 }, { child: 'PT-BRG', qty: 2 }, { child: 'PT-KEY', qty: 1 }] },
        { parent: 'EA-STR', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [{ child: 'SA-BAS', qty: 1 }, { child: 'PT-BLT', qty: 12 }, { child: 'PT-NUT', qty: 8 }, { child: 'PT-WSH', qty: 16 }] },
      ],
    },
    {
      id: 'S',
      label: 'S-BOM',
      summary: '서비스 엔지니어가 본 구조. 현장에서 교체하는 단위와 정비 키트만 남긴다.',
      root: 'P-1000',
      items: [
        { id: 'SV-SEAL', name: '씰 교체 키트', type: 'SEMI', procurement: 'MAKE', uom: 'SET', leadTime: 1, note: '정비용 판매 키트.' },
        { id: 'SV-BRG', name: '베어링 정비 키트', type: 'SEMI', procurement: 'MAKE', uom: 'SET', leadTime: 1, note: '정비용 판매 키트.' },
      ],
      boms: [
        { parent: 'P-1000', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [{ child: 'SV-SEAL', qty: 1 }, { child: 'SV-BRG', qty: 1 }, { child: 'SA-IMP', qty: 1 }, { child: 'PT-MTR', qty: 1 }] },
        { parent: 'SV-SEAL', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [{ child: 'PT-SEL', qty: 1 }, { child: 'PT-GSK', qty: 1 }] },
        { parent: 'SV-BRG', baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [{ child: 'PT-BRG', qty: 2 }, { child: 'PT-KEY', qty: 1 }] },
      ],
    },
  ],
};
