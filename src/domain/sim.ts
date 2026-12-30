import {
  type Ctx, type OrderSpec, type SpecComp, buildOrderSpec, isCountUom, itemOf, roundQty,
} from './bom';
import { type Elements, total, zero } from './cost';
import { fmt, won } from './format';
import { DEFAULT_MRP, type MrpOpts, type MrpResult, runMrp } from './mrp';
import type { IssueMethod, Item, MvType, OrderMode } from './types';

/**
 * 생산 시뮬레이션.
 *
 * BOM·Routing(기준정보)은 읽기만 하고, 재고·재공·LOT·원가(실적)는 이벤트가 하나씩 일어날 때만 변한다.
 * 이벤트 목록을 한 번에 만들고 이벤트마다 상태 스냅샷을 남겨, 화면은 커서 위치의 스냅샷만 보여 주면 된다.
 */

export type Loc = 'SUP' | 'RM' | 'LINE' | 'SF' | 'FG' | 'VEND' | 'CUST' | 'SCRAP';
export type StockStatus = 'OK' | 'QI' | 'NG';

export const LOC_LABEL: Record<Loc, string> = {
  SUP: '공급업체',
  RM: '자재창고',
  LINE: '생산 현장 (재공)',
  SF: '반제품창고',
  FG: '제품창고',
  VEND: '외주처',
  CUST: '고객',
  SCRAP: '폐기',
};

export const STATUS_LABEL: Record<StockStatus, string> = { OK: '정상', QI: '검사대기', NG: '불량' };

export interface SimSettings {
  qty: number;
  orderMode: OrderMode;
  issue: IssueMethod;
  /** 실제 사용량 차이: 0.05 = 계획보다 5% 더 씀 (중량·부피 단위 자재) */
  usageVar: number;
  /** 실제 작업시간 차이 */
  timeVar: number;
  /** 최종 오더의 검사 공정에서 발견되는 불량 수량 */
  defects: number;
  /** 구매 단가 차이 */
  priceVar: number;
  mrp?: MrpOpts;
}

export const DEFAULT_SIM: Omit<SimSettings, 'qty'> = {
  orderMode: 'staged', issue: 'byop', usageVar: 0, timeVar: 0, defects: 0, priceVar: 0,
};

export interface LotState {
  id: string;
  item: string;
  qty: number;
  orig: number;
  loc: Loc;
  status: StockStatus;
  kind: 'OPENING' | 'PURCHASE' | 'PRODUCTION';
  order?: string;
  date: string;
  supplier?: string;
  expiry?: string;
  serials?: string[];
}

export interface Variance {
  total: number;
  usage: number;
  time: number;
  scrap: number;
  /** 로트 크기·수량 올림 등 나머지 */
  other: number;
}

export interface OrderState {
  id: string;
  item: string;
  kind: 'PROD' | 'SUBCON';
  qty: number;
  status: 'CREATED' | 'RUNNING' | 'RECEIVED' | 'CLOSED';
  /** 완료한 공정 수 */
  opsDone: number;
  /** 현장에 있는 재공 수량 (오더 품목 단위) */
  wipQty: number;
  good: number;
  scrap: number;
  cost: Elements;
  /** 입고로 대체된 금액 (표준원가 × 양품) */
  out: number;
  variance?: Variance;
}

export interface SimState {
  /** `${item}|${loc}|${status}` → 수량 */
  stock: Record<string, number>;
  reserved: Record<string, number>;
  lots: Record<string, LotState>;
  orders: Record<string, OrderState>;
  /** 구매가격차이 누계 */
  ppv: number;
  /** 재고실사 조정 금액 누계 */
  adjust: number;
}

export interface SimEvent {
  n: number;
  day: number;
  type: MvType;
  order?: string;
  op?: number;
  item?: string;
  qty?: number;
  from?: Loc;
  to?: Loc;
  lots?: { lot: string; qty: number }[];
  newLots?: string[];
  /** 이 이벤트로 움직인 금액 */
  value?: number;
  title: string;
  detail: string;
}

export interface GenEdge {
  from: string;
  to: string;
  qty: number;
  order: string;
  /** 이 관계가 생긴 이벤트 번호 */
  n: number;
}

