import type {
  Bom, BomChange, BomLine, BomView, Eco, Item, OrderMode, Routing, Scenario, Stock, WorkCenter,
} from './types';
import { fmt } from './format';

/* ───────── 계산 컨텍스트 ───────── */

export interface Ctx {
  sc: Scenario;
  items: Map<string, Item>;
  /** 옵션·대체 자재가 반영된 BOM (계산용) */
  boms: Map<string, Bom>;
  /** 옵션을 걸러내지 않은 원본 BOM (150% BOM 표시용) */
  rawBoms: Map<string, Bom>;
  routings: Map<string, Routing>;
  wcs: Map<string, WorkCenter>;
  stock: Map<string, Stock>;
  /** 재고 없이 상위로 전개되는 품목: 가상품 + (단일 오더 방식일 때) 자체 제조 반제품 */
  blow: Set<string>;
  options: Record<string, string>;
  root: string;
}

export interface CtxOpts {
  options?: Record<string, string>;
  /** "상위>하위" → 대체 품번 */
  subs?: Record<string, string>;
  orderMode?: OrderMode;
  /** E-BOM / S-BOM 같은 다른 관점 */
  view?: BomView;
  /** BOM 을 통째로 바꿔 계산 (ECO 적용본, 스냅샷 등) */
  boms?: Bom[];
}

export const lineKey = (parent: string, child: string) => `${parent}>${child}`;

export function defaultOptions(sc: Scenario): Record<string, string> {
  return Object.fromEntries((sc.options ?? []).map((g) => [g.id, g.default]));
}

export function lineActive(options: Record<string, string>, line: BomLine): boolean {
  return !line.option || options[line.option.group] === line.option.value;
}

export function makeCtx(sc: Scenario, opts: CtxOpts = {}): Ctx {
  const items = new Map(sc.items.map((i) => [i.id, i]));
  if (opts.view) for (const i of opts.view.items) items.set(i.id, i);
  const options = { ...defaultOptions(sc), ...(opts.options ?? {}) };
  const source = opts.boms ?? opts.view?.boms ?? sc.boms;
  const rawBoms = new Map(source.map((b) => [b.parent, b]));
  const subs = opts.subs ?? {};
  const boms = new Map<string, Bom>();
  for (const b of source) {
    const lines = b.lines
      .filter((l) => lineActive(options, l))
      .map((l) => {
        const alt = subs[lineKey(b.parent, l.child)];
        return alt && items.has(alt) ? { ...l, child: alt, subOf: l.child } : l;
      });
    boms.set(b.parent, { ...b, lines });
  }
  const blow = new Set<string>();
  for (const i of items.values()) {
    if (i.type === 'PHANTOM') blow.add(i.id);
    else if (opts.orderMode === 'single' && i.type === 'SEMI' && i.procurement === 'MAKE' && boms.has(i.id)) blow.add(i.id);
  }
  return {
    sc, items, boms, rawBoms, blow, options,
    routings: new Map(sc.routings.map((r) => [r.item, r])),
    wcs: new Map(sc.workCenters.map((w) => [w.id, w])),
    stock: new Map(sc.stock.map((s) => [s.item, s])),
    root: opts.view?.root ?? sc.root,
  };
}

export const itemOf = (ctx: Ctx, id: string): Item =>
  ctx.items.get(id) ?? { id, name: `(미등록 품목 ${id})`, type: 'PART', procurement: 'BUY', uom: 'EA', leadTime: 0 };

/** 자체 BOM 을 전개해야 하는 품목인가 (구매품은 BOM 이 있어도 전개하지 않는다) */
export const expands = (ctx: Ctx, id: string): boolean => {
  const it = ctx.items.get(id);
  return !!it && it.procurement !== 'BUY' && ctx.boms.has(id);
};

/* ───────── 단위 환산 ───────── */

export function convFactor(ctx: Ctx, itemId: string, from: string, to: string): number | null {
  if (from === to) return 1;
  const cs = ctx.sc.conversions;
  const hit =
    cs.find((c) => c.item === itemId && c.from === from && c.to === to) ??
    cs.find((c) => !c.item && c.from === from && c.to === to);
  if (hit) return hit.factor;
  const inv =
    cs.find((c) => c.item === itemId && c.from === to && c.to === from) ??
    cs.find((c) => !c.item && c.from === to && c.to === from);
  return inv ? 1 / inv.factor : null;
}

