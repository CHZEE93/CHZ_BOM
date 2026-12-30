import { useMemo } from 'react';
import { itemOf } from '../../domain/bom';
import { type CostNode, ELEMENT_KEYS, ELEMENT_LABEL, type Elements, total, volumeCurve } from '../../domain/cost';
import { fmt, signed, won, wonShort } from '../../domain/format';
import { type Variance, wipValue } from '../../domain/sim';
import type { CostMode } from '../../domain/types';
import { useCtx, useRollup, useSim, useStd } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Empty, Seg, TermLink, TypeTile } from '../parts';
import { SimSettingsBar } from './SimView';

function Legend() {
  return (
    <div className="legend">
      {ELEMENT_KEYS.map((k) => (
        <TermLink key={k} k={`cost.${k}`}>
          <i className={`sw el-${k}`} /> {ELEMENT_LABEL[k]}
        </TermLink>
      ))}
    </div>
  );
}

function Stack({ e, scale, title }: { e: Elements; scale: number; title?: string }) {
  return (
    <span className="stack" title={title}>
      {ELEMENT_KEYS.map((k) => (e[k] > 0 ? <i key={k} className={`el-${k}`} style={{ width: `${(e[k] / scale) * 100}%` }} /> : null))}
    </span>
  );
}

function RollupChart() {
  const ctx = useCtx();
  const r = useRollup();
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const qty = useStore((s) => s.qty);
  const rows = useMemo(() => {
    const out: CostNode[] = [];
    const visit = (n: CostNode) => {
      out.push(n);
      n.children.forEach(visit);
    };
    visit(r.root);
    return out;
  }, [r]);
  const top = r.root.unit;
  const topTotal = total(top);
  const maxShare = Math.max(...rows.map((n) => total(n.share)), 1);
  const root = itemOf(ctx, ctx.root);
  return (
    <div className="cost-rollup">
      <div className="cost-head">
        <div className="hero">
          <span>단위당 제조원가 ({fmt(qty)} {root.uom} 생산 기준)</span>
          <b>{won(topTotal)}</b>
        </div>
        <div className="hero-bar">
          <Stack e={top} scale={topTotal} />
          <div className="hero-parts">
            {ELEMENT_KEYS.map((k) => (
              <span key={k}>
                <i className={`sw el-${k}`} /> {ELEMENT_LABEL[k]} <b>{won(top[k])}</b> <em>{fmt((top[k] / topTotal) * 100, 1)}%</em>
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="cr-table">
        <div className="cr-row head">
          <span>품목 (BOM 계층)</span>
          <span className="num">소요량</span>
          <span className="num" title="하위 품목까지 포함한 이 품목 1단위의 원가">누적 단위원가</span>
          <span>이 단계에서 더해지는 원가 → 완제품 1단위 기여분</span>
          <span className="num">기여</span>
        </div>
        {rows.map((n) => {
          const it = itemOf(ctx, n.item);
          const sh = total(n.share);
          return (
            <button key={n.key} className={`cr-row${select === n.item ? ' sel' : ''}`} onClick={() => selectItem(n.item)}>
              <span className="nm" style={{ paddingLeft: n.level * 16 }}>
                <TypeTile type={it.type} size={18} />
                {it.name}
              </span>
              <span className="num">
                {fmt(n.req / qty)} {it.uom}
              </span>
              <span className="num">{won(total(n.unit))}</span>
              <span className="bar">
                <Stack e={n.share} scale={maxShare}
                  title={ELEMENT_KEYS.filter((k) => n.share[k]).map((k) => `${ELEMENT_LABEL[k]} ${won(n.share[k])}`).join(' · ') || '이 단계에서 더해지는 원가 없음'} />
              </span>
              <span className="num">
                {sh ? won(sh) : '–'}
                {sh ? <em> {fmt((sh / topTotal) * 100, 1)}%</em> : null}
              </span>
            </button>
          );
        })}
      </div>
      <p className="note">
        막대는 각 품목 단계에서 새로 생기는 원가만 그립니다. 구매품은 구매단가, 제조품은 그 품목의 가공비(노무비·간접비)입니다. 그래서 모든 막대를 더하면 완제품 단위원가와 정확히 같고, 반제품 원가가 두 번 세어지지 않습니다.
      </p>
    </div>
  );
}

function VarianceChart() {
  const ctx = useCtx();
  const { sim } = useSim();
  const last = sim.states[sim.states.length - 1];
  const orders = Object.values(last.orders);
  const top = orders.find((o) => o.item === ctx.root);
  if (!top) return <Empty>생산오더가 없습니다. 재고로 모두 충당되는 수량입니다.</Empty>;
  const sum = (f: (v: Variance) => number) => orders.reduce((s, o) => s + (o.variance ? f(o.variance) : 0), 0);
  const parts: { key: string; label: string; value: number; hint: string }[] = [
    { key: 'var.usage', label: '자재 사용량 차이', value: sum((v) => v.usage), hint: '(실제 불출량 − 표준 소요량) × 표준단가' },
    { key: 'var.time', label: '작업시간 차이', value: sum((v) => v.time), hint: '(실제 시간 − 표준 시간) × 임률·배부율' },
    { key: 'var.scrap', label: '불량·수율 차이', value: sum((v) => v.scrap), hint: '계획보다 덜 나온 양품 × 표준원가' },
    { key: 'var.lot', label: '로트 크기·기타', value: sum((v) => v.other), hint: '준비시간 희석, 수량 올림, 재고 충당분 등' },
    { key: 'var.price', label: '구매가격 차이', value: last.ppv, hint: '(실제 단가 − 표준 단가) × 입고 수량. 오더가 아니라 구매입고에서 생깁니다.' },
  ];
  const stdOut = top.out;
  const totalVar = sum((v) => v.total);
  const max = Math.max(...parts.map((p) => Math.abs(p.value)), 1);
  return (
    <div className="cost-var">
      <div className="tiles">
        <div className="stat">
          <span><TermLink k="cost.standard">표준원가</TermLink> (완제품 입고 기준)</span>
          <b>{won(stdOut)}</b>
          <em>양품 {fmt(top.good)} × {won(top.good ? stdOut / top.good : 0)}</em>
        </div>
        <div className="stat">
          <span><TermLink k="cost.actual">실제원가</TermLink></span>
          <b>{won(stdOut + totalVar)}</b>
          <em>표준원가 + 전 오더 원가차이</em>
        </div>
        <div className={`stat ${totalVar > 0.5 ? 'bad' : 'good'}`}>
          <span>오더 원가차이 합계</span>
          <b>{signed(Math.round(totalVar), won)}</b>
          <em>{stdOut ? `표준 대비 ${signed((totalVar / stdOut) * 100, (x) => fmt(x, 2))}%` : ''} · {totalVar > 0.5 ? '불리' : '유리 또는 없음'}</em>
        </div>
      </div>
      <div className="diverge" role="img" aria-label="원가 차이 분해">
        {parts.map((p) => (
          <div className="dv-row" key={p.key} title={p.hint}>
            <span className="dv-label">
              <TermLink k={p.key}>{p.label}</TermLink>
            </span>
            <span className="dv-track">
              <i className="axis" />
              {Math.abs(p.value) > 0.5 && (
                <i className={`dv-bar ${p.value > 0 ? 'pos' : 'neg'}`} style={{ width: `${(Math.abs(p.value) / max) * 48}%`, [p.value > 0 ? 'left' : 'right']: '50%' }} />
              )}
            </span>
            <span className="num">{signed(Math.round(p.value), won)}</span>
          </div>
        ))}
        <div className="dv-axis">
          <span>◀ 유리 (계획보다 적게 듦)</span>
          <span>0</span>
          <span>불리 (계획보다 많이 듦) ▶</span>
        </div>
      </div>
      <table className="grid">
        <thead>
          <tr>
            <th>오더</th><th>품목</th><th className="num">양품</th><th className="num">실제 투입</th><th className="num">입고 대체 (표준)</th>
            <th className="num">차이</th><th className="num">사용량</th><th className="num">시간</th><th className="num">불량·수율</th><th className="num">기타</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((o) => (
            <tr key={o.id}>
              <td className="mono">{o.id}</td>
              <td>{itemOf(ctx, o.item).name}</td>
              <td className="num">{fmt(o.good)}</td>
              <td className="num">{won(total(o.cost))}</td>
              <td className="num">{won(o.out)}</td>
              <td className="num"><b>{signed(Math.round(o.variance?.total ?? 0), won)}</b></td>
              <td className="num">{signed(Math.round(o.variance?.usage ?? 0), won)}</td>
              <td className="num">{signed(Math.round(o.variance?.time ?? 0), won)}</td>
              <td className="num">{signed(Math.round(o.variance?.scrap ?? 0), won)}</td>
              <td className="num">{signed(Math.round(o.variance?.other ?? 0), won)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="note">
        재고는 표준원가로 평가하고 차이는 오더 정산 때 한꺼번에 드러나는 방식(표준원가 계산)을 가정했습니다. 실제원가 계산을 쓰는 회사는 차이를 재고와 매출원가에 다시 배부합니다. 구체적인 분개와 처리 방식은 회사의 회계정책과 ERP 설정에 따라 다릅니다.
        {last.adjust ? ` 재고실사 조정 ${signed(Math.round(last.adjust), won)} 은 오더가 아니라 재고 차이로 처리됩니다.` : ''}
      </p>
    </div>
  );
}

const CW = 760;
const CH = 280;
const M = { l: 70, r: 24, t: 24, b: 40 };

function VolumeChart() {
  const ctx = useCtx();
  const qty = useStore((s) => s.qty);
  const setQty = useStore((s) => s.setQty);
  const base = ctx.sc.defaultQty;
  const pts = useMemo(() => {
    const qs = [...new Set([0.1, 0.2, 0.5, 1, 2, 5, 10].map((m) => Math.max(1, Math.round(base * m))).concat(qty))].sort((a, b) => a - b);
    return volumeCurve(ctx, ctx.root, qs).map((p) => ({ qty: p.qty, unit: p.unit, total: total(p.unit) }));
  }, [ctx, base, qty]);
  const lo = Math.min(...pts.map((p) => p.total));
  const hi = Math.max(...pts.map((p) => p.total));
  const pad = (hi - lo) * 0.15 || hi * 0.05;
  const y0 = Math.max(0, lo - pad);
  const y1 = hi + pad;
  const x = (i: number) => M.l + (i / Math.max(1, pts.length - 1)) * (CW - M.l - M.r);
  const y = (v: number) => CH - M.b - ((v - y0) / (y1 - y0)) * (CH - M.t - M.b);
  const ticks = Array.from({ length: 5 }, (_, i) => y0 + ((y1 - y0) * i) / 4);
  const root = itemOf(ctx, ctx.root);
  const cur = pts.find((p) => p.qty === qty)!;
  const first = pts[0];
  const lastP = pts[pts.length - 1];
  return (
    <div className="cost-chart">
      <h4>생산 수량에 따른 단위당 제조원가</h4>
      <p className="sub">
        가로축은 한 번에 생산하는 수량({root.uom})입니다. 점을 누르면 그 수량으로 바뀝니다. 세로축은 표시 범위를 좁혀 변화를 키워 보였습니다(0에서 시작하지 않음).
      </p>
      <svg viewBox={`0 0 ${CW} ${CH}`} className="chart">
        {ticks.map((t, i) => (
          <g key={i}>
            <line className="gridline" x1={M.l} x2={CW - M.r} y1={y(t)} y2={y(t)} />
            <text className="axis-t" x={M.l - 8} y={y(t) + 4} textAnchor="end">{wonShort(t)}</text>
          </g>
        ))}
        <path className="series" d={pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)} ${y(p.total)}`).join('')} />
        {pts.map((p, i) => (
          <g key={p.qty} className={`pt${p.qty === qty ? ' cur' : ''}`} onClick={() => setQty(p.qty)}>
            <rect className="hit" x={x(i) - 22} y={M.t} width={44} height={CH - M.t - M.b} />
            <circle cx={x(i)} cy={y(p.total)} r={p.qty === qty ? 6 : 4} />
            <text className="axis-t" x={x(i)} y={CH - M.b + 18} textAnchor="middle">{fmt(p.qty)}</text>
            <title>{`${fmt(p.qty)} ${root.uom} 생산 시 단위원가 ${won(p.total)} (재료 ${won(p.unit.material)} · 노무 ${won(p.unit.labor)} · 간접 ${won(p.unit.overhead)})`}</title>
          </g>
        ))}
        {[first, cur, lastP].filter((p, i, a) => a.indexOf(p) === i).map((p) => {
          const i = pts.indexOf(p);
          return (
            <text key={p.qty} className="pt-label" x={x(i)} y={y(p.total) - 12} textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}>
              {won(p.total)}
            </text>
          );
        })}
      </svg>
      <p className="note">
        수량이 늘수록 단위원가가 내려가는 이유는 준비시간(Setup)과 고정 소요량이 더 많은 수량에 나뉘기 때문입니다. 재료비처럼 수량에 비례하는 원가는 변하지 않습니다.
        {first.total > lastP.total ? ` 이 제품은 ${fmt(first.qty)}${root.uom} 생산 때보다 ${fmt(lastP.qty)}${root.uom} 생산 때 단위당 ${won(first.total - lastP.total)} 낮습니다.` : ''}
      </p>
    </div>
  );
}

function WipChart() {
  const { sim, cursor } = useSim();
  const setCursor = useStore((s) => s.setCursor);
  const series = useMemo(() => sim.states.map((st) => Object.values(st.orders).reduce((s, o) => s + wipValue(o), 0)), [sim]);
  const n = series.length - 1;
  if (n < 1) return <Empty>생산오더가 없어 재공이 생기지 않습니다.</Empty>;
  const hi = Math.max(...series, 1);
  const x = (i: number) => M.l + (i / n) * (CW - M.l - M.r);
  const y = (v: number) => CH - M.b - (v / hi) * (CH - M.t - M.b);
  let d = `M${x(0)} ${y(series[0])}`;
  for (let i = 1; i <= n; i++) d += `H${x(i)}V${y(series[i])}`;
  const peak = series.indexOf(hi);
  const ev = cursor > 0 ? sim.events[cursor - 1] : undefined;
  return (
    <div className="cost-chart">
      <h4>재공원가(WIP)의 변화</h4>
      <p className="sub">가로축은 트랜잭션 순서입니다. 그래프를 누르면 그 시점으로 이동합니다. 자재를 투입하고 공정 실적을 올리면 재공이 쌓이고, 생산입고 때 재고로 빠져나가며, 정산 때 0이 됩니다.</p>
      <svg viewBox={`0 0 ${CW} ${CH}`} className="chart">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line className="gridline" x1={M.l} x2={CW - M.r} y1={y(hi * t)} y2={y(hi * t)} />
            <text className="axis-t" x={M.l - 8} y={y(hi * t) + 4} textAnchor="end">{wonShort(hi * t)}</text>
          </g>
        ))}
        <path className="area" d={`${d}V${y(0)}H${x(0)}Z`} />
        <path className="series" d={d} />
        <line className="cursor-line" x1={x(cursor)} x2={x(cursor)} y1={M.t - 6} y2={CH - M.b} />
        <circle className="cursor-dot" cx={x(cursor)} cy={y(series[cursor])} r={5} />
        <text className="pt-label" x={Math.min(Math.max(x(cursor), M.l + 60), CW - M.r - 60)} y={M.t - 10} textAnchor="middle">
          {ev ? `#${ev.n + 1} ${ev.title}` : '시작'} · {won(series[cursor])}
        </text>
        {peak !== cursor && (
          <text className="axis-t" x={x(peak)} y={y(hi) - 6} textAnchor="middle">최대 {wonShort(hi)}</text>
        )}
        {series.map((v, i) => (
          <rect key={i} className="hit" x={x(i) - (CW - M.l - M.r) / n / 2} y={M.t} width={(CW - M.l - M.r) / n} height={CH - M.t - M.b} onClick={() => setCursor(i)}>
            <title>{`${i === 0 ? '시작' : `#${i} ${sim.events[i - 1].title}`} · 재공 ${won(v)}`}</title>
          </rect>
        ))}
        <text className="axis-t" x={M.l} y={CH - M.b + 18}>시작</text>
        <text className="axis-t" x={CW - M.r} y={CH - M.b + 18} textAnchor="end">{n}번째 트랜잭션</text>
      </svg>
    </div>
  );
}

export function CostView() {
  const mode = useStore((s) => s.costMode);
  const set = useStore((s) => s.set);
  useStd();
  return (
    <div className="view">
      <div className="toolbar">
        <Seg<CostMode> label="원가 보기" value={mode} onChange={(v) => set({ costMode: v })}
          options={[
            { value: 'rollup', label: '원가 전개', title: '하위 품목 원가가 상위로 쌓이는 과정' },
            { value: 'variance', label: '계획 vs 실제', title: '시뮬레이션 결과의 원가차이 분해' },
            { value: 'volume', label: '수량별 단위원가' },
            { value: 'wip', label: '재공원가 흐름' },
          ]} />
        {(mode === 'variance' || mode === 'wip') && <SimSettingsBar />}
        <span className="spacer" />
        {mode === 'rollup' && <Legend />}
      </div>
      <div className="view-body scroll pad">
        {mode === 'rollup' && <RollupChart />}
        {mode === 'variance' && <VarianceChart />}
        {mode === 'volume' && <VolumeChart />}
        {mode === 'wip' && <WipChart />}
      </div>
    </div>
  );
}