export interface OrderMeta {
  id: string;
  item: string;
  kind: 'PROD' | 'SUBCON';
  qty: number;
  rev: string;
  spec: OrderSpec;
  std: number;
  lines: { comp: SpecComp; std: number; actual: number }[];
}

export interface SimResult {
  settings: SimSettings;
  events: SimEvent[];
  /** states[0] 은 시작 상태, states[i + 1] 은 i 번 이벤트 직후 */
  states: SimState[];
  orders: OrderMeta[];
  edges: GenEdge[];
  mrp: MrpResult;
  std: Map<string, Elements>;
}

export const stockKey = (item: string, loc: Loc, status: StockStatus = 'OK') => `${item}|${loc}|${status}`;

export function homeLoc(it: Item): Loc {
  if (it.type === 'FG') return 'FG';
  if (it.procurement === 'BUY') return 'RM';
  return 'SF';
}

const floorQty = (uom: string, q: number) => (isCountUom(uom) ? Math.floor(q + 1e-9) : Math.round(q * 1000) / 1000);

/** 실제 사용량이 계획과 달라질 수 있는 자재: 중량·길이·부피로 쓰는 원자재와 소모품 */
const isBulk = (it: Item) => (it.type === 'RAW' || it.type === 'CONSUMABLE') && !isCountUom(it.uom);

