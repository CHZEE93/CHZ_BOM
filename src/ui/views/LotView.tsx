import { useMemo } from 'react';
import { itemOf, lowLevelCodes } from '../../domain/bom';
import { fmt } from '../../domain/format';
import { LOC_LABEL, type LotState, STATUS_LABEL, traceLots } from '../../domain/sim';
import { getSim } from '../../state/compute';
import { useCtx, useSim } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Empty, Icon, Seg, TermLink, TypeTile } from '../parts';

const W = 196;
const H = 52;
const GX = 70;
const GY = 10;
const PAD = 16;
const HEAD = 28;

export function useLotGraph() {
  const orderMode = useStore((s) => s.orderMode);
  const ctx = useCtx(orderMode);
  const { sim, cursor, state } = useSim();
  const lotSel = useStore((s) => s.lotSel);
  const defectLot = useStore((s) => s.defectLot);
  const trace = useStore((s) => s.trace);
  return useMemo(() => {
    const edges = sim.edges.filter((e) => e.n < cursor);
    const used = new Set<string>();
    edges.forEach((e) => {
      used.add(e.from);
      used.add(e.to);
    });
    const lots = Object.values(state.lots).filter((l) => used.has(l.id) || l.kind !== 'OPENING');
    const llc = lowLevelCodes(ctx, ctx.root);
    const maxL = Math.max(0, ...lots.map((l) => llc.get(l.item) ?? 0));
    const cols: LotState[][] = Array.from({ length: maxL + 1 }, () => []);
    for (const l of lots) cols[maxL - (llc.get(l.item) ?? 0)].push(l);
    const pos = new Map<string, { x: number; y: number }>();
    const maxRows = Math.max(1, ...cols.map((c) => c.length));
    cols.forEach((col, ci) => {
      col.sort((a, b) => a.item.localeCompare(b.item) || a.id.localeCompare(b.id));
      const off = ((maxRows - col.length) * (H + GY)) / 2;
      col.forEach((l, i) => pos.set(l.id, { x: PAD + ci * (W + GX), y: HEAD + PAD + off + i * (H + GY) }));
    });
    const fwd = lotSel ? traceLots(edges, lotSel, 'forward') : new Set<string>();
    const back = lotSel ? traceLots(edges, lotSel, 'backward') : new Set<string>();
    const lit = new Set<string>(lotSel ? [lotSel] : []);
    if (trace !== 'backward') fwd.forEach((x) => lit.add(x));
    if (trace !== 'forward') back.forEach((x) => lit.add(x));
    const impact = new Set<string>();
    if (defectLot) {
      impact.add(defectLot);
      traceLots(edges, defectLot, 'forward').forEach((x) => impact.add(x));
    }
    const impacted = lots.filter((l) => impact.has(l.id));
    return {
      ctx, lots, edges, pos, cols, lit, impact, impacted, fwd, back,
      width: PAD * 2 + (maxL + 1) * W + maxL * GX,
      height: HEAD + PAD * 2 + maxRows * (H + GY),
      colLabel: (ci: number) => {
        const types = new Set(cols[ci].map((l) => itemOf(ctx, l.item).type));
        if (types.has('FG')) return '완제품 LOT';
        if (types.has('SEMI') && types.size === 1) return '반제품 LOT';
        if (types.has('SEMI')) return '반제품·자재 LOT';
        return '원자재·부품 LOT';
      },
    };
  }, [ctx, sim, cursor, state, lotSel, defectLot, trace]);
}