/** BOM 라인 수량을 하위 품목의 재고 단위로 환산 */
export function toStockQty(ctx: Ctx, line: BomLine, qty: number): number {
  const it = itemOf(ctx, line.child);
  if (!line.uom || line.uom === it.uom) return qty;
  return qty * (convFactor(ctx, it.id, line.uom, it.uom) ?? 1);
}

export const isCountUom = (uom: string) => uom === 'EA' || uom === 'SET';

/** 수량 반올림 규칙: 개수 단위는 올림, 중량·길이·부피는 소수 3자리 */
export function roundQty(uom: string, q: number): number {
  if (isCountUom(uom)) return Math.ceil(q - 1e-9);
  return Math.round(q * 1000) / 1000;
}

/* ───────── 수율 ───────── */

/** 품목의 전체 수율 = 공정 수율의 곱 */
export function itemYield(ctx: Ctx, id: string): number {
  const r = ctx.routings.get(id);
  if (!r) return 1;
  return r.ops.reduce((y, o) => y * (o.yield ?? 1), 1);
}

/* ───────── 정전개 (Explosion) ───────── */

export interface ExNode {
  /** 루트부터의 경로. 같은 품목이라도 경로가 다르면 다른 노드다. */
  key: string;
  item: string;
  level: number;
  parent?: string;
  line?: BomLine;
  /** 직속 상위 1단위당 소요량 (재고 단위) */
  per: number;
  /** 필요 수량 (재고 단위) */
  req: number;
  /** 수율을 감안한 착수 수량. 하위 소요량은 이 값에서 계산한다. */
  start: number;
  calc: string[];
  children: ExNode[];
  blown: boolean;
  hasBom: boolean;
  excluded?: boolean;
  cycle?: boolean;
}

export interface ExOpts {
  scrap?: boolean;
  yield?: boolean;
  /** 선택되지 않은 옵션 라인까지 모두 포함 (150% BOM) */
  all?: boolean;
}

export function explode(ctx: Ctx, rootId: string, qty: number, opts: ExOpts = {}): ExNode {
  const useScrap = opts.scrap ?? true;
  const useYield = opts.yield ?? true;
  const bomMap = opts.all ? ctx.rawBoms : ctx.boms;

  const build = (id: string, req: number, level: number, key: string, path: Set<string>, base: Partial<ExNode>): ExNode => {
    const it = itemOf(ctx, id);
    const bom = it.procurement !== 'BUY' ? bomMap.get(id) : undefined;
    const y = useYield ? itemYield(ctx, id) : 1;
    const start = req / y;
    const node: ExNode = {
      key, item: id, level, per: 1, req, start, calc: [], children: [],
      blown: ctx.blow.has(id), hasBom: !!bom, ...base,
    };
    if (y < 1 && bom) node.calc.push(`착수 수량 = ${fmt(req)} ÷ 수율 ${fmt(y * 100, 1)}% = ${fmt(start)} ${it.uom}`);
    if (!bom) return node;
    if (path.has(id)) {
      node.cycle = true;
      return node;
    }
    const next = new Set(path).add(id);
    for (const line of bom.lines) {
      const child = itemOf(ctx, line.child);
      const scrap = useScrap ? line.scrap ?? 0 : 0;
      const lineUom = line.uom ?? child.uom;
      const raw = line.fixed ? line.qty : (start / bom.baseQty) * line.qty;
      const withScrap = raw * (1 + scrap);
      const need = toStockQty(ctx, line, withScrap);
      const per = toStockQty(ctx, line, (line.qty / bom.baseQty) * (1 + scrap));
      const calc: string[] = [];
      if (line.fixed) {
        calc.push(`고정 소요량 ${fmt(line.qty)} ${lineUom} (생산 수량과 무관)`);
      } else {
        let s = `${fmt(start)} ${it.uom}`;
        if (bom.baseQty !== 1) s += ` ÷ 기준수량 ${fmt(bom.baseQty)}`;
        s += ` × ${fmt(line.qty)} ${lineUom}`;
        if (scrap) s += ` × (1 + 스크랩 ${fmt(scrap * 100, 1)}%)`;
        calc.push(`${s} = ${fmt(withScrap)} ${lineUom}`);
      }
      if (lineUom !== child.uom) {
        const f = convFactor(ctx, child.id, lineUom, child.uom);
        calc.push(
          f === null
            ? `단위 환산 정보 없음: ${lineUom} → ${child.uom}`
            : `단위 환산 1 ${lineUom} = ${fmt(f)} ${child.uom} → ${fmt(need)} ${child.uom}`,
        );
      }
      const excluded = opts.all ? !lineActive(ctx.options, line) : false;
      const c = build(line.child, need, level + 1, `${key}/${line.child}`, next, { parent: key, line, per, excluded });
      c.calc = [...calc, ...c.calc];
      node.children.push(c);
    }
    return node;
  };
  return build(rootId, qty, 0, rootId, new Set(), {});
}

