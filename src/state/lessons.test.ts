import { describe, expect, it } from 'vitest';
import { LESSONS } from '../data/lessons';
import { SCENARIOS } from '../data/scenarios';
import { isHighlighted } from '../domain/bom';
import { useStore } from './store';

/** 학습 단계가 정하는 화면 상태. 어떤 순서로 눌러도 같아야 한다. */
const KEYS = [
  'scenarioId', 'tab', 'treeMode', 'layout', 'depth', 'compare', 'blowPhantom', 'superBom', 'select', 'highlight', 'highlightTypes', 'level',
  'collapsed', 'exScrap', 'exYield', 'mrp', 'orderMode', 'issue', 'usageVar', 'timeVar', 'defects', 'cursor', 'costMode', 'system', 'flowStep',
  'flowSel', 'concept', 'trace', 'lotSel', 'defectLot', 'qty', 'options', 'subs', 'editing', 'cmpVersion', 'rightTab', 'lessonId', 'stepIdx', 'dirty',
] as const;

const snap = () => {
  const s = useStore.getState() as unknown as Record<string, unknown>;
  const o: Record<string, unknown> = {};
  for (const k of KEYS) o[k] = s[k] ?? null;
  o.work = JSON.stringify((s.work as { boms: unknown; routings: unknown; items: unknown }).boms) + JSON.stringify((s.work as { routings: unknown }).routings);
  return JSON.stringify(o);
};

/** 사용자가 이것저것 만져 둔 상태 */
const mess = () => {
  const g = useStore.getState();
  const items = g.work.items;
  g.set({
    tab: 'cost', collapsed: { [g.work.root]: true }, qty: 37, exScrap: false, exYield: false, level: 2, highlight: [items[1].id], highlightTypes: ['RAW'],
    flowSel: 'erp-mes-order', system: 'QMS', flowStep: 7, depth: 1, layout: 'graph', blowPhantom: true, superBom: true, trace: 'forward', costMode: 'volume',
    mrp: { ...g.mrp, useStock: false }, concept: 'bom.bom', orderMode: 'single', issue: 'backflush', usageVar: 0.1, timeVar: 0.2, defects: 3, cursor: 5,
    treeMode: 'flat', compare: 'snapshot', editing: true,
  });
  g.selectItem(items[items.length - 1].id);
  const opt = g.work.options?.[0];
  if (opt) g.setOption(opt.id, opt.choices[opt.choices.length - 1].value);
  g.addChild(g.work.root);
  g.addOp(g.work.root);
};

