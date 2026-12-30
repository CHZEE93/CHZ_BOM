import { useEffect, useMemo, useRef } from 'react';
import { buildOrderSpec, itemOf, orderItems, roundQty, walk } from '../../domain/bom';
import { fmt } from '../../domain/format';
import { LOC_LABEL, homeLoc } from '../../domain/sim';
import type { OrderMode } from '../../domain/types';
import { getCtx, getExplosion } from '../../state/compute';
import { useCtx } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Glyph, Icon, TermLink, TypeTile } from '../parts';

/** 오더 방식별 요약: 같은 제품, 같은 공정인데 관리 단위가 달라진다 */
function useModeStats(mode: OrderMode) {
  const work = useStore((s) => s.work);
  const options = useStore((s) => s.options);
  const subs = useStore((s) => s.subs);
  return useMemo(() => {
    const ctx = getCtx(work, options, subs, mode);
    const orders = orderItems(ctx, ctx.root);
    const ops = orders.reduce((n, id) => n + buildOrderSpec(ctx, id).ops.length, 0);
    return { orders: orders.length, semis: orders.length - 1, ops };
  }, [work, options, subs, mode]);
}

export function RoutingView() {
  const orderMode = useStore((s) => s.orderMode);
  const setSim = useStore((s) => s.setSim);
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const qty = useStore((s) => s.qty);
  const editing = useStore((s) => s.editing);
  const set = useStore((s) => s.set);
  const addOp = useStore((s) => s.addOp);
  const ctx = useCtx(orderMode);
  const single = useModeStats('single');
  const staged = useModeStats('staged');

  const lanes = useMemo(() => {
    const ex = getExplosion(ctx, ctx.root, qty, true, true, false);
    const need = new Map<string, number>();
    walk(ex, (n) => need.set(n.item, (need.get(n.item) ?? 0) + n.start));
    // 오더 수량은 MRP 와 같은 규칙으로 맞춘다: 낱개로 세는 품목은 올림 (102.04 → 103)
    return orderItems(ctx, ctx.root).map((id) => ({ id, qty: roundQty(itemOf(ctx, id).uom, need.get(id) ?? 0), spec: buildOrderSpec(ctx, id) }));
  }, [ctx, qty]);

  // 선택한 품목의 오더가 화면 밖에 있으면 보이는 곳으로 데려온다
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    body.current?.querySelector('.lane.sel')?.scrollIntoView({ block: 'nearest' });
  }, [select, orderMode]);

  const cards: { mode: OrderMode; title: string; sub: string; st: typeof single; rows: [string, string][] }[] = [
    {
      mode: 'single', title: '단일 오더 방식', sub: '한 오더에서 전 공정을 수행하고 최종품만 입고', st: single,
      rows: [['중간 품목', '품번 없이 재공으로 흐름'], ['재고', '공정 사이에는 재공만 존재'], ['LOT 추적', '원자재 LOT → 완제품 LOT'], ['원가', '오더 하나에 전부 집계']],
    },
    {
      mode: 'staged', title: '단계별 반제품 입고 방식', sub: '단계마다 반제품을 입고하고 다음 오더에 투입', st: staged,
      rows: [['중간 품목', '반제품 품번·BOM 보유'], ['재고', '반제품을 창고에 보관 가능'], ['LOT 추적', '반제품 LOT 를 거쳐 단계별 추적'], ['원가', '반제품별로 원가 확정']],
    },
  ];

  return (
    <div className="view">
      <div className="toolbar">
        <span className="tb-label">
          <TermLink k="rt.routing">Routing</TermLink> 은 어떤 순서로 만드는지, BOM 은 무엇을 얼마나 넣는지를 정합니다. 아래 칩이 공정별 투입 자재입니다.
        </span>
        <span className="spacer" />
        <button className={`btn sm editbtn${editing ? ' primary' : ''}`} aria-pressed={editing} title="공정을 추가·삭제하고 작업장과 시간을 고칩니다"
          onClick={() => {
            if (editing) return set({ editing: false });
            set({ editing: true });
            selectItem(select && lanes.some((l) => l.id === select) ? select : ctx.root);
          }}>
          <Icon name="edit" size={11} /> 공정 편집
        </button>
      </div>
      {editing && (
        <p className="build-hint">
          <Icon name="edit" size={12} />
          <span>
            공정 카드를 누르면 오른쪽 상세에 그 품목의 <b>공정 편집</b>이 열립니다. 이름, 작업장, 시간, 수율을 고치고 순서를 바꿀 수 있습니다.
          </span>
        </p>
      )}
      <div className="view-body scroll pad" ref={body}>
        <div className="modecards">
          {cards.map((c) => (
            <button key={c.mode} className={`modecard${orderMode === c.mode ? ' on' : ''}`} onClick={() => setSim({ orderMode: c.mode })}>
              <div className="mc-head">
                <b>{c.title}</b>
                {orderMode === c.mode && <span className="pill">현재 보기</span>}
              </div>
              <p>{c.sub}</p>
              <div className="mc-nums">
                <span><b>{c.st.orders}</b> 생산오더</span>
                <span><b>{c.st.orders}</b> 생산입고</span>
                <span><b>{c.st.semis}</b> 반제품 품번</span>
                <span><b>{c.st.ops}</b> 공정</span>
              </div>
              <dl>
                {c.rows.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </button>
          ))}
        </div>

        {lanes.map((lane, li) => {
          const it = itemOf(ctx, lane.id);
          const isLast = li === lanes.length - 1;
          return (
            <section key={lane.id} className={`lane${select === lane.id ? ' sel' : ''}`}>
              <header onClick={() => selectItem(lane.id)}>
                <TypeTile type={it.type} size={22} />
                <b>생산오더 {li + 1}</b>
                <span>
                  {it.name} · {fmt(lane.qty)} {it.uom}
                </span>
                {editing && it.procurement === 'MAKE' && (
                  <button className="btn sm lane-add" title={`${it.name} 의 Routing 끝에 공정을 하나 추가합니다`}
                    onClick={(e) => {
                      e.stopPropagation();
                      addOp(lane.id);
                      selectItem(lane.id);
                    }}>
                    <Icon name="plus" size={10} /> 공정
                  </button>
                )}
                <em>
                  공정 {lane.spec.ops.length}개 · 총 {fmt(lane.spec.ops.reduce((m, o) => m + o.setup + o.run * lane.qty + o.queue + o.move, 0) / 60, 1)}시간
                </em>
              </header>
              <div className="ops">
                {lane.spec.ops.map((op, i) => {
                  const comps = lane.spec.comps.filter((c) => c.op === op.seq);
                  const merged = op.source !== lane.id;
                  return (
                    <div className="opwrap" key={op.seq}>
                      {i > 0 && (
                        <div className="oparrow" title="공정 사이를 흐르는 물량은 재공(WIP)입니다. 품번이 따로 없어도 됩니다.">
                          <span>재공</span>
                          <Icon name="right" size={12} />
                        </div>
                      )}
                      <div className={`op${merged ? ' merged' : ''}${select === op.source ? ' sel' : ''}`} onClick={() => selectItem(op.source)} title={`${itemOf(ctx, op.source).name} 의 공정. 누르면 오른쪽에 상세가 열립니다.`}>
                        <div className="op-head">
                          <span className="seq">{op.seq}</span>
                          <b>{op.name}</b>
                        </div>
                        <div className="op-meta">
                          {ctx.wcs.get(op.wc)?.name ?? op.wc}
                          {op.machine ? ` · ${op.machine}` : ''}
                        </div>
                        <div className="op-time">
                          준비 {fmt(op.setup)}분 · 작업 {fmt(op.run, 2)}분/{it.uom}
                          {op.queue ? ` · 대기 ${fmt(op.queue)}분` : ''}
                          {op.move ? ` · 이동 ${fmt(op.move)}분` : ''}
                        </div>
                        <div className="op-tags">
                          {merged && <span className="tag">{itemOf(ctx, op.source).name} 공정</span>}
                          {op.yield < 1 && <span className="tag warn">수율 {fmt(op.yield * 100, 1)}%</span>}
                          {op.inspect && <span className="tag">검사</span>}
                        </div>
                        {comps.length > 0 && (
                          <div className="op-comps">
                            {comps.map((c, k) => {
                              const ci = itemOf(ctx, c.item);
                              return (
                                <button key={k} className={`chip t-${ci.type}${select === ci.id ? ' sel' : ''}`} onClick={(e) => { e.stopPropagation(); selectItem(ci.id); }}
                                  title={c.via.length ? `${c.via.map((v) => itemOf(ctx, v).name).join(' › ')} 에서 전개됨` : undefined}>
                                  <Glyph type={ci.type} size={11} />
                                  {ci.name}
                                  <i>{c.fixedQty ? `고정 ${fmt(c.fixedQty)}` : `×${fmt(c.qtyPer)}`}</i>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                {!lane.spec.ops.length && (
                  <div className="op ghost">
                    <b>외주처 공정</b>
                    <div className="op-meta">우리 Routing 에는 없습니다. 자재를 보내고 가공된 품목을 받습니다.</div>
                    <div className="op-comps">
                      {lane.spec.comps.map((c, k) => (
                        <button key={k} className={`chip t-${itemOf(ctx, c.item).type}`} onClick={() => selectItem(c.item)}>
                          {itemOf(ctx, c.item).name}
                          <i>×{fmt(c.qtyPer)}</i>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                <div className="oparrow">
                  <Icon name="right" size={12} />
                </div>
                <div className="receipt">
                  <b>{it.procurement === 'SUBCON' ? '외주입고' : '생산입고'}</b>
                  <span>{LOC_LABEL[homeLoc(it)]}</span>
                  <em>{isLast ? '출하 가능 재고' : '다음 오더에 투입'}</em>
                </div>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