export function walk<T extends { children: T[] }>(node: T, fn: (n: T, parent?: T) => void, parent?: T): void {
  fn(node, parent);
  for (const c of node.children) walk(c, fn, node);
}

export function flatList(root: ExNode): ExNode[] {
  const out: ExNode[] = [];
  walk(root, (n) => out.push(n));
  return out;
}

/* ───────── 평탄화·요약 ───────── */

export interface FlatRow {
  item: string;
  /** 모든 경로의 필요 수량 합 */
  total: number;
  /** 등장 횟수 (경로 수) */
  count: number;
  levels: number[];
  keys: string[];
  /** 더 전개되지 않는 최하위 품목인가 */
  leaf: boolean;
  blown: boolean;
}

/**
 * 품목별 소요량 합산. 같은 품목이 여러 경로에 나오면 한 줄로 합친다.
 * 옵션에서 제외된 라인과 그 하위는 합산하지 않는다.
 */
export function flatten(root: ExNode): FlatRow[] {
  const map = new Map<string, FlatRow>();
  const visit = (n: ExNode) => {
    if (n.excluded) return;
    if (n.level > 0) {
      const row = map.get(n.item) ?? { item: n.item, total: 0, count: 0, levels: [], keys: [], leaf: true, blown: n.blown };
      row.total += n.req;
      row.count += 1;
      if (!row.levels.includes(n.level)) row.levels.push(n.level);
      row.keys.push(n.key);
      if (n.children.length) row.leaf = false;
      map.set(n.item, row);
    }
    n.children.forEach(visit);
  };
  visit(root);
  return [...map.values()];
}

/** Low-Level Code: 품목이 BOM 안에서 나타나는 가장 깊은 레벨 */
export function lowLevelCodes(ctx: Ctx, rootId: string): Map<string, number> {
  const llc = new Map<string, number>();
  const visit = (id: string, level: number, path: Set<string>) => {
    if ((llc.get(id) ?? -1) < level) llc.set(id, level);
    if (path.has(id) || !expands(ctx, id)) return;
    const next = new Set(path).add(id);
    for (const l of ctx.boms.get(id)!.lines) visit(l.child, level + 1, next);
  };
  visit(rootId, 0, new Set());
  return llc;
}

/* ───────── 역전개 (Where-Used) ───────── */