describe('학습 단계의 화면 상태', () => {
  const base = new Map<string, string>();
  for (const l of LESSONS) {
    l.steps.forEach((_, k) => {
      useStore.getState().openLesson(l.id, k);
      base.set(`${l.id}#${k}`, snap());
    });
  }

  it('97개 단계가 모두 있다', () => {
    expect(base.size).toBe(97);
  });

  it('다른 학습을 보다가, 화면을 만지다가 눌러도 같은 화면이 된다', () => {
    const other = (id: string) => LESSONS.find((l) => l.id !== id && l.id.startsWith(id.startsWith('cost') ? 'sys' : 'cost'))!;
    for (const l of LESSONS) {
      l.steps.forEach((_, k) => {
        const o = other(l.id);
        useStore.getState().openLesson(o.id, o.steps.length - 1);
        mess();
        useStore.getState().openLesson(l.id);
        useStore.getState().gotoStep(k);
        expect(snap(), `${l.id} ${k + 1}단계`).toBe(base.get(`${l.id}#${k}`));
      });
    }
  });

  it('같은 학습 안에서 뒤로 가도, 건너뛰어도 같은 화면이 된다', () => {
    for (const l of LESSONS) {
      useStore.getState().openLesson(l.id, l.steps.length - 1);
      for (let k = l.steps.length - 1; k >= 0; k--) {
        mess();
        useStore.getState().gotoStep(k);
        expect(snap(), `${l.id} ${k + 1}단계`).toBe(base.get(`${l.id}#${k}`));
      }
    }
  });

  it('강조와 선택은 그 시나리오에 있는 품목만 가리킨다', () => {
    for (const l of LESSONS) {
      l.steps.forEach((st, k) => {
        useStore.getState().openLesson(l.id, k);
        const s = useStore.getState();
        const ids = new Set(s.work.items.map((i) => i.id));
        const used = [...(st.scene.highlight ?? []).flatMap((h) => h.split('>')), ...(st.scene.select ? [st.scene.select] : [])];
        for (const id of used) expect(ids.has(id), `${l.id} ${k + 1}단계: ${id}`).toBe(true);
        expect(ids.has(s.select ?? ''), `${l.id} ${k + 1}단계 선택`).toBe(true);
      });
    }
  });

  it('학습을 닫으면 강조가 풀린다', () => {
    useStore.getState().openLesson('item-types', 1);
    expect(useStore.getState().highlightTypes.length).toBeGreaterThan(0);
    useStore.getState().closeLesson();
    const s = useStore.getState();
    expect([s.lessonId, s.highlight, s.highlightTypes, s.level]).toEqual([undefined, [], [], undefined]);
  });

  it('심화 학습을 열면 목록에서도 보이도록 모드와 분류가 맞춰진다', () => {
    const adv = LESSONS.find((l) => l.level === 'advanced' && l.category !== 'concept')!;
    useStore.getState().setMode('basic');
    useStore.getState().set({ category: 'concept' });
    useStore.getState().openLesson(adv.id);
    expect([useStore.getState().mode, useStore.getState().category]).toEqual(['advanced', 'all']);
  });
});

describe('강조 규칙', () => {
  const hl = (highlight: string[], types: string[] = [], level?: number) => ({ highlight, types, level });

  it('아무것도 지정하지 않으면 모두 진하게 보인다', () => {
    expect(isHighlighted(hl([]), 'A', 'PART', 1, 'P')).toBe(true);
  });

  it('품번으로 지정하면 어느 경로에 있든 강조된다', () => {
    expect(isHighlighted(hl(['PT-BLT']), 'PT-BLT', 'PART', 2, 'SA-CAS')).toBe(true);
    expect(isHighlighted(hl(['PT-BLT']), 'PT-NUT', 'PART', 2, 'PH-FST')).toBe(false);
  });

  it('"상위>하위"로 지정하면 그 경로만 강조된다', () => {
    expect(isHighlighted(hl(['PH-FST>PT-BLT']), 'PT-BLT', 'PART', 2, 'PH-FST')).toBe(true);
    expect(isHighlighted(hl(['PH-FST>PT-BLT']), 'PT-BLT', 'PART', 2, 'SA-CAS')).toBe(false);
  });

  it('유형과 레벨로도 강조한다', () => {
    expect(isHighlighted(hl([], ['RAW']), 'X', 'RAW', 3)).toBe(true);
    expect(isHighlighted(hl([], [], 2), 'X', 'PART', 2)).toBe(true);
    expect(isHighlighted(hl([], [], 2), 'X', 'PART', 1)).toBe(false);
  });

  it('가상품 단계는 체결 키트 아래의 볼트만 강조한다', () => {
    const pump = SCENARIOS.find((s) => s.id === 'pump')!;
    const step = LESSONS.find((l) => l.id === 'item-types')!.steps[5];
    const h = hl(step.scene.highlight ?? []);
    const parents = pump.boms.filter((b) => b.lines.some((x) => x.child === 'PT-BLT')).map((b) => b.parent);
    expect(parents.length).toBeGreaterThan(1);
    expect(parents.filter((p) => isHighlighted(h, 'PT-BLT', 'PART', 2, p))).toEqual(['PH-FST']);
  });
});