export function runSim(ctx: Ctx, set: SimSettings, std: Map<string, Elements>): SimResult {
  const sc = ctx.sc;
  const mrp = runMrp(ctx, ctx.root, set.qty, set.mrp ?? DEFAULT_MRP);
  const unitCost = (id: string) => {
    const e = std.get(id);
    return e ? total(e) : itemOf(ctx, id).price ?? 0;
  };

  const S: SimState = { stock: {}, reserved: {}, lots: {}, orders: {}, ppv: 0, adjust: 0 };
  const events: SimEvent[] = [];
  const states: SimState[] = [];
  const edges: GenEdge[] = [];
  const metas: OrderMeta[] = [];
  const inputs = new Map<string, { lot: string; qty: number }[]>();
  let clock = 0;
  let lotSeq = 0;

  const add = (item: string, loc: Loc, status: StockStatus, d: number) => {
    const k = stockKey(item, loc, status);
    const v = Math.round(((S.stock[k] ?? 0) + d) * 1000) / 1000;
    if (Math.abs(v) < 1e-9) delete S.stock[k];
    else S.stock[k] = v;
  };
  const have = (item: string, loc: Loc) => S.stock[stockKey(item, loc, 'OK')] ?? 0;
  const emit = (e: Omit<SimEvent, 'n' | 'day'>) => {
    events.push({ ...e, n: events.length, day: 1 + Math.floor(clock / 480) });
    states.push(structuredClone(S));
  };
  const dayLabel = () => `D+${1 + Math.floor(clock / 480)}`;

  /* 시작 재고 */
  for (const st of sc.stock) {
    const it = ctx.items.get(st.item);
    if (!it || st.onHand <= 0) continue;
    const loc = homeLoc(it);
    add(it.id, loc, 'OK', st.onHand);
    if (st.reserved) S.reserved[it.id] = st.reserved;
    if (it.lotTracked) {
      const lots = st.lots?.length ? st.lots : [{ lot: `${it.id}-기초`, qty: st.onHand, date: '기초재고' }];
      for (const l of lots) {
        S.lots[l.lot] = { id: l.lot, item: it.id, qty: l.qty, orig: l.qty, loc, status: 'OK', kind: 'OPENING', date: l.date, supplier: l.supplier, expiry: l.expiry };
      }
    }
  }
  states.push(structuredClone(S));

  const newLot = (it: Item, qty: number, loc: Loc, status: StockStatus, kind: LotState['kind'], order?: string): string => {
    lotSeq += 1;
    const id = `${it.id}-${kind === 'PURCHASE' ? 'P' : 'L'}${String(lotSeq).padStart(3, '0')}`;
    S.lots[id] = {
      id, item: it.id, qty, orig: qty, loc, status, kind, order, date: dayLabel(),
      expiry: it.shelfLifeDays ? `D+${1 + Math.floor(clock / 480) + it.shelfLifeDays}` : undefined,
    };
    return id;
  };

  const purchase = (it: Item, qty: number, why: string) => {
    add(it.id, 'RM', 'OK', qty);
    const lot = it.lotTracked ? newLot(it, qty, 'RM', 'OK', 'PURCHASE') : undefined;
    const stdPrice = it.price ?? 0;
    const diff = stdPrice * set.priceVar * qty;
    S.ppv += diff;
    emit({
      type: 'PO_RECEIPT', item: it.id, qty, from: 'SUP', to: 'RM', newLots: lot ? [lot] : undefined, value: stdPrice * qty,
      title: `${it.name} 입고`,
      detail: `${why}. ${fmt(qty)} ${it.uom} × 표준단가 ${won(stdPrice)}${diff ? ` · 구매가격차이 ${won(diff)}` : ''}`,
    });
  };

  /* 입고 예정분과 부족분 구매 */
  for (const row of mrp.rows) {
    const it = itemOf(ctx, row.item);
    if (row.kind !== 'BUY') continue;
    if (row.onOrder > 0) purchase(it, row.onOrder, '이미 발주된 입고 예정분');
    if (row.planned > 0) purchase(it, row.planned, `순소요량 ${fmt(row.net)} ${it.uom} 에 대한 계획 구매`);
  }

  /** 창고에서 꺼내기. LOT 관리 품목은 먼저 들어온 LOT 부터 쓴다 (선입선출). */
  const take = (it: Item, want: number, order: string): { qty: number; lots: { lot: string; qty: number }[] } => {
    const loc = homeLoc(it);
    let qty = want;
    const short = qty - have(it.id, loc);
    if (short > 1e-9) {
      if (it.procurement === 'BUY') purchase(it, roundQty(it.uom, short), '계획보다 많이 써서 부족해진 만큼 긴급 구매');
      else qty = Math.max(0, have(it.id, loc));
    }
    add(it.id, loc, 'OK', -qty);
    const used: { lot: string; qty: number }[] = [];
    if (it.lotTracked) {
      let left = qty;
      for (const lot of Object.values(S.lots)) {
        if (left <= 1e-9) break;
        if (lot.item !== it.id || lot.loc !== loc || lot.status !== 'OK' || lot.qty <= 1e-9) continue;
        const q = Math.min(lot.qty, left);
        lot.qty = Math.round((lot.qty - q) * 1000) / 1000;
        left -= q;
        used.push({ lot: lot.id, qty: q });
      }
      const arr = inputs.get(order) ?? [];
      arr.push(...used);
      inputs.set(order, arr);
    }
    return { qty, lots: used };
  };

  const receiveLots = (it: Item, qty: number, loc: Loc, status: StockStatus, order: string): string[] => {
    if (!it.lotTracked || qty <= 0) return [];
    const size = it.lotSize && it.lotSize > 0 ? it.lotSize : qty;
    const ids: string[] = [];
    let left = qty;
    while (left > 1e-9) {
      const q = Math.min(size, left);
      const id = newLot(it, q, loc, status, 'PRODUCTION', order);
      if (it.serialTracked) {
        const base = ids.length * size;
        S.lots[id].serials = Array.from({ length: Math.min(q, 60) }, (_, i) => `${it.id}-SN${String(base + i + 1).padStart(4, '0')}`);
      }
      ids.push(id);
      left -= q;
    }
    const byLot = new Map<string, number>();
    for (const u of inputs.get(order) ?? []) byLot.set(u.lot, (byLot.get(u.lot) ?? 0) + u.qty);
    for (const id of ids) {
      const share = S.lots[id].orig / qty;
      for (const [from, q] of byLot) edges.push({ from, to: id, qty: Math.round(q * share * 1000) / 1000, order, n: events.length });
    }
    return ids;
  };

  /* 생산·외주 오더: 가장 깊은 레벨부터 */
  const makeRows = mrp.rows.filter((r) => (r.kind === 'MAKE' || r.kind === 'SUBCON') && r.planned > 0).sort((a, b) => b.llc - a.llc);
  let orderSeq = 0;
  const bulkDiff = new Map<string, number>();

  for (const row of makeRows) {
    const it = itemOf(ctx, row.item);
    orderSeq += 1;
    const kind = row.kind === 'SUBCON' ? 'SUBCON' : 'PROD';
    const id = `${kind === 'SUBCON' ? 'SC' : 'MO'}-${String(orderSeq).padStart(2, '0')}`;
    const spec = buildOrderSpec(ctx, it.id);
    const start = row.planned;
    const lines = spec.comps.map((comp) => {
      const ci = itemOf(ctx, comp.item);
      const s = roundQty(ci.uom, comp.qtyPer * start + comp.fixedQty);
      const actual = isBulk(ci) ? Math.round(s * (1 + set.usageVar) * 1000) / 1000 : s;
      return { comp, std: s, actual };
    });
    const rev = ctx.boms.get(it.id)?.revision ?? 'A';
    const meta: OrderMeta = { id, item: it.id, kind, qty: start, rev, spec, std: unitCost(it.id), lines };
    metas.push(meta);
    const o: OrderState = { id, item: it.id, kind, qty: start, status: 'CREATED', opsDone: 0, wipQty: 0, good: 0, scrap: 0, cost: zero(), out: 0 };
    S.orders[id] = o;
    const isTop = it.id === ctx.root;
    const home = homeLoc(it);

    emit({
      type: 'ORDER', order: id, item: it.id, qty: start,
      title: `${kind === 'SUBCON' ? '외주' : '생산'}오더 ${id} 생성`,
      detail: `${it.name} ${fmt(start)} ${it.uom}. BOM Rev ${rev} 와 공정 ${spec.ops.length}개를 오더에 복사해 고정합니다. 아직 재고는 변하지 않습니다.`,
    });

    for (const l of lines) S.reserved[l.comp.item] = (S.reserved[l.comp.item] ?? 0) + l.std;
    emit({
      type: 'RESERVE', order: id,
      title: `${id} 자재 예약`,
      detail: `구성품 ${lines.length}종을 이 오더 몫으로 묶어 둡니다. 현재고는 그대로이고 다른 오더가 쓸 수 있는 가용재고만 줄어듭니다.`,
    });

    const issued = lines.map(() => 0);
    const issue = (i: number, qty: number, type: MvType, note: string) => {
      const l = lines[i];
      const ci = itemOf(ctx, l.comp.item);
      if (qty <= 1e-9) return;
      if (issued[i] === 0) S.reserved[ci.id] = Math.max(0, (S.reserved[ci.id] ?? 0) - l.std);
      const got = take(ci, qty, id);
      issued[i] += got.qty;
      const value = got.qty * unitCost(ci.id);
      o.cost.material += value;
      const toLoc: Loc = type === 'SUBCON_ISSUE' ? 'VEND' : 'LINE';
      if (type === 'SUBCON_ISSUE') {
        add(ci.id, 'VEND', 'OK', got.qty);
        o.cost.material -= value;
      }
      emit({
        type, order: id, op: l.comp.op || undefined, item: ci.id, qty: got.qty, from: homeLoc(ci), to: toLoc, lots: got.lots.length ? got.lots : undefined, value,
        title: `${ci.name} ${type === 'BACKFLUSH' ? '자동불출' : type === 'SUBCON_ISSUE' ? '외주불출' : '불출'}`,
        detail: `${note} ${fmt(got.qty)} ${ci.uom}${got.lots.length ? ` · LOT ${got.lots.map((x) => x.lot).join(', ')}` : ''}${l.comp.via.length ? ` · ${l.comp.via.map((v) => itemOf(ctx, v).name).join(' › ')} 전개분` : ''}`,
      });
    };

    if (kind === 'SUBCON') {
      lines.forEach((l, i) => issue(i, l.actual, 'SUBCON_ISSUE', '사급 자재를 외주처로 보냅니다. 소유권은 여전히 우리 회사에 있습니다.'));
      clock += it.leadTime * 480;
      let matValue = 0;
      lines.forEach((l, i) => {
        add(l.comp.item, 'VEND', 'OK', -issued[i]);
        matValue += issued[i] * unitCost(l.comp.item);
      });
      const fee = (it.price ?? 0) * start;
      o.cost.material += matValue;
      o.cost.subcon += fee;
      o.good = start;
      add(it.id, home, 'OK', start);
      const lots = receiveLots(it, start, home, 'OK', id);
      o.out = start * meta.std;
      o.status = 'RECEIVED';
      emit({
        type: 'SUBCON_RECEIPT', order: id, item: it.id, qty: start, from: 'VEND', to: home, newLots: lots, value: o.out,
        title: `${it.name} 외주입고`,
        detail: `사급 자재 ${won(matValue)} + 외주가공비 ${won(fee)} 가 반제품 원가가 됩니다.`,
      });
    } else {
      o.status = 'RUNNING';
      o.wipQty = start;
      if (set.issue === 'preissue') {
        emit({ type: 'PICK', order: id, title: `${id} 피킹`, detail: `피킹 리스트대로 ${lines.length}종을 로케이션에서 꺼내 현장 앞에 모읍니다. 아직 창고 재고입니다.`, from: 'RM', to: 'RM' });
        lines.forEach((l, i) => issue(i, l.std, 'ISSUE', '작업 시작 전에 계획 소요량 전부를 미리 불출합니다 (선불출).'));
      }
      const inspectIdx = (() => {
        for (let i = spec.ops.length - 1; i >= 0; i--) if (spec.ops[i].inspect) return i;
        return spec.ops.length - 1;
      })();
      let timeVarAmt = 0;
      let wip = start;
      spec.ops.forEach((op, i) => {
        if (set.issue === 'byop') {
          lines.forEach((l, k) => {
            if (l.comp.op === op.seq) issue(k, l.actual, 'ISSUE', `${op.seq} 공정에 실제 사용량을 투입합니다.`);
          });
        }
        const w = ctx.wcs.get(op.wc);
        const rate = (w?.laborRate ?? 0) * op.crew + (w?.overheadRate ?? 0);
        const stdMin = op.setup + op.run * wip;
        const actMin = op.setup + op.run * wip * (1 + set.timeVar);
        const labor = (actMin / 60) * (w?.laborRate ?? 0) * op.crew;
        const overhead = (actMin / 60) * (w?.overheadRate ?? 0);
        o.cost.labor += labor;
        o.cost.overhead += overhead;
        timeVarAmt += ((actMin - stdMin) / 60) * rate;
        const inQty = wip;
        let out = floorQty(it.uom, inQty * op.yield);
        let defect = 0;
        if (isTop && i === inspectIdx && set.defects > 0) {
          defect = Math.min(set.defects, out);
          out -= defect;
        }
        const loss = Math.round((inQty - out) * 1000) / 1000;
        wip = out;
        o.wipQty = out;
        o.opsDone = i + 1;
        o.scrap += loss;
        clock += actMin + op.queue + op.move;
        const nextOp = spec.ops[i + 1];
        emit({
          type: 'OP_CONFIRM', order: id, op: op.seq, item: it.id, qty: out, value: labor + overhead, from: 'LINE', to: 'LINE',
          title: `${op.seq} ${op.name} 실적`,
          detail: `투입 ${fmt(inQty)} → 양품 ${fmt(out)} ${it.uom}${loss > 0 ? ` (손실 ${fmt(loss)})` : ''} · ${fmt(actMin, 0)}분 · 노무비 ${won(labor)} + 간접비 ${won(overhead)}${nextOp ? ` · 재공이 ${nextOp.seq} ${nextOp.name}(으)로 이동` : ''}`,
        });
        if (set.issue === 'backflush') {
          lines.forEach((l, k) => {
            if (l.comp.op === op.seq) issue(k, l.std, 'BACKFLUSH', '실적 수량 × BOM 표준 소요량만큼 시스템이 자동으로 차감합니다.');
          });
        }
        if (loss > 1e-9) {
          add(it.id, 'SCRAP', 'NG', loss);
          emit({
            type: 'SCRAP', order: id, op: op.seq, item: it.id, qty: loss, from: 'LINE', to: 'SCRAP', value: loss * meta.std,
            title: defect > 0 ? `${op.name} 불량 ${fmt(defect)} ${it.uom}` : `${op.name} 공정 손실`,
            detail:
              defect > 0
                ? `검사에서 불량 ${fmt(defect)} ${it.uom} 발견. 여기까지 투입된 원가는 오더에 남아 정산 때 차이로 드러납니다.`
                : `수율 ${fmt(op.yield * 100, 1)}% 에 따른 계획된 손실 ${fmt(loss)} ${it.uom}. 표준원가에 이미 반영되어 있습니다.`,
          });
        }
      });
      if (!spec.ops.length && set.issue !== 'preissue') {
        lines.forEach((l, k) => issue(k, set.issue === 'backflush' ? l.std : l.actual, set.issue === 'backflush' ? 'BACKFLUSH' : 'ISSUE', '구성품을 투입합니다.'));
      }
      if (set.issue === 'preissue') {
        lines.forEach((l, k) => {
          const diff = Math.round((l.actual - issued[k]) * 1000) / 1000;
          const ci = itemOf(ctx, l.comp.item);
          if (diff > 1e-9) issue(k, diff, 'ISSUE', '미리 불출한 양으로 모자라 추가로 불출합니다.');
          else if (diff < -1e-9) {
            const back = -diff;
            add(ci.id, homeLoc(ci), 'OK', back);
            const used = (inputs.get(id) ?? []).filter((u) => S.lots[u.lot]?.item === ci.id);
            const last = used[used.length - 1];
            if (last) {
              S.lots[last.lot].qty += back;
              last.qty -= back;
            }
            issued[k] -= back;
            o.cost.material -= back * unitCost(ci.id);
            emit({
              type: 'RETURN', order: id, item: ci.id, qty: back, from: 'LINE', to: homeLoc(ci), value: back * unitCost(ci.id),
              title: `${ci.name} 반납`, detail: `쓰고 남은 ${fmt(back)} ${ci.uom} 를 창고로 되돌립니다. 오더의 재료비도 그만큼 줄어듭니다.`,
            });
          }
        });
      }
      if (set.issue === 'backflush') {
        lines.forEach((l) => {
          const d = l.actual - l.std;
          if (Math.abs(d) > 1e-9) bulkDiff.set(l.comp.item, (bulkDiff.get(l.comp.item) ?? 0) + d);
        });
      }

      /* 생산입고 */
      const good = wip;
      const status: StockStatus = it.type === 'FG' ? 'QI' : 'OK';
      add(it.id, home, status, good);
      const lots = receiveLots(it, good, home, status, id);
      o.good = good;
      o.wipQty = 0;
      o.out = good * meta.std;
      o.status = 'RECEIVED';
      emit({
        type: 'RECEIPT', order: id, item: it.id, qty: good, from: 'LINE', to: home, newLots: lots, value: o.out,
        title: `${it.name} 생산입고`,
        detail: `양품 ${fmt(good)} ${it.uom} 가 ${LOC_LABEL[home]}에 들어옵니다${lots.length > 1 ? ` (LOT ${lots.length}개로 분할)` : lots.length ? ` (LOT ${lots[0]})` : ''}. 재공에서 표준원가 ${won(o.out)} 가 재고로 대체됩니다.`,
      });
      for (const bp of spec.byProducts) {
        const bi = itemOf(ctx, bp.item);
        const q = roundQty(bi.uom, bp.qtyPer * start);
        const v = q * (bi.price ?? 0);
        add(bi.id, 'SF', 'OK', q);
        o.out += v;
        emit({
          type: 'RECEIPT', order: id, item: bi.id, qty: q, from: 'LINE', to: 'SF', value: v,
          title: `${bi.name} 부산물 입고`, detail: `주 제품과 함께 나온 부산물 ${fmt(q)} ${bi.uom}. 평가액 ${won(v)} 만큼 주 제품 원가에서 빼 줍니다.`,
        });
      }
      if (it.type === 'FG') {
        add(it.id, home, 'QI', -good);
        add(it.id, home, 'OK', good);
        for (const l of lots) S.lots[l].status = 'OK';
        emit({
          type: 'QC', order: id, item: it.id, qty: good, from: home, to: home,
          title: '최종검사 합격', detail: `재고 상태가 검사대기 → 정상으로 바뀝니다. 수량은 그대로지만 이제 출하할 수 있는 재고입니다.`,
        });
      }
      const usage = lines.reduce((s, l, k) => s + (issued[k] - l.std) * unitCost(l.comp.item), 0);
      const expected = floorQty(it.uom, start * spec.ops.reduce((y, op) => y * op.yield, 1));
      const scrapVar = (expected - good) * meta.std;
      const tot = total(o.cost) - o.out;
      o.variance = { total: tot, usage, time: timeVarAmt, scrap: scrapVar, other: tot - usage - timeVarAmt - scrapVar };
    }

    if (!o.variance) {
      const tot = total(o.cost) - o.out;
      o.variance = { total: tot, usage: 0, time: 0, scrap: 0, other: tot };
    }
    o.status = 'CLOSED';
    emit({
      type: 'SETTLE', order: id, item: it.id, value: o.variance.total,
      title: `${id} 마감·정산`,
      detail: `실제 투입 ${won(total(o.cost))} − 입고 대체 ${won(o.out)} = 원가차이 ${won(o.variance.total)}. 재공 잔액을 0으로 만들고 차이를 손익(또는 재고)에 반영합니다.`,
    });
  }

  /* 백플러시에서는 실제 사용량 차이가 오더에 잡히지 않고 실사에서 드러난다 */
  for (const [itemId, d] of bulkDiff) {
    const it = itemOf(ctx, itemId);
    const lack = d - have(it.id, homeLoc(it));
    if (lack > 1e-9) purchase(it, roundQty(it.uom, lack), '장부에는 재고가 남아 있었지만 실물이 모자라 추가로 구매');
    add(it.id, homeLoc(it), 'OK', -d);
    S.adjust += d * unitCost(it.id);
    emit({
      type: 'ADJUST', item: it.id, qty: -d, from: homeLoc(it), to: 'SCRAP', value: d * unitCost(it.id),
      title: `${it.name} 재고실사 조정`,
      detail: `장부는 표준량만 차감했지만 실제로는 ${fmt(Math.abs(d))} ${it.uom} ${d > 0 ? '더' : '덜'} 썼습니다. 실사에서 차이를 발견해 장부를 맞춥니다.`,
    });
  }

  /* 출하 */
  const rootItem = itemOf(ctx, ctx.root);
  const shipQty = Math.min(have(rootItem.id, 'FG'), set.qty);
  if (shipQty > 1e-9) {
    add(rootItem.id, 'FG', 'OK', -shipQty);
    add(rootItem.id, 'CUST', 'OK', shipQty);
    const shipped: { lot: string; qty: number }[] = [];
    let left = shipQty;
    for (const lot of Object.values(S.lots)) {
      if (left <= 1e-9) break;
      if (lot.item !== rootItem.id || lot.loc !== 'FG' || lot.status !== 'OK' || lot.qty <= 0) continue;
      const q = Math.min(lot.qty, left);
      left -= q;
      if (q >= lot.qty - 1e-9) lot.loc = 'CUST';
      shipped.push({ lot: lot.id, qty: q });
    }
    clock += 480;
    emit({
      type: 'SHIP', item: rootItem.id, qty: shipQty, from: 'FG', to: 'CUST', lots: shipped.length ? shipped : undefined, value: shipQty * unitCost(rootItem.id),
      title: `${rootItem.name} 출하`,
      detail: `${fmt(shipQty)} ${rootItem.uom} 출하${shipped.length ? ` · LOT ${shipped.map((x) => x.lot).join(', ')}` : ''}. 어떤 LOT 가 어느 고객에게 갔는지가 리콜 추적의 끝점입니다.`,
    });
  }

  return { settings: set, events, states, orders: metas, edges, mrp, std };
}

/* ───────── 조회 도우미 ───────── */

export interface StockLine {
  item: string;
  loc: Loc;
  status: StockStatus;
  qty: number;
}

export function stockLines(state: SimState): StockLine[] {
  return Object.entries(state.stock).map(([k, qty]) => {
    const [item, loc, status] = k.split('|');
    return { item, loc: loc as Loc, status: status as StockStatus, qty };
  });
}

export const wipValue = (o: OrderState): number => (o.status === 'CLOSED' ? 0 : total(o.cost) - o.out);

/** LOT 추적: 정방향(이 LOT 가 들어간 곳) / 역방향(이 LOT 에 들어간 것) */
export function traceLots(edges: GenEdge[], lot: string, dir: 'forward' | 'backward'): Set<string> {
  const out = new Set<string>();
  const stack = [lot];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const e of edges) {
      const next = dir === 'forward' ? (e.from === cur ? e.to : null) : e.to === cur ? e.from : null;
      if (next && !out.has(next)) {
        out.add(next);
        stack.push(next);
      }
    }
  }
  return out;
}