/** 구조는 ExNode 와 같지만 방향이 반대다: children 은 "이 품목을 쓰는 상위 품목". */
export function whereUsed(ctx: Ctx, itemId: string): ExNode {
  const parents = new Map<string, { parent: string; line: BomLine; bom: Bom }[]>();
  for (const bom of ctx.boms.values()) {
    if (itemOf(ctx, bom.parent).procurement === 'BUY') continue;
    for (const line of bom.lines) {
      const arr = parents.get(line.child) ?? [];
      arr.push({ parent: bom.parent, line, bom });
      parents.set(line.child, arr);
    }
  }
  const origin = itemOf(ctx, itemId);
  const build = (id: string, level: number, key: string, cum: number, path: Set<string>, base: Partial<ExNode>): ExNode => {
    const node: ExNode = { key, item: id, level, per: 1, req: cum, start: cum, calc: [], children: [], blown: ctx.blow.has(id), hasBom: true, ...base };
    if (path.has(id)) {
      node.cycle = true;
      return node;
    }
    const next = new Set(path).add(id);
    for (const p of parents.get(id) ?? []) {
      const per = toStockQty(ctx, p.line, (p.line.qty / p.bom.baseQty) * (1 + (p.line.scrap ?? 0)));
      const c = build(p.parent, level + 1, `${key}/${p.parent}`, cum * per, next, { parent: key, line: p.line, per });
      const pi = itemOf(ctx, p.parent);
      c.calc = [
        `${pi.name} 1 ${pi.uom} 에 ${itemOf(ctx, id).name} ${fmt(per)} ${itemOf(ctx, id).uom}`,
        `누적: ${pi.name} 1 ${pi.uom} 당 ${origin.name} ${fmt(cum * per)} ${origin.uom}`,
      ];
      node.children.push(c);
    }
    return node;
  };
  return build(itemId, 0, itemId, 1, new Set(), {});
}

/* ───────── 검증 ───────── */

export interface Issue {
  level: 'error' | 'warn' | 'info';
  code: string;
  item?: string;
  parent?: string;
  message: string;
  /** 왜 문제인지: 관련 업무 개념 설명 */
  why: string;
  concept?: string;
}

/** child 를 parent 밑에 붙이면 순환이 생기는가 */
export function wouldCycle(boms: Map<string, Bom>, parent: string, child: string): string[] | null {
  if (parent === child) return [parent, child];
  const stack: string[][] = [[child]];
  const seen = new Set<string>();
  while (stack.length) {
    const path = stack.pop()!;
    const cur = path[path.length - 1];
    if (cur === parent) return [parent, ...path];
    if (seen.has(cur)) continue;
    seen.add(cur);
    for (const l of boms.get(cur)?.lines ?? []) stack.push([...path, l.child]);
  }
  return null;
}

export function findCycle(boms: Map<string, Bom>): string[] | null {
  const state = new Map<string, 1 | 2>();
  const stack: string[] = [];
  const dfs = (id: string): string[] | null => {
    state.set(id, 1);
    stack.push(id);
    for (const l of boms.get(id)?.lines ?? []) {
      const st = state.get(l.child);
      if (st === 1) return [...stack.slice(stack.indexOf(l.child)), l.child];
      if (!st) {
        const r = dfs(l.child);
        if (r) return r;
      }
    }
    stack.pop();
    state.set(id, 2);
    return null;
  };
  for (const id of boms.keys()) {
    if (!state.get(id)) {
      const r = dfs(id);
      if (r) return r;
    }
  }
  return null;
}