export function LotView() {
  const g = useLotGraph();
  const { sim, cursor } = useSim();
  const s = useStore();
  const sel = g.lots.find((l) => l.id === s.lotSel);

  return (
    <div className="view">
      <div className="toolbar">
        <Seg size="sm" label="추적 방향" value={s.trace} onChange={(v) => s.set({ trace: v })}
          options={[
            { value: 'forward', label: '정방향', title: '이 LOT 가 들어간 반제품·완제품' },
            { value: 'backward', label: '역방향', title: '이 LOT 에 들어간 원자재·반제품' },
            { value: 'both', label: '양방향' },
          ]} />
        <Seg size="sm" label="오더 방식" value={s.orderMode}
          onChange={(v) => {
            // 방식을 바꾸면 이력이 새로 계산된다. 계보를 바로 비교할 수 있도록 생산이 끝난 시점으로 다시 맞추고,
            // 새 이력에도 있는 LOT(기초재고 LOT 등)라면 선택과 불량 지정을 그대로 둔다.
            const { lotSel, defectLot } = s;
            s.setSim({ orderMode: v });
            const n = useStore.getState();
            const next = getSim(n.work, n.options, n.subs, n.qty, n.orderMode, n.issue, n.usageVar, n.timeVar, n.defects, n.priceVar, n.mrp);
            const lots = next.states[next.states.length - 1].lots;
            s.set({
              cursor: next.events.length,
              lotSel: lotSel && lots[lotSel] ? lotSel : undefined,
              defectLot: defectLot && lots[defectLot] ? defectLot : undefined,
            });
          }}
          options={[
            { value: 'staged', label: '반제품 입고', title: '단계마다 반제품 LOT 가 생긴다' },
            { value: 'single', label: '단일 오더', title: '중간 LOT 없이 원자재 LOT 가 완제품 LOT 에 바로 연결된다' },
          ]} />
        <button className="btn sm" disabled={!sel} onClick={() => s.set({ defectLot: s.defectLot === s.lotSel ? undefined : s.lotSel })}>
          <Icon name="warn" size={12} /> {s.defectLot && s.defectLot === s.lotSel ? '불량 지정 해제' : '선택 LOT 를 불량으로 지정'}
        </button>
        {s.defectLot && (
          <span className="impact-sum">
            <Icon name="warn" size={12} />
            영향 LOT {g.impacted.length}개 · 창고 보유 {g.impacted.filter((l) => l.loc !== 'CUST' && l.qty > 0).length}개 · 출하됨 {g.impacted.filter((l) => l.loc === 'CUST').length}개
          </span>
        )}
        <span className="spacer" />
        <span className="tb-label">
          <TermLink k="st.genealogy">LOT 계보</TermLink>는 BOM(계획)이 아니라 실제 투입 이력입니다.
        </span>
      </div>
      <div className="view-body">
        {cursor === 0 || !g.lots.length ? (
          <Empty>
            아직 생산 이력이 없습니다. LOT 계보는 자재를 실제로 투입하고 입고할 때마다 한 줄씩 생깁니다.
            <br />
            <button className="btn" onClick={() => s.set({ cursor: sim.events.length })}>
              시뮬레이션을 끝까지 진행
            </button>
          </Empty>
        ) : (
          <div className="scroll">
            <div className="canvas" style={{ width: g.width, height: g.height }}>
              <div className="canvas-inner" style={{ width: g.width, height: g.height }}>
                {g.cols.map((_, i) => (
                  <div key={i} className="lvband" style={{ left: PAD + i * (W + GX) - 8, width: W + 16, height: g.height }}>
                    <span>{g.colLabel(i)}</span>
                  </div>
                ))}
                <svg className="edges" width={g.width} height={g.height}>
                  {g.edges.map((e, i) => {
                    const a = g.pos.get(e.from);
                    const b = g.pos.get(e.to);
                    if (!a || !b) return null;
                    const x0 = a.x + W;
                    const y0 = a.y + H / 2;
                    const x1 = b.x;
                    const y1 = b.y + H / 2;
                    const dx = Math.max(24, (x1 - x0) / 2);
                    const hot = g.lit.has(e.from) && g.lit.has(e.to);
                    const bad = g.impact.has(e.from) && g.impact.has(e.to);
                    const cls = bad ? 'bad' : hot ? 'hot' : s.lotSel || s.defectLot ? 'dim' : '';
                    return (
                      <g key={i} className={cls}>
                        <path d={`M${x0} ${y0}C${x0 + dx} ${y0} ${x1 - dx} ${y1} ${x1} ${y1}`} />
                        {(hot || bad) && (
                          <text x={x1 - 6} y={y1 - 5} textAnchor="end">
                            {fmt(e.qty)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </svg>
                {g.lots.map((l) => {
                  const it = itemOf(g.ctx, l.item);
                  const p = g.pos.get(l.id)!;
                  const cls = ['node', 'lot', `t-${it.type}`];
                  if (s.lotSel === l.id) cls.push('sel');
                  if (g.impact.has(l.id)) cls.push('impact');
                  else if ((s.lotSel || s.defectLot) && !g.lit.has(l.id)) cls.push('dim');
                  return (
                    <div key={l.id} className={cls.join(' ')} style={{ left: p.x, top: p.y, width: W, height: H }} role="button" tabIndex={0}
                      onClick={() => s.set({ lotSel: l.id, select: l.item, rightTab: 'detail', concept: undefined })}>
                      <TypeTile type={it.type} size={24} />
                      <div className="node-main">
                        <div className="node-name">{l.id}</div>
                        <div className="node-code">{it.name}</div>
                      </div>
                      <div className="node-qty">
                        <span className="per">{LOC_LABEL[l.loc].replace(' (재공)', '')}{l.status !== 'OK' ? ` · ${STATUS_LABEL[l.status]}` : ''}</span>
                        <span className="req">
                          <b>{fmt(l.qty)}</b>/{fmt(l.orig)}
                        </span>
                      </div>
                      {g.impact.has(l.id) && (
                        <span className="mark bad">{l.id === s.defectLot ? '불량 LOT' : l.loc === 'CUST' ? '리콜 대상' : '영향'}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
