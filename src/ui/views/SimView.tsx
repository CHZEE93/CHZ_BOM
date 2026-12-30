import { itemOf } from '../../domain/bom';
import { total } from '../../domain/cost';
import { MV_LABEL, fmt, signed, wonShort } from '../../domain/format';
import { LOC_LABEL, type Loc, STATUS_LABEL, stockLines, wipValue } from '../../domain/sim';
import type { IssueMethod, OrderMode } from '../../domain/types';
import { useCtx, useSim } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Icon, Seg, TermLink, TypeTile } from '../parts';

const ORDER_STATUS = { CREATED: '생성', RUNNING: '진행 중', RECEIVED: '입고 완료', CLOSED: '마감' } as const;

export function SimSettingsBar() {
  const s = useStore();
  return (
    <>
      <Seg<OrderMode> size="sm" label="오더 방식" value={s.orderMode} onChange={(v) => s.setSim({ orderMode: v })}
        options={[
          { value: 'staged', label: '반제품 입고', title: '단계마다 반제품을 입고하고 다음 오더에 투입' },
          { value: 'single', label: '단일 오더', title: '한 오더에서 전 공정, 중간품은 재공' },
        ]} />
      <Seg<IssueMethod> size="sm" label="자재 투입 방식" value={s.issue} onChange={(v) => s.setSim({ issue: v })}
        options={[
          { value: 'preissue', label: '선불출', title: '작업 전에 계획량 전부를 불출' },
          { value: 'byop', label: '공정별 투입', title: '공정마다 실제 사용량을 불출' },
          { value: 'backflush', label: '백플러시', title: '실적 등록 시 표준량을 자동 차감' },
        ]} />
      <label className="field" title="중량·부피로 쓰는 원자재와 소모품의 실제 사용량이 BOM 계획량과 얼마나 다른지">
        실사용
        <select value={s.usageVar} onChange={(e) => s.setSim({ usageVar: Number(e.target.value) })}>
          {[-0.05, 0, 0.05, 0.1].map((v) => (
            <option key={v} value={v}>
              {v === 0 ? '계획대로' : `${v > 0 ? '+' : '−'}${Math.abs(v * 100)}%`}
            </option>
          ))}
        </select>
      </label>
      <label className="field" title="실제 작업시간이 표준시간과 얼마나 다른지">
        작업시간
        <select value={s.timeVar} onChange={(e) => s.setSim({ timeVar: Number(e.target.value) })}>
          {[-0.1, 0, 0.1, 0.2].map((v) => (
            <option key={v} value={v}>
              {v === 0 ? '표준대로' : `${v > 0 ? '+' : '−'}${Math.abs(v * 100)}%`}
            </option>
          ))}
        </select>
      </label>
      <label className="field" title="최종 오더의 검사 공정에서 발견되는 불량 수량">
        불량
        <input type="number" min={0} max={s.qty} value={s.defects} onChange={(e) => s.setSim({ defects: Math.max(0, Math.min(s.qty, Number(e.target.value) || 0)) })} />
      </label>
    </>
  );
}

const FLOW: Loc[] = ['SUP', 'RM', 'LINE', 'SF', 'FG', 'CUST'];