export function validate(ctx: Ctx): Issue[] {
  const out: Issue[] = [];
  const name = (id: string) => itemOf(ctx, id).name;
  const cyc = findCycle(ctx.rawBoms);
  if (cyc) {
    out.push({
      level: 'error', code: 'CYCLE', item: cyc[0],
      message: `순환 참조: ${cyc.map(name).join(' → ')}`,
      why: '어떤 품목이 자기 자신의 하위(또는 그 하위)에 다시 들어가면 전개가 끝나지 않습니다. 소요량과 원가를 계산할 수 없으므로 BOM 저장 단계에서 막아야 합니다.',
      concept: 'bom.cycle',
    });
  }
  for (const bom of ctx.rawBoms.values()) {
    const parent = ctx.items.get(bom.parent);
    if (!parent) continue;
    if (bom.baseQty <= 0) {
      out.push({ level: 'error', code: 'BASE', item: bom.parent, message: `${parent.name}: 기준수량이 0 이하입니다.`, why: '모든 단위 소요량은 기준수량으로 나눠 계산합니다. 기준수량은 0보다 커야 합니다.', concept: 'bom.baseQty' });
    }
    if (parent.procurement === 'BUY' && bom.lines.length) {
      out.push({
        level: 'warn', code: 'BUY_WITH_BOM', item: bom.parent,
        message: `${parent.name}: 조달 방식이 구매인데 BOM 이 있습니다.`,
        why: '구매품은 공급업체가 만든 것을 사 오므로 우리 쪽에서 하위 자재를 전개하지 않습니다. 직접 만든다면 조달 방식을 제조로, 자재를 주고 가공만 맡긴다면 외주로 바꿉니다.',
        concept: 'proc.BUY',
      });
    }
    if (parent.type === 'PHANTOM' && ctx.routings.has(bom.parent)) {
      out.push({
        level: 'warn', code: 'PHANTOM_ROUTING', item: bom.parent,
        message: `${parent.name}: 가상품에 공정이 정의되어 있습니다.`,
        why: '가상품은 일반적으로 독립된 생산지시와 생산입고가 없습니다. 실제로 만들어 보관한다면 반제품으로 바꾸는 편이 맞습니다.',
        concept: 'type.PHANTOM',
      });
    }
    const seen = new Set<string>();
    for (const l of bom.lines) {
      const child = ctx.items.get(l.child);
      if (!child) {
        out.push({ level: 'error', code: 'UNKNOWN', item: l.child, parent: bom.parent, message: `${parent.name}: 품목 마스터에 없는 품번 ${l.child}`, why: 'BOM 라인은 품목 마스터에 등록된 품번만 가리킬 수 있습니다. 먼저 품목을 등록합니다.', concept: 'bom.itemMaster' });
        continue;
      }
      if (!(l.qty > 0)) {
        out.push({ level: 'error', code: 'QTY', item: l.child, parent: bom.parent, message: `${parent.name} → ${child.name}: 소요량이 0 이하입니다.`, why: '소요량이 0이면 전개해도 필요 수량이 나오지 않습니다. 쓰지 않는 구성품은 라인을 지웁니다.', concept: 'bom.qtyPer' });
      }
      if (l.uom && l.uom !== child.uom && convFactor(ctx, child.id, l.uom, child.uom) === null) {
        out.push({
          level: 'error', code: 'UOM', item: l.child, parent: bom.parent,
          message: `${parent.name} → ${child.name}: ${l.uom} 를 ${child.uom} 로 바꿀 환산 정보가 없습니다.`,
          why: 'BOM 의 소요량 단위와 재고 단위가 다르면 환산 계수가 있어야 재고와 비교할 수 있습니다.',
          concept: 'bom.conversion',
        });
      }
      const k = `${l.child}|${l.option ? `${l.option.group}=${l.option.value}` : ''}|${l.op ?? ''}`;
      if (seen.has(k)) {
        out.push({ level: 'info', code: 'DUP', item: l.child, parent: bom.parent, message: `${parent.name}: ${child.name} 이(가) 같은 조건으로 두 번 등록되어 있습니다.`, why: '같은 공정에 같은 품목을 두 줄로 넣으면 소요량이 합산됩니다. 의도한 것이 아니라면 한 줄로 합칩니다.', concept: 'bom.item' });
      }
      seen.add(k);
    }
  }
  for (const it of ctx.items.values()) {
    if (it.procurement === 'MAKE' && it.type !== 'PHANTOM' && !ctx.rawBoms.has(it.id) && reachable(ctx).has(it.id)) {
      out.push({
        level: 'warn', code: 'MAKE_NO_BOM', item: it.id,
        message: `${it.name}: 제조 품목인데 BOM 이 없습니다.`,
        why: '제조 품목은 무엇을 투입해 만드는지 알아야 자재 소요와 원가를 계산할 수 있습니다. BOM 을 등록하거나 조달 방식을 구매로 바꿉니다.',
        concept: 'proc.MAKE',
      });
    }
  }
  return out;
}

function reachable(ctx: Ctx): Set<string> {
  const seen = new Set<string>();
  const stack = [ctx.root];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const l of ctx.rawBoms.get(id)?.lines ?? []) stack.push(l.child);
  }
  return seen;
}

/* ───────── 변경 관리 ───────── */

export function cloneBoms(boms: Bom[]): Bom[] {
  return boms.map((b) => ({ ...b, lines: b.lines.map((l) => ({ ...l })) }));
}

