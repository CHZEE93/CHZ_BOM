import { useEffect, useMemo, useRef } from 'react';
import { BUSINESS_FLOW } from '../data/systems';
import { buildOrderSpec, flatList, flatten, isHighlighted, itemOf, orderItems, walk, whereUsed } from '../domain/bom';
import { rollup, total } from '../domain/cost';
import { MV_LABEL, PROC_LABEL, TYPE_LABEL, TYPE_ORDER, fmt, signed, won } from '../domain/format';
import { LOC_LABEL, STATUS_LABEL } from '../domain/sim';
import { getExplosion } from '../state/compute';
import { useCtx, useExplosion, useMrp, usePlayback, useSim } from '../state/hooks';
import { useStore } from '../state/store';
import { Icon, Kv } from './parts';
import { useLotGraph } from './views/LotView';
import { useCompare } from './views/TreeView';

const KIND = { MAKE: '생산', BUY: '구매', SUBCON: '외주', BLOW: '전개' } as const;

function ExplosionTable() {
  const ctx = useCtx();
  const ex = useExplosion();
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const highlight = useStore((s) => s.highlight);
  const types = useStore((s) => s.highlightTypes);
  const level = useStore((s) => s.level);
  const rows = flatList(ex).filter((n) => !n.excluded);
  // 트리에서 강조한 품목은 표에서도 같은 줄만 진하게 둔다
  const parentOf = new Map<string, string>();
  walk(ex, (n, p) => p && parentOf.set(n.key, p.item));
  return (
    <table className="grid">
      <thead>
        <tr>
          <th>레벨</th><th>품번</th><th>품명</th><th>유형</th><th>조달</th><th className="num">상위 1단위당</th><th className="num">필요 수량</th><th>계산 과정</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((n) => {
          const it = itemOf(ctx, n.item);
          return (
            <tr key={n.key} className={`${select === n.item ? 'sel' : ''}${isHighlighted({ highlight, types, level }, n.item, it.type, n.level, parentOf.get(n.key)) ? '' : ' dim'}`} onClick={() => selectItem(n.item)}>
              <td className="mono">{'·'.repeat(n.level)}{n.level}</td>
              <td className="mono">{it.id}</td>
              <td>{it.name}</td>
              <td><span className={`dot t-${it.type}`} />{TYPE_LABEL[it.type]}</td>
              <td>{PROC_LABEL[it.procurement]}</td>
              <td className="num">{n.level ? (n.line?.fixed ? '고정' : fmt(n.per)) : ''}</td>
              <td className="num"><b>{fmt(n.req)}</b> {it.uom}</td>
              <td className="calc">{n.level ? n.calc.join('  →  ') : '생산 목표 수량'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function FlatTable() {
  const ctx = useCtx();
  const ex = useExplosion();
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const rows = useMemo(
    () => flatten(ex).sort((a, b) => TYPE_ORDER.indexOf(itemOf(ctx, a.item).type) - TYPE_ORDER.indexOf(itemOf(ctx, b.item).type) || a.item.localeCompare(b.item)),
    [ex, ctx],
  );
  return (
    <table className="grid">
      <thead>
        <tr><th>품번</th><th>품명</th><th>유형</th><th>조달</th><th className="num">총 소요량</th><th className="num">경로 수</th><th>레벨</th><th>구분</th><th className="num">현재고</th></tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const it = itemOf(ctx, r.item);
          return (
            <tr key={r.item} className={select === r.item ? 'sel' : ''} onClick={() => selectItem(r.item)}>
              <td className="mono">{it.id}</td>
              <td>{it.name}</td>
              <td><span className={`dot t-${it.type}`} />{TYPE_LABEL[it.type]}</td>
              <td>{PROC_LABEL[it.procurement]}</td>
              <td className="num"><b>{fmt(r.total)}</b> {it.uom}</td>
              <td className="num">{r.count}</td>
              <td className="mono">{r.levels.sort().map((l) => `L${l}`).join(' ')}</td>
              <td>{r.blown ? '전개 (재고 없음)' : r.leaf ? '최하위 (조달 대상)' : '중간 품목'}</td>
              <td className="num">{r.blown ? '–' : fmt(ctx.stock.get(r.item)?.onHand ?? 0)}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function WhereUsedTable() {
  const ctx = useCtx();
  const select = useStore((s) => s.select);
  const target = select && ctx.items.has(select) ? select : ctx.root;
  const rows = useMemo(() => flatList(whereUsed(ctx, target)).filter((n) => n.level > 0), [ctx, target]);
  const origin = itemOf(ctx, target);
  if (!rows.length) return <p className="tbl-note">{origin.name} 을(를) 구성품으로 쓰는 상위 품목이 없습니다.</p>;
  return (
    <table className="grid">
      <thead>
        <tr><th>단계</th><th>사용처 품번</th><th>사용처 품명</th><th>유형</th><th className="num">사용처 1단위당 (직속)</th><th className="num">사용처 1단위당 {origin.name} 누적</th><th>의미</th></tr>
      </thead>
      <tbody>
        {rows.map((n) => {
          const it = itemOf(ctx, n.item);
          return (
            <tr key={n.key}>
              <td className="mono">+{n.level}</td>
              <td className="mono">{it.id}</td>
              <td>{it.name}</td>
              <td><span className={`dot t-${it.type}`} />{TYPE_LABEL[it.type]}</td>
              <td className="num">{fmt(n.per)}</td>
              <td className="num"><b>{fmt(n.req)}</b> {origin.uom}</td>
              <td className="calc">{origin.name} 이(가) 바뀌거나 끊기면 {it.name} 이(가) 영향을 받습니다.</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CompareTables() {
  const c = useCompare();
  const work = useStore((s) => s.work);
  const qty = useStore((s) => s.qty);
  const impact = useMemo(() => {
    if (!c || !c.structural) return null;
    const a = new Map(flatten(c.lt).map((r) => [r.item, r.total]));
    const b = new Map(flatten(c.rt).map((r) => [r.item, r.total]));
    const items = [...new Set([...a.keys(), ...b.keys()])].filter((i) => Math.abs((a.get(i) ?? 0) - (b.get(i) ?? 0)) > 1e-9);
    const ca = total(rollup(c.left, c.left.root, qty).unit.get(c.left.root)!);
    const cb = total(rollup(c.right, c.right.root, qty).unit.get(c.right.root)!);
    return { a, b, items, ca, cb };
  }, [c, qty]);
  if (!c) return <p className="tbl-note">비교 대상이 없습니다.</p>;
  if (!c.structural) {
    const name = (id: string, ctx = c.left) => itemOf(ctx, id).name;
    return (
      <div className="split">
        <div>
          <h5>{c.leftLabel} 에만 있는 품목 ({c.onlyLeft.length})</h5>
          <table className="grid">
            <tbody>
              {c.onlyLeft.map((i) => (
                <tr key={i}><td className="mono">{i}</td><td>{name(i)}</td><td className="calc">{itemOf(c.left, i).note ?? ''}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <div>
          <h5>M-BOM 에만 있는 품목 ({c.onlyRight.length})</h5>
          <table className="grid">
            <tbody>
              {c.onlyRight.map((i) => {
                const it = itemOf(c.right, i);
                return (
                  <tr key={i}><td className="mono">{i}</td><td>{it.name}</td><td><span className={`dot t-${it.type}`} />{TYPE_LABEL[it.type]}</td>
                    <td className="calc">{it.type === 'RAW' ? '설계는 완성 부품만 다루고, 소재는 제조에서 정합니다' : it.type === 'PHANTOM' ? '제조·불출 편의를 위한 묶음' : it.type === 'PACKAGING' || it.type === 'CONSUMABLE' ? '제조·출하 단계에서만 필요' : '제조 순서에 맞춘 조립 단위'}</td></tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  const eco = work.eco;
  const im = impact!;
  const dropped = im.items.filter((i) => (im.b.get(i) ?? 0) === 0);
  const added = im.items.filter((i) => (im.a.get(i) ?? 0) === 0);
  return (
    <div className="split three">
      <div>
        <h5>BOM 라인 변경 ({c.diffs.length})</h5>
        <table className="grid">
          <thead><tr><th>상위</th><th>하위</th><th>변경</th><th className="num">전 → 후</th></tr></thead>
          <tbody>
            {c.diffs.map((d, i) => (
              <tr key={i}>
                <td>{itemOf(c.right, d.parent).name}</td>
                <td>{itemOf(c.right, d.child).name}</td>
                <td><span className={`chg-${d.kind}`}>{d.kind === 'added' ? '추가' : d.kind === 'removed' ? '삭제' : '수량 변경'}</span></td>
                <td className="num">{d.from !== undefined ? fmt(d.from) : '–'} → {d.to !== undefined ? fmt(d.to) : '–'}</td>
              </tr>
            ))}
            {!c.diffs.length && <tr><td colSpan={4} className="calc">달라진 라인이 없습니다. BOM 구조 탭에서 BOM 편집을 켜고 구성을 바꿔 보세요.</td></tr>}
          </tbody>
        </table>
      </div>
      <div>
        <h5>자재 소요량 영향 ({fmt(qty)} 생산 기준)</h5>
        <table className="grid">
          <thead><tr><th>품목</th><th className="num">변경 전</th><th className="num">변경 후</th><th className="num">증감</th><th className="num">현재고</th></tr></thead>
          <tbody>
            {im.items.map((i) => {
              const it = itemOf(c.right, i);
              const a = im.a.get(i) ?? 0;
              const b = im.b.get(i) ?? 0;
              return (
                <tr key={i}>
                  <td>{it.name}</td><td className="num">{fmt(a)}</td><td className="num">{fmt(b)}</td>
                  <td className="num"><b>{signed(b - a)}</b></td><td className="num">{fmt(c.right.stock.get(i)?.onHand ?? 0)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div>
        <h5>변경이 미치는 범위</h5>
        <Kv rows={[
          ['기존 생산오더', `오더를 만들 때 복사해 둔 ${c.leftLabel.replace('변경 전 · ', '')} BOM 으로 끝까지 생산합니다. 기준정보가 바뀌어도 진행 중인 오더는 그대로입니다.`],
          ['신규 생산오더', eco && c.leftLabel.startsWith('변경 전') ? `유효 시작일 ${eco.effectiveFrom} 이후 생성분부터 Rev ${eco.toRev} 를 씁니다.` : '새 버전의 유효 시작일 이후 생성분부터 새 BOM 을 씁니다.'],
          ['구매계획', `새로 필요한 품목 ${added.length}종${added.length ? ` (${added.map((i) => itemOf(c.right, i).name).join(', ')})` : ''}, 더 이상 쓰지 않는 품목 ${dropped.length}종. 미입고 발주는 수량 조정이나 취소를 검토합니다.`],
          ['자재소요량', `${im.items.length}개 품목의 소요량이 달라져 MRP 를 다시 돌려야 합니다.`],
          ['기존 재고', dropped.length ? `${dropped.map((i) => `${itemOf(c.right, i).name} ${fmt(c.right.stock.get(i)?.onHand ?? 0)}`).join(', ')} 의 잔여 재고를 소진·대체·폐기 중 어떻게 할지 정해야 합니다.` : '쓰지 않게 되는 품목이 없습니다.'],
          ['제조원가', `단위원가 ${won(im.ca)} → ${won(im.cb)} (${signed(Math.round(im.cb - im.ca), won)}). 표준원가를 다시 계산해야 합니다.`],
          ['LOT 추적', '이미 생산된 LOT 의 계보는 그때 실제로 투입한 대로 남습니다. 변경 이후 LOT 부터 새 구성이 기록됩니다.'],
        ]} />
      </div>
    </div>
  );
}

function RoutingTable() {
  const orderMode = useStore((s) => s.orderMode);
  const qty = useStore((s) => s.qty);
  const ctx = useCtx(orderMode);
  const rows = useMemo(() => {
    const ex = getExplosion(ctx, ctx.root, qty, true, true, false);
    const need = new Map<string, number>();
    walk(ex, (n) => need.set(n.item, (need.get(n.item) ?? 0) + n.start));
    return orderItems(ctx, ctx.root).flatMap((id, li) => {
      const spec = buildOrderSpec(ctx, id);
      const q = need.get(id) ?? 0;
      return spec.ops.map((op) => ({ li, id, q, op, comps: spec.comps.filter((c) => c.op === op.seq) }));
    });
  }, [ctx, qty]);
  return (
    <table className="grid">
      <thead>
        <tr>
          <th>오더</th><th>생산 품목</th><th>순번</th><th>공정</th><th>작업장</th><th className="num">준비(분)</th><th className="num">작업(분/단위)</th>
          <th className="num">대기</th><th className="num">이동</th><th className="num">수율</th><th className="num">소요시간</th><th className="num">부하(일)</th><th>투입 자재</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const w = ctx.wcs.get(r.op.wc);
          const mins = r.op.setup + r.op.run * r.q;
          return (
            <tr key={`${r.id}-${r.op.seq}`}>
              <td className="mono">{r.li + 1}</td>
              <td>{itemOf(ctx, r.id).name} <span className="muted">{fmt(r.q)}</span></td>
              <td className="mono">{r.op.seq}</td>
              <td>{r.op.name}{r.op.inspect ? ' · 검사' : ''}</td>
              <td>{w?.name ?? r.op.wc}</td>
              <td className="num">{fmt(r.op.setup)}</td>
              <td className="num">{fmt(r.op.run, 2)}</td>
              <td className="num">{r.op.queue || '–'}</td>
              <td className="num">{r.op.move || '–'}</td>
              <td className="num">{r.op.yield < 1 ? `${fmt(r.op.yield * 100, 1)}%` : '100%'}</td>
              <td className="num"><b>{fmt(mins / 60, 1)}</b>h</td>
              <td className="num">{fmt(mins / (w?.capacity ?? 480), 2)}</td>
              <td className="calc">{r.comps.map((c) => itemOf(ctx, c.item).name).join(', ') || '–'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function MrpTable() {
  const orderMode = useStore((s) => s.orderMode);
  const ctx = useCtx(orderMode);
  const mrp = useMrp();
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const day = (d: number) => `D${d >= 0 ? '+' : '−'}${Math.abs(d)}`;
  return (
    <table className="grid">
      <thead>
        <tr>
          <th>LLC</th><th>품번</th><th>품명</th><th>구분</th><th className="num">총소요량</th><th className="num">현재고</th><th className="num">예약</th>
          <th className="num">안전재고</th><th className="num">입고예정</th><th className="num">가용재고</th><th className="num">순소요량</th><th className="num">계획오더</th><th>수량 규칙</th><th>필요일</th><th>착수·발주</th>
        </tr>
      </thead>
      <tbody>
        {mrp.rows.map((r) => {
          const it = itemOf(ctx, r.item);
          const blow = r.kind === 'BLOW';
          return (
            <tr key={r.item} className={`${select === r.item ? 'sel' : ''}${blow ? ' muted-row' : ''}`} onClick={() => selectItem(r.item)}>
              <td className="mono">{r.llc}</td>
              <td className="mono">{it.id}</td>
              <td>{it.name}</td>
              <td>{KIND[r.kind]}</td>
              <td className="num">{fmt(r.gross)}</td>
              <td className="num">{blow ? '–' : fmt(r.onHand)}</td>
              <td className="num">{blow || !r.reserved ? '–' : fmt(r.reserved)}</td>
              <td className="num">{blow || !r.safety ? '–' : fmt(r.safety)}</td>
              <td className="num">{blow || !r.onOrder ? '–' : fmt(r.onOrder)}</td>
              <td className="num">{blow ? '–' : fmt(r.available)}</td>
              <td className="num"><b>{fmt(r.net)}</b></td>
              <td className="num">{blow ? '상위로 전개' : r.planned > 0 ? <b className="plan">{fmt(r.planned)} {it.uom}</b> : '없음'}</td>
              <td className="calc">{r.planned > 0 ? r.lotNote : ''}</td>
              <td className="mono">{day(r.due)}</td>
              <td className={`mono${r.planned > 0 && r.release < 0 ? ' late' : ''}`}>{r.planned > 0 && !blow ? day(r.release) : '–'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function EventTable() {
  const ctx = useCtx(useStore((s) => s.orderMode));
  const { sim, cursor } = useSim();
  const setCursor = useStore((s) => s.setCursor);
  const showConcept = useStore((s) => s.showConcept);
  const cur = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    cur.current?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);
  return (
    <table className="grid events">
      <thead>
        <tr><th>번호</th><th>일자</th><th>유형</th><th>오더</th><th>품목</th><th className="num">수량</th><th>출발 → 도착</th><th>LOT</th><th className="num">금액</th><th>내용</th></tr>
      </thead>
      <tbody>
        {sim.events.map((e) => {
          const it = e.item ? itemOf(ctx, e.item) : undefined;
          const lots = [...(e.lots?.map((l) => l.lot) ?? []), ...(e.newLots ?? [])];
          return (
            <tr key={e.n} ref={e.n === cursor - 1 ? cur : undefined} className={e.n === cursor - 1 ? 'cur' : e.n >= cursor ? 'future' : ''} onClick={() => setCursor(e.n + 1)}>
              <td className="mono">{e.n + 1}</td>
              <td className="mono">D+{e.day}</td>
              <td>
                <button className={`mvchip mv-${e.type}`} onClick={(ev) => { ev.stopPropagation(); setCursor(e.n + 1); showConcept(`mv.${e.type}`); }}>
                  {MV_LABEL[e.type]}
                </button>
              </td>
              <td className="mono">{e.order ?? ''}</td>
              <td>{it?.name ?? ''}</td>
              <td className="num">{e.qty !== undefined ? `${fmt(e.qty)} ${it?.uom ?? ''}` : ''}</td>
              <td>{e.from && e.to && e.from !== e.to ? `${LOC_LABEL[e.from].replace(' (재공)', '')} → ${LOC_LABEL[e.to].replace(' (재공)', '')}` : ''}</td>
              <td className="mono">{lots.slice(0, 2).join(', ')}{lots.length > 2 ? ` 외 ${lots.length - 2}` : ''}</td>
              <td className="num">{e.value !== undefined ? won(e.value) : ''}</td>
              <td className="calc">{e.title}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function ImpactTable() {
  const g = useLotGraph();
  const defectLot = useStore((s) => s.defectLot);
  return (
    <table className="grid">
      <thead><tr><th>LOT</th><th>품목</th><th className="num">남은 수량</th><th className="num">최초 수량</th><th>현재 위치</th><th>상태</th><th>조치</th></tr></thead>
      <tbody>
        {g.impacted.map((l) => (
          <tr key={l.id} className={l.id === defectLot ? 'cur' : ''}>
            <td className="mono">{l.id}</td>
            <td>{itemOf(g.ctx, l.item).name}</td>
            <td className="num">{fmt(l.qty)}</td>
            <td className="num">{fmt(l.orig)}</td>
            <td>{LOC_LABEL[l.loc]}</td>
            <td>{STATUS_LABEL[l.status]}</td>
            <td className="calc">
              {l.id === defectLot ? '불량 원인 LOT. 남은 재고를 보류하고 공급업체·공정을 조사합니다.' : l.loc === 'CUST' ? '이미 출하됨. 고객 통보와 회수(리콜) 대상입니다.' : l.qty > 0 ? '창고에 있음. 출하 보류 후 재검사합니다.' : '전량 다음 단계에 투입됨. 아래 단계 LOT 를 확인합니다.'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FlowTable() {
  const flowStep = useStore((s) => s.flowStep);
  const set = useStore((s) => s.set);
  return (
    <table className="grid events">
      <thead><tr><th>단계</th><th>업무</th><th>관련 시스템</th><th>성격</th><th>발생 트랜잭션</th><th>설명</th></tr></thead>
      <tbody>
        {BUSINESS_FLOW.map((f) => (
          <tr key={f.n} className={flowStep === f.n ? 'cur' : ''} onClick={() => set({ flowStep: f.n, system: undefined, flowSel: undefined })}>
            <td className="mono">{f.n}</td>
            <td><b>{f.title}</b></td>
            <td className="mono">{f.systems.join(' · ')}</td>
            <td><span className={`pill ${f.kind === 'master' ? 'master' : 'tx'}`}>{f.kind === 'master' ? '기준정보 참조' : '실적 발생'}</span></td>
            <td>{f.mv?.map((m) => MV_LABEL[m]).join(', ') ?? '–'}</td>
            <td className="calc">{f.desc}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Playback({ max, pos }: { max: number; pos: number }) {
  const playing = useStore((s) => s.playing);
  const speed = useStore((s) => s.speed);
  const tab = useStore((s) => s.tab);
  const set = useStore((s) => s.set);
  const step = useStore((s) => s.stepCursor);
  const atEnd = pos >= max;
  const reset = () => (tab === 'systems' ? set({ flowStep: undefined, playing: false }) : set({ cursor: 0, playing: false }));
  return (
    <div className="playback">
      <span className="pos">{pos} / {max}</span>
      <select value={speed} onChange={(e) => set({ speed: Number(e.target.value) })} aria-label="재생 속도">
        {[0.5, 1, 2, 4].map((v) => <option key={v} value={v}>{v}×</option>)}
      </select>
      <button onClick={() => step(-1)} disabled={pos <= 0} title="이전 단계 (←)"><Icon name="prev" /></button>
      <button className="primary" title="재생 / 일시 정지 (Space)"
        onClick={() => {
          if (atEnd && !playing) reset();
          set({ playing: !playing });
        }}>
        <Icon name={playing ? 'pause' : 'play'} /> {playing ? '일시 정지' : atEnd ? '처음부터' : '재생'}
      </button>
      <button onClick={() => step(1)} disabled={atEnd} title="한 단계 (→)">한 단계 <Icon name="next" /></button>
      {tab !== 'systems' && <button onClick={() => set({ cursor: max, playing: false })} disabled={atEnd} title="끝까지">끝까지</button>}
      <button onClick={reset} title="초기화"><Icon name="reset" /></button>
    </div>
  );
}

export function Ledger() {
  const tab = useStore((s) => s.tab);
  const treeMode = useStore((s) => s.treeMode);
  const defectLot = useStore((s) => s.defectLot);
  const flowStep = useStore((s) => s.flowStep);
  const { sim, cursor } = useSim();
  usePlayback(sim.events.length);
  const simTab = tab === 'sim' || tab === 'lot' || tab === 'cost';

  let title = '';
  let sub = '';
  let body: React.ReactNode = null;
  if (tab === 'tree') {
    if (treeMode === 'explosion') [title, sub, body] = ['소요량 전개표', '트리의 모든 경로를 한 줄씩. 행을 누르면 트리에서 같은 품목이 선택됩니다.', <ExplosionTable key="e" />];
    else if (treeMode === 'flat') [title, sub, body] = ['품목별 소요량 합계', '같은 품번은 한 줄로 합산', <FlatTable key="f" />];
    else if (treeMode === 'implosion') [title, sub, body] = ['사용처 목록 (Where-Used)', '선택한 품목이 들어가는 모든 상위 품목', <WhereUsedTable key="w" />];
    else [title, sub, body] = ['비교 결과', '구조 차이와 그 영향', <CompareTables key="c" />];
  } else if (tab === 'routing') [title, sub, body] = ['공정표', '오더별 공정과 표준시간, 공정별 투입 자재', <RoutingTable key="r" />];
  else if (tab === 'mrp') [title, sub, body] = ['MRP 계산표', '총소요량 → 순소요량 → 계획오더. 행을 누르면 우측에 계산 과정이 나옵니다.', <MrpTable key="m" />];
  else if (tab === 'systems') [title, sub, body] = ['생산 업무 흐름 13단계', '재생하면 단계마다 어느 시스템이 무엇을 주고받는지 강조됩니다.', <FlowTable key="s" />];
  else if (tab === 'lot' && defectLot) [title, sub, body] = ['불량 LOT 영향 범위', '정방향 추적으로 찾은 영향 LOT 와 조치', <ImpactTable key="i" />];
  else [title, sub, body] = ['수불 원장', '재고와 원가를 움직이는 트랜잭션. 행을 누르면 그 시점으로 이동합니다.', <EventTable key="v" />];

  return (
    <section className="ledger">
      <header>
        <h3>{title}</h3>
        <span className="sub">{sub}</span>
        <span className="spacer" />
        {simTab && <Playback max={sim.events.length} pos={cursor} />}
        {tab === 'systems' && <Playback max={13} pos={flowStep ?? 0} />}
      </header>
      <div className="ledger-body">{body}</div>
    </section>
  );
}
