import { describe, expect, it } from 'vitest';
import { SCENARIOS, scenarioById } from '../data/scenarios';
import {
  applyEco, buildOrderSpec, diffBoms, explode, flatten, makeCtx, orderItems, validate, walk, whereUsed, wouldCycle,
} from './bom';
import { rollup, total, zero, addScaled } from './cost';
import { runMrp } from './mrp';
import { DEFAULT_SIM, runSim, traceLots } from './sim';

const pump = scenarioById('pump');

describe('BOM 전개', () => {
  it('공통 부품은 모든 경로의 소요량을 합산한다', () => {
    const ctx = makeCtx(pump);
    const rows = flatten(explode(ctx, pump.root, 10));
    const bolt = rows.find((r) => r.item === 'PT-BLT')!;
    // 케이싱 4 × 10 + 체결 키트 2세트 × 4 × 10
    expect(bolt.total).toBe(120);
    expect(bolt.count).toBe(2);
  });

  it('스크랩률·고정 소요량·단위 환산을 반영한다', () => {
    const ctx = makeCtx(pump);
    const rows = flatten(explode(ctx, pump.root, 10));
    expect(rows.find((r) => r.item === 'RM-SUS')!.total).toBeCloseTo(10 * 4.2 * 1.03, 6);
    expect(rows.find((r) => r.item === 'CS-CUT')!.total).toBe(2);
    expect(rows.find((r) => r.item === 'RM-PLT')!.total).toBeCloseTo(10 * 0.06 * 210, 6);
  });

  it('역전개는 품목을 쓰는 모든 상위를 찾는다', () => {
    const up = whereUsed(makeCtx(pump), 'PT-BLT');
    const tops: string[] = [];
    walk(up, (n) => {
      if (!n.children.length) tops.push(`${n.item}:${n.req}`);
    });
    expect(tops.sort()).toEqual(['P-1000:4', 'P-1000:8']);
  });

  it('순환 참조를 막는다', () => {
    const ctx = makeCtx(pump);
    expect(wouldCycle(ctx.rawBoms, 'SA-IMP', 'P-1000')).not.toBeNull();
    expect(wouldCycle(ctx.rawBoms, 'SA-IMP', 'SA-IMP')).not.toBeNull();
    expect(wouldCycle(ctx.rawBoms, 'SA-IMP', 'PT-KEY')).toBeNull();
  });

  it('옵션을 고르면 주문별 BOM 이 정해진다', () => {
    const cv = scenarioById('conveyor');
    const a = flatten(explode(makeCtx(cv), cv.root, 1)).map((r) => r.item);
    expect(a).toContain('PT-BLT5');
    expect(a).not.toContain('PT-BLT8');
    const b = flatten(explode(makeCtx(cv, { options: { width: '800', control: 'inverter' } }), cv.root, 1)).map((r) => r.item);
    expect(b).toContain('PT-RL8');
    expect(b).toContain('PT-INV');
    expect(b).not.toContain('PT-MC');
  });

  it('ECO 적용 전후 차이를 계산한다', () => {
    const d = diffBoms(pump.boms, applyEco(pump.boms, pump.eco!));
    expect(d.map((x) => `${x.kind}:${x.child}`).sort()).toEqual(
      ['added:PT-BRH', 'added:PT-ORG', 'changed:PT-BLT', 'removed:PT-BRG', 'removed:PT-GSK'].sort(),
    );
  });
});

