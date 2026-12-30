import { type Ctx, type ExNode, expands, explode, itemOf, itemYield, toStockQty, walk } from './bom';

export interface Elements {
  material: number;
  labor: number;
  overhead: number;
  subcon: number;
}

export const ELEMENT_KEYS = ['material', 'labor', 'overhead', 'subcon'] as const;
export type ElementKey = (typeof ELEMENT_KEYS)[number];
export const ELEMENT_LABEL: Record<ElementKey, string> = {
  material: '직접재료비',
  labor: '직접노무비',
  overhead: '제조간접비',
  subcon: '외주가공비',
};

export const zero = (): Elements => ({ material: 0, labor: 0, overhead: 0, subcon: 0 });
export const total = (e: Elements): number => e.material + e.labor + e.overhead + e.subcon;
export const addScaled = (a: Elements, b: Elements, k = 1): Elements => {
  for (const key of ELEMENT_KEYS) a[key] += b[key] * k;
  return a;
};

export interface OpCost {
  seq: number;
  name: string;
  wc: string;
  minutes: number;
  labor: number;
  overhead: number;
}

export interface CostNode {
  key: string;
  item: string;
  level: number;
  /** 이 경로에서 필요한 수량 (최상위 생산 수량 기준) */
  req: number;
  /** 품목 1단위의 누적 원가 (하위 포함) */
  unit: Elements;
  /** 이 품목 단계에서 새로 더해지는 원가 (1단위당): 구매품은 구매단가, 제조품은 가공비 */
  own: Elements;
  /** 최상위 1단위 원가에 대한 이 노드 고유분의 기여 */
  share: Elements;
  ops: OpCost[];
  blown: boolean;
  children: CostNode[];
}

export interface Rollup {
  root: CostNode;
  /** 품목별 표준 단위원가 */
  unit: Map<string, Elements>;
  /** 품목별 원가 계산 로트 (착수 수량) */
  lots: Map<string, number>;
  /** 품목별 공정 원가 (1단위당) */
  ops: Map<string, OpCost[]>;
}

/**
 * 원가 전개(Cost Roll-up). 품목별 단위원가를 아래에서 위로 한 번씩만 계산하고(중복 집계 없음),
 * 준비시간은 그 품목의 전체 소요 로트에 나눠 싣는다.
 */
export function rollup(ctx: Ctx, rootId: string, topQty: number): Rollup {
  const ex = explode(ctx, rootId, topQty, { scrap: true, yield: true });
  const lots = new Map<string, number>();
  walk(ex, (n) => {
    if (n.hasBom) lots.set(n.item, (lots.get(n.item) ?? 0) + n.start);
  });

  const unit = new Map<string, Elements>();
  const own = new Map<string, Elements>();
  const ops = new Map<string, OpCost[]>();

  const calc = (id: string, path: Set<string>): Elements => {
    const memo = unit.get(id);
    if (memo) return memo;
    const it = itemOf(ctx, id);
    const o = zero();
    const u = zero();
    const opList: OpCost[] = [];
    if (!expands(ctx, id) || path.has(id)) {
      o.material = it.price ?? 0;
      addScaled(u, o);
    } else {
      const bom = ctx.boms.get(id)!;
      const y = itemYield(ctx, id);
      const lot = Math.max(lots.get(id) ?? 1, 1e-9);
      const next = new Set(path).add(id);
      for (const line of bom.lines) {
        const per = line.fixed ? line.qty / lot : line.qty / bom.baseQty;
        const perGood = toStockQty(ctx, line, per * (1 + (line.scrap ?? 0))) / y;
        addScaled(u, calc(line.child, next), perGood);
      }
      for (const bp of bom.byProducts ?? []) {
        o.material -= ((bp.qty / bom.baseQty) * (itemOf(ctx, bp.item).price ?? 0)) / y;
      }
      for (const op of ctx.routings.get(id)?.ops ?? []) {
        const w = ctx.wcs.get(op.workCenter);
        const minutes = op.setup / lot + op.run;
        const labor = ((minutes / 60) * (w?.laborRate ?? 0) * (op.crew ?? 1)) / y;
        const overhead = ((minutes / 60) * (w?.overheadRate ?? 0)) / y;
        o.labor += labor;
        o.overhead += overhead;
        opList.push({ seq: op.seq, name: op.name, wc: op.workCenter, minutes, labor, overhead });
      }
      if (it.procurement === 'SUBCON') o.subcon += it.price ?? 0;
      addScaled(u, o);
    }
    unit.set(id, u);
    own.set(id, o);
    ops.set(id, opList);
    return u;
  };
  calc(rootId, new Set());

  const build = (n: ExNode): CostNode => {
    const o = own.get(n.item) ?? calc(n.item, new Set());
    const ownEl = own.get(n.item) ?? o;
    const k = n.req / topQty;
    return {
      key: n.key, item: n.item, level: n.level, req: n.req,
      unit: unit.get(n.item) ?? zero(),
      own: ownEl,
      share: addScaled(zero(), ownEl, k),
      ops: ops.get(n.item) ?? [],
      blown: n.blown,
      children: n.children.map(build),
    };
  };
  return { root: build(ex), unit, lots, ops };
}

/** 생산 수량별 단위원가 (준비시간·고정 소요량이 수량에 따라 희석되는 효과) */
export function volumeCurve(ctx: Ctx, rootId: string, qtys: number[]): { qty: number; unit: Elements }[] {
  return qtys.map((q) => ({ qty: q, unit: rollup(ctx, rootId, q).unit.get(rootId) ?? zero() }));
}