export function SimView() {
  const ctx = useCtx(useStore((s) => s.orderMode));
  const { sim, cursor, state, prev, event } = useSim();
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const showConcept = useStore((s) => s.showConcept);
  const set = useStore((s) => s.set);

  const lines = stockLines(state);
  const delta = (key: string) => (state.stock[key] ?? 0) - (prev.stock[key] ?? 0);
  const prevLines = stockLines(prev).filter((l) => state.stock[`${l.item}|${l.loc}|${l.status}`] === undefined);
  const byLoc = (loc: Loc) => [...lines, ...prevLines.map((l) => ({ ...l, qty: 0 }))].filter((l) => l.loc === loc);
  const orders = Object.values(state.orders);
  const wipTotal = orders.reduce((s, o) => s + wipValue(o), 0);
  const invValue = lines.filter((l) => ['RM', 'SF', 'FG', 'VEND'].includes(l.loc)).reduce((s, l) => s + l.qty * total(sim.std.get(l.item) ?? { material: itemOf(ctx, l.item).price ?? 0, labor: 0, overhead: 0, subcon: 0 }), 0);

  const box = (loc: Loc, extra?: React.ReactNode) => {
    const rows = byLoc(loc);
    const cls = ['locbox', `loc-${loc}`];
    if (event?.from === loc && event.to !== loc) cls.push('src');
    if (event?.to === loc) cls.push('dst');
    return (
      <div className={cls.join(' ')} key={loc}>
        <header>
          <b>{LOC_LABEL[loc]}</b>
          <span>{rows.filter((r) => r.qty).length ? `${rows.filter((r) => r.qty).length}종` : ''}</span>
        </header>
        {extra}
        <ul>
          {rows.map((l) => {
            const it = itemOf(ctx, l.item);
            const key = `${l.item}|${l.loc}|${l.status}`;
            const d = delta(key);
            return (
              <li key={key} className={`${d ? 'chg' : ''}${select === l.item ? ' sel' : ''}`} onClick={() => selectItem(l.item)}>
                <TypeTile type={it.type} size={16} />
                <span className="nm">{it.name}</span>
                {l.status !== 'OK' && <span className={`st st-${l.status}`}>{STATUS_LABEL[l.status]}</span>}
                <span className="q">
                  {fmt(l.qty)} <i>{it.uom}</i>
                </span>
                {d !== 0 && <span className={`d ${d > 0 ? 'up' : 'dn'}`}>{signed(d)}</span>}
              </li>
            );
          })}
          {!rows.length && !extra && <li className="none">비어 있음</li>}
        </ul>
      </div>
    );
  };

  const wipBox = (
    <div className={`locbox loc-LINE${event?.to === 'LINE' ? ' dst' : ''}${event?.from === 'LINE' && event.to !== 'LINE' ? ' src' : ''}`} key="LINE">
      <header>
        <b>
          <TermLink k="st.wip">{LOC_LABEL.LINE}</TermLink>
        </b>
        <span>재공원가 {wonShort(wipTotal)}</span>
      </header>
      <ul className="orders">
        {orders.map((o) => {
          const meta = sim.orders.find((m) => m.id === o.id)!;
          const it = itemOf(ctx, o.item);
          const active = event?.order === o.id;
          return (
            <li key={o.id} className={`ord${active ? ' chg' : ''}${o.status === 'CLOSED' ? ' done' : ''}`} onClick={() => selectItem(o.item)}>
              <div className="ord-top">
                <b>{o.id}</b>
                <span className="nm">{it.name} {fmt(o.qty)} {it.uom}</span>
                <span className="pill">{ORDER_STATUS[o.status]}</span>
              </div>
              {meta.spec.ops.length > 0 && (
                <div className="ord-ops" title="공정 진행: 채워진 칸이 실적 등록을 마친 공정">
                  {meta.spec.ops.map((op, i) => (
                    <span key={op.seq} className={i < o.opsDone ? 'done' : i === o.opsDone && o.status === 'RUNNING' ? 'cur' : ''} title={`${op.seq} ${op.name}`}>
                      {op.seq}
                    </span>
                  ))}
                </div>
              )}
              <div className="ord-foot">
                {o.status === 'RUNNING' ? `재공 ${fmt(o.wipQty)} ${it.uom}` : o.status === 'CREATED' ? '착수 전' : `양품 ${fmt(o.good)} ${it.uom}`}
                {o.scrap > 0 ? ` · 손실 ${fmt(o.scrap)}` : ''}
                <i>{o.status === 'CLOSED' ? `차이 ${signed(Math.round(o.variance?.total ?? 0), wonShort)}` : `재공 ${wonShort(wipValue(o))}`}</i>
              </div>
            </li>
          );
        })}
        {!orders.length && <li className="none">아직 생산오더가 없습니다. BOM 은 기준정보일 뿐, 등록만으로는 아무 재고도 움직이지 않습니다.</li>}
      </ul>
    </div>
  );

  return (
    <div className="view">
      <div className="toolbar">
        <SimSettingsBar />
      </div>
      <div className="view-body sim">
        <div className={`evbanner${event ? '' : ' idle'}`}>
          {event ? (
            <>
              <span className="n">#{event.n + 1}</span>
              <span className="day">D+{event.day}</span>
              <button className="mv" onClick={() => showConcept(`mv.${event.type}`)} title="이 트랜잭션 유형 설명 보기">
                {MV_LABEL[event.type]}
              </button>
              <b>{event.title}</b>
              {event.from && event.to && event.from !== event.to && (
                <span className="route">
                  {LOC_LABEL[event.from]} <Icon name="right" size={11} /> {LOC_LABEL[event.to]}
                </span>
              )}
              <span className="dt">{event.detail}</span>
            </>
          ) : (
            <>
              <b>시작 상태</b>
              <span className="dt">
                기초 재고만 있습니다. 아래 재생 버튼이나 「한 단계」를 누르면 트랜잭션이 하나씩 일어나며 재고·재공·원가가 변합니다. (총 {sim.events.length}건)
              </span>
              <button className="btn sm" onClick={() => set({ playing: true })}>
                <Icon name="play" size={11} /> 재생
              </button>
            </>
          )}
        </div>
        <div className="board">
          {FLOW.map((loc) => (loc === 'LINE' ? wipBox : box(loc)))}
        </div>
        <div className="board sub">
          {box('VEND')}
          {box('SCRAP')}
          <div className="locbox totals">
            <header>
              <b>금액 요약</b>
              <span>표준원가 기준</span>
            </header>
            <dl>
              <div><dt>창고 재고</dt><dd>{wonShort(invValue)}</dd></div>
              <div><dt>재공 (WIP)</dt><dd>{wonShort(wipTotal)}</dd></div>
              <div><dt>오더 원가차이 누계</dt><dd>{signed(Math.round(orders.reduce((s, o) => s + (o.status === 'CLOSED' ? o.variance?.total ?? 0 : 0), 0)), wonShort)}</dd></div>
              <div><dt>구매가격차이</dt><dd>{signed(Math.round(state.ppv), wonShort)}</dd></div>
              <div><dt>실사 조정</dt><dd>{signed(Math.round(state.adjust), wonShort)}</dd></div>
            </dl>
            <p className="note">진행 {cursor} / {sim.events.length}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