describe.each(SCENARIOS.map((s) => [s.name, s] as const))('시나리오 %s', (_n, sc) => {
  it('기준정보에 오류가 없다', () => {
    expect(validate(makeCtx(sc)).filter((i) => i.level === 'error')).toEqual([]);
    for (const v of sc.views ?? []) expect(validate(makeCtx(sc, { view: v })).filter((i) => i.level === 'error')).toEqual([]);
  });

  it('원가 전개: 노드별 기여분의 합이 최상위 단위원가와 같다 (중복 집계 없음)', () => {
    const r = rollup(makeCtx(sc), sc.root, sc.defaultQty);
    const sum = zero();
    walk(r.root, (n) => addScaled(sum, n.share));
    expect(total(sum)).toBeCloseTo(total(r.unit.get(sc.root)!), 4);
    expect(total(r.unit.get(sc.root)!)).toBeGreaterThan(0);
  });

  it('MRP: 순소요량은 총소요량을 넘지 않는다', () => {
    const m = runMrp(makeCtx(sc), sc.root, sc.defaultQty);
    for (const r of m.rows) {
      expect(r.net).toBeLessThanOrEqual(r.gross + 1e-9);
      expect(r.planned).toBeGreaterThanOrEqual(0);
    }
  });

  for (const orderMode of ['staged', 'single'] as const) {
    for (const issue of ['preissue', 'byop', 'backflush'] as const) {
      it(`시뮬레이션 ${orderMode}/${issue}: 재고가 음수가 되지 않고 주문 수량을 출하한다`, () => {
        const ctx = makeCtx(sc, { orderMode });
        const std = rollup(makeCtx(sc), sc.root, sc.defaultQty).unit;
        const res = runSim(ctx, { ...DEFAULT_SIM, qty: sc.defaultQty, orderMode, issue, usageVar: 0.05, timeVar: 0.1 }, std);
        expect(res.states.length).toBe(res.events.length + 1);
        for (const st of res.states) for (const [k, v] of Object.entries(st.stock)) expect(v, k).toBeGreaterThanOrEqual(-1e-6);
        const last = res.states[res.states.length - 1];
        expect(last.stock[`${sc.root}|CUST|OK`]).toBe(sc.defaultQty);
        for (const o of Object.values(last.orders)) {
          expect(o.status).toBe('CLOSED');
          const v = o.variance!;
          expect(v.usage + v.time + v.scrap + v.other).toBeCloseTo(v.total, 4);
        }
      });
    }
  }

  it('편차가 없으면 원가차이가 표준원가의 2% 이내다', () => {
    const ctx = makeCtx(sc);
    const std = rollup(ctx, sc.root, sc.defaultQty).unit;
    const res = runSim(ctx, { ...DEFAULT_SIM, qty: sc.defaultQty }, std);
    const last = res.states[res.states.length - 1];
    const top = Object.values(last.orders).find((o) => o.item === sc.root)!;
    expect(Math.abs(top.variance!.total) / top.out).toBeLessThan(0.02);
  });
});

describe('오더 방식', () => {
  const frame = scenarioById('frame');
  it('단일 오더 방식은 공정을 한 오더로 이어 붙인다', () => {
    const single = makeCtx(frame, { orderMode: 'single' });
    expect(orderItems(single, frame.root)).toEqual(['FR-2000']);
    const spec = buildOrderSpec(single, frame.root);
    expect(spec.ops.map((o) => o.source)).toEqual(['SF-CUT', 'SF-CUT', 'SF-WLD', 'SF-WLD', 'SF-WLD', 'FR-2000', 'FR-2000', 'FR-2000', 'FR-2000']);
    expect(spec.comps.map((c) => c.item)).toContain('RM-SQP');
    expect(spec.comps.map((c) => c.item)).not.toContain('SF-WLD');
    expect(orderItems(makeCtx(frame, { orderMode: 'staged' }), frame.root)).toEqual(['SF-CUT', 'SF-WLD', 'FR-2000']);
  });

  it('두 방식의 원자재 소요량은 같다', () => {
    const need = (mode: 'single' | 'staged') =>
      flatten(explode(makeCtx(frame, { orderMode: mode }), frame.root, 5)).find((r) => r.item === 'RM-PL12')!.total;
    expect(need('single')).toBeCloseTo(need('staged'), 6);
  });
});

describe('LOT 추적', () => {
  it('원자재 LOT 에서 출하된 완제품 LOT 까지 이어진다', () => {
    const ctx = makeCtx(pump);
    const std = rollup(ctx, pump.root, pump.defaultQty).unit;
    const res = runSim(ctx, { ...DEFAULT_SIM, qty: 10 }, std);
    const last = res.states[res.states.length - 1];
    const fg = Object.values(last.lots).find((l) => l.item === 'P-1000')!;
    expect(fg.loc).toBe('CUST');
    const fwd = traceLots(res.edges, 'SUS-H2291', 'forward');
    expect(fwd.has(fg.id)).toBe(true);
    const back = traceLots(res.edges, fg.id, 'backward');
    expect(back.has('SUS-H2291')).toBe(true);
    expect(back.has('IMP-240902')).toBe(true);
  });
});