export function applyChanges(boms: Bom[], changes: BomChange[], toRev?: string, effectiveFrom?: string): Bom[] {
  const out = cloneBoms(boms);
  const touched = new Set<string>();
  const get = (parent: string) => {
    let b = out.find((x) => x.parent === parent);
    if (!b) {
      b = { parent, baseQty: 1, revision: 'A', effectiveFrom: effectiveFrom ?? '2024-01-01', lines: [] };
      out.push(b);
    }
    touched.add(parent);
    return b;
  };
  for (const c of changes) {
    const b = get(c.parent);
    if (c.kind === 'add') b.lines.push({ ...c.line });
    else if (c.kind === 'remove') b.lines = b.lines.filter((l) => l.child !== c.child);
    else if (c.kind === 'qty') b.lines = b.lines.map((l) => (l.child === c.child ? { ...l, qty: c.qty } : l));
    else if (c.kind === 'replace') b.lines = b.lines.map((l) => (l.child === c.child ? { ...l, child: c.by, substitutes: undefined } : l));
  }
  if (toRev) for (const b of out) if (touched.has(b.parent)) Object.assign(b, { revision: toRev, effectiveFrom: effectiveFrom ?? b.effectiveFrom });
  return out;
}

export const applyEco = (boms: Bom[], eco: Eco): Bom[] => applyChanges(boms, eco.changes, eco.toRev, eco.effectiveFrom);

export interface LineDiff {
  parent: string;
  child: string;
  kind: 'added' | 'removed' | 'changed';
  from?: number;
  to?: number;
}

export function diffBoms(a: Bom[], b: Bom[]): LineDiff[] {
  const index = (boms: Bom[]) => {
    const m = new Map<string, { parent: string; line: BomLine; base: number }>();
    for (const bom of boms) for (const l of bom.lines) m.set(`${bom.parent}>${l.child}>${l.option?.value ?? ''}`, { parent: bom.parent, line: l, base: bom.baseQty });
    return m;
  };
  const ma = index(a);
  const mb = index(b);
  const out: LineDiff[] = [];
  for (const [k, v] of ma) {
    const o = mb.get(k);
    if (!o) out.push({ parent: v.parent, child: v.line.child, kind: 'removed', from: v.line.qty });
    else if (o.line.qty / o.base !== v.line.qty / v.base || (o.line.scrap ?? 0) !== (v.line.scrap ?? 0)) {
      out.push({ parent: v.parent, child: v.line.child, kind: 'changed', from: v.line.qty, to: o.line.qty });
    }
  }
  for (const [k, v] of mb) if (!ma.has(k)) out.push({ parent: v.parent, child: v.line.child, kind: 'added', to: v.line.qty });
  return out;
}

/* ───────── 생산오더 사양 (오더 하나가 수행할 공정과 투입 자재) ───────── */

export interface SpecOp {
  seq: number;
  name: string;
  wc: string;
  machine?: string;
  setup: number;
  /** 오더 1단위당 작업시간 (분) */
  run: number;
  queue: number;
  move: number;
  /** 오더 수량에 적용되는 수율. 병합된 하위 품목 공정의 손실은 자재 소요량에 이미 반영되어 1이다. */
  yield: number;
  crew: number;
  inspect: boolean;
  /** 이 공정이 원래 속한 품목 */
  source: string;
  srcSeq: number;
  note?: string;
}

export interface SpecComp {
  item: string;
  parent: string;
  line: BomLine;
  /** 오더 1단위당 소요량 (재고 단위, 스크랩 포함) */
  qtyPer: number;
  /** 오더당 고정 소요량 */
  fixedQty: number;
  /** 투입 공정 (병합 후 순번) */
  op: number;
  /** 거쳐 온 전개 품목 (가상품, 단일 오더 방식의 반제품) */
  via: string[];
}

export interface OrderSpec {
  item: string;
  ops: SpecOp[];
  comps: SpecComp[];
  yield: number;
  byProducts: { item: string; qtyPer: number }[];
}

/**
 * 품목 하나를 생산오더 하나로 만들 때의 공정과 투입 자재.
 * 전개 대상(ctx.blow) 하위 품목은 오더 안으로 풀어 넣는다: 공정은 앞쪽에 이어 붙이고, 구성품은 직접 투입한다.
 */
