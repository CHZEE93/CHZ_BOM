import { type Ctx, expands, isCountUom, itemOf, itemYield, lowLevelCodes, roundQty, toStockQty } from './bom';
import { fmt } from './format';

export interface MrpOpts {
  /** 현재고·예약·입고예정을 반영해 순소요량을 계산 */
  useStock: boolean;
  useSafety: boolean;
  /** 최소 수량·배수 규칙 적용 */
  useLotSize: boolean;
  /** 완제품 납기일 (D+n) */
  dueDay: number;
}

export const DEFAULT_MRP: MrpOpts = { useStock: true, useSafety: true, useLotSize: true, dueDay: 40 };

export interface GrossSrc {
  parent: string;
  parentQty: number;
  qty: number;
  calc: string;
}

export type MrpKind = 'MAKE' | 'BUY' | 'SUBCON' | 'BLOW';

export interface MrpRow {
  item: string;
  llc: number;
  kind: MrpKind;
  /** 총소요량 */
  gross: number;
  sources: GrossSrc[];
  onHand: number;
  reserved: number;
  safety: number;
  onOrder: number;
  /** 가용재고 = 현재고 − 예약 − 안전재고 + 입고예정 */
  available: number;
  /** 순소요량 */
  net: number;
  yield: number;
  /** 계획오더 수량 (수율·로트 규칙 반영) */
  planned: number;
  lotNote: string;
  due: number;
  release: number;
  leadTime: number;
  trace: string[];
}

export interface MrpResult {
  rows: MrpRow[];
  byItem: Map<string, MrpRow>;
  minDay: number;
  maxDay: number;
}

/**
 * 자재소요계획. Low-Level Code 순서로 내려가며 총소요량 → 순소요량 → 계획오더를 구하고,
 * 하위 품목의 총소요량은 상위의 "계획오더 수량"에서 나온다 (상위 재고로 충당된 만큼은 하위를 요구하지 않는다).
 */
export function runMrp(ctx: Ctx, rootId: string, qty: number, opts: MrpOpts = DEFAULT_MRP): MrpResult {
  const llc = lowLevelCodes(ctx, rootId);
  const order = [...llc.entries()].sort((a, b) => a[1] - b[1]).map(([id]) => id);
  const gross = new Map<string, { qty: number; due: number; sources: GrossSrc[] }>();
  gross.set(rootId, { qty, due: opts.dueDay, sources: [{ parent: '', parentQty: qty, qty, calc: `생산 수요 ${fmt(qty)}` }] });

  const rows: MrpRow[] = [];
  for (const id of order) {
    const g = gross.get(id);
    if (!g || g.qty <= 0) continue;
    const it = itemOf(ctx, id);
    const blown = ctx.blow.has(id);
    const kind: MrpKind = blown ? 'BLOW' : it.procurement === 'SUBCON' ? 'SUBCON' : expands(ctx, id) ? 'MAKE' : 'BUY';
    const st = ctx.stock.get(id);
    const useStock = opts.useStock && !blown;
    const onHand = useStock ? st?.onHand ?? 0 : 0;
    const reserved = useStock ? st?.reserved ?? 0 : 0;
    const onOrder = useStock ? st?.onOrder ?? 0 : 0;
    const safety = useStock && opts.useSafety ? it.safetyStock ?? 0 : 0;
    const available = onHand - reserved - safety + onOrder;
    const net = Math.max(0, g.qty - Math.max(0, available));
    const y = kind === 'BUY' ? 1 : itemYield(ctx, id);
    const trace: string[] = [];
    trace.push(`총소요량 = ${g.sources.map((s) => fmt(s.qty)).join(' + ')} = ${fmt(g.qty)} ${it.uom}`);
    if (blown) {
      trace.push('전개 품목: 재고와 오더 없이 상위 오더로 그대로 넘깁니다.');
    } else if (opts.useStock) {
      trace.push(`가용재고 = 현재고 ${fmt(onHand)} − 예약 ${fmt(reserved)} − 안전재고 ${fmt(safety)} + 입고예정 ${fmt(onOrder)} = ${fmt(available)}`);
      trace.push(`순소요량 = max(0, ${fmt(g.qty)} − ${fmt(Math.max(0, available))}) = ${fmt(net)} ${it.uom}`);
    } else {
      trace.push('재고 미반영: 순소요량 = 총소요량');
    }
    let planned = net / y;
    if (net > 0 && y < 1) trace.push(`수율 ${fmt(y * 100, 1)}% 반영: ${fmt(net)} ÷ ${fmt(y, 3)} = ${fmt(planned)}`);
    let lotNote = '';
    if (!blown && planned > 0) {
      const before = planned;
      if (opts.useLotSize) {
        if (it.minOrder && planned < it.minOrder) planned = it.minOrder;
        if (it.multiple) planned = Math.ceil(planned / it.multiple - 1e-9) * it.multiple;
      }
      planned = roundQty(it.uom, planned);
      const rules: string[] = [];
      if (opts.useLotSize && it.minOrder) rules.push(`최소 ${fmt(it.minOrder)}`);
      if (opts.useLotSize && it.multiple) rules.push(`${fmt(it.multiple)} 단위`);
      if (isCountUom(it.uom)) rules.push('정수 올림');
      lotNote = rules.join(' · ');
      if (Math.abs(planned - before) > 1e-9) trace.push(`수량 규칙(${lotNote}): ${fmt(before)} → ${fmt(planned)} ${it.uom}`);
    }
    const leadTime = blown ? 0 : it.leadTime;
    const release = g.due - leadTime;
    if (planned > 0 && !blown) {
      trace.push(`${kind === 'BUY' ? '발주' : '착수'}일 = 필요일 D+${g.due} − 리드타임 ${leadTime}일 = D+${release}`);
    }
    rows.push({
      item: id, llc: llc.get(id) ?? 0, kind, gross: g.qty, sources: g.sources, onHand, reserved, safety, onOrder,
      available, net, yield: y, planned, lotNote, due: g.due, release, leadTime, trace,
    });

    if (planned <= 0 || kind === 'BUY') continue;
    const bom = ctx.boms.get(id);
    if (!bom) continue;
    for (const line of bom.lines) {
      const scrap = line.scrap ?? 0;
      const raw = line.fixed ? line.qty : (planned / bom.baseQty) * line.qty;
      const need = toStockQty(ctx, line, raw * (1 + scrap));
      const child = itemOf(ctx, line.child);
      const cur = gross.get(line.child) ?? { qty: 0, due: release, sources: [] };
      cur.qty += need;
      cur.due = Math.min(cur.due, release);
      cur.sources.push({
        parent: id, parentQty: planned, qty: need,
        calc: line.fixed
          ? `${it.name}: 고정 ${fmt(need)} ${child.uom}`
          : `${it.name} ${fmt(planned)} ${it.uom}${bom.baseQty !== 1 ? ` ÷ ${fmt(bom.baseQty)}` : ''} × ${fmt(line.qty)}${line.uom && line.uom !== child.uom ? ` ${line.uom}` : ''}${scrap ? ` × ${fmt(1 + scrap, 3)}` : ''} = ${fmt(need)} ${child.uom}`,
      });
      gross.set(line.child, cur);
    }
  }
  const days = rows.flatMap((r) => [r.release, r.due]);
  return {
    rows,
    byItem: new Map(rows.map((r) => [r.item, r])),
    minDay: Math.min(...days, opts.dueDay),
    maxDay: Math.max(...days, opts.dueDay),
  };
}