export function buildOrderSpec(ctx: Ctx, itemId: string): OrderSpec {
  const ops: SpecOp[] = [];
  const comps: (Omit<SpecComp, 'op'> & { opKey: string })[] = [];
  const opKey = (item: string, seq: number) => `${item}#${seq}`;

  const visit = (id: string, mult: number, via: string[], inherit: string | null, path: Set<string>) => {
    const bom = ctx.boms.get(id);
    const routing = ctx.routings.get(id);
    const isRoot = id === itemId;
    const y = isRoot ? 1 : itemYield(ctx, id);
    const start = mult / y;
    const firstKey = routing?.ops.length ? opKey(id, routing.ops[0].seq) : inherit;
    const ownKey = (seq?: number) => {
      if (routing?.ops.length) {
        const hit = seq !== undefined && routing.ops.some((o) => o.seq === seq);
        return opKey(id, hit ? seq! : routing.ops[0].seq);
      }
      return inherit ?? '';
    };
    if (bom && !path.has(id)) {
      const next = new Set(path).add(id);
      for (const line of bom.lines) {
        const scrap = line.scrap ?? 0;
        const key = ownKey(line.op);
        if (ctx.blow.has(line.child) && expands(ctx, line.child)) {
          const childMult = line.fixed ? 0 : toStockQty(ctx, line, (start / bom.baseQty) * line.qty * (1 + scrap));
          visit(line.child, childMult, [...via, line.child], key || firstKey, next);
        } else {
          comps.push({
            item: line.child, parent: id, line, via,
            qtyPer: line.fixed ? 0 : toStockQty(ctx, line, (start / bom.baseQty) * line.qty * (1 + scrap)),
            fixedQty: line.fixed ? toStockQty(ctx, line, line.qty * (1 + scrap)) : 0,
            opKey: key,
          });
        }
      }
    }
    for (const o of routing?.ops ?? []) {
      ops.push({
        seq: 0, name: o.name, wc: o.workCenter, machine: o.machine, setup: o.setup, run: o.run * start,
        queue: o.queue ?? 0, move: o.move ?? 0, yield: isRoot ? o.yield ?? 1 : 1, crew: o.crew ?? 1,
        inspect: !!o.inspect, source: id, srcSeq: o.seq, note: o.note,
      });
    }
  };
  visit(itemId, 1, [], null, new Set());

  const seqOf = new Map<string, number>();
  ops.forEach((o, i) => {
    o.seq = (i + 1) * 10;
    seqOf.set(opKey(o.source, o.srcSeq), o.seq);
  });
  const bom = ctx.boms.get(itemId);
  return {
    item: itemId,
    ops,
    comps: comps.map(({ opKey: k, ...c }) => ({ ...c, op: seqOf.get(k) ?? ops[0]?.seq ?? 0 })),
    yield: itemYield(ctx, itemId),
    byProducts: (bom?.byProducts ?? []).map((b) => ({ item: b.item, qtyPer: b.qty / bom!.baseQty })),
  };
}

/** 오더 방식별 생산오더 대상 품목 (아래 레벨부터) */
export function orderItems(ctx: Ctx, rootId: string): string[] {
  const llc = lowLevelCodes(ctx, rootId);
  return [...llc.entries()]
    .filter(([id]) => !ctx.blow.has(id) && expands(ctx, id))
    .sort((a, b) => b[1] - a[1])
    .map(([id]) => id);
}

/**
 * 강조 대상인지. highlight 항목은 품번이거나 "상위>하위" 이다.
 * 같은 품번이 여러 경로에 나올 때 한 경로만 가리키려면 "상위>하위" 를 쓴다.
 */
export function isHighlighted(
  hl: { highlight: string[]; types: string[]; level?: number },
  item: string, type: string, level: number, parent?: string,
): boolean {
  if (!hl.highlight.length && !hl.types.length && hl.level === undefined) return true;
  if (hl.level === level || hl.types.includes(type)) return true;
  return hl.highlight.some((h) => (h.includes('>') ? h === `${parent ?? ''}>${item}` : h === item));
}
