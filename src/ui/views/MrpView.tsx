import { itemOf } from '../../domain/bom';
import { fmt } from '../../domain/format';
import type { MrpKind } from '../../domain/mrp';
import { useCtx, useMrp } from '../../state/hooks';
import { useStore } from '../../state/store';
import { Check, Icon, Seg, TermLink, TypeTile } from '../parts';

const KIND_LABEL: Record<MrpKind, string> = { MAKE: '생산', BUY: '구매', SUBCON: '외주', BLOW: '전개' };

export function MrpView() {
  const s = useStore();
  const ctx = useCtx(s.orderMode);
  const mrp = useMrp();
  const rows = mrp.rows.filter((r) => r.planned > 0 && r.kind !== 'BLOW');
  const covered = mrp.rows.filter((r) => r.planned <= 0 && r.kind !== 'BLOW');
  const min = Math.min(mrp.minDay, 0);
  const max = mrp.maxDay;
  const span = Math.max(1, max - min);
  const x = (d: number) => ((d - min) / span) * 100;
  const late = rows.filter((r) => r.release < 0);
  const ticks: number[] = [];
  const step = span > 60 ? 10 : span > 24 ? 5 : 2;
  for (let d = Math.ceil(min / step) * step; d <= max; d += step) ticks.push(d);
  const setMrp = (patch: Partial<typeof s.mrp>) => s.set({ mrp: { ...s.mrp, ...patch }, cursor: 0 });

  return (
    <div className="view">
      <div className="toolbar">
        <Check checked={s.mrp.useStock} onChange={(v) => setMrp({ useStock: v })} title="끄면 순소요량 = 총소요량">재고·입고예정 반영</Check>
        <Check checked={s.mrp.useSafety} onChange={(v) => setMrp({ useSafety: v })}>안전재고</Check>
        <Check checked={s.mrp.useLotSize} onChange={(v) => setMrp({ useLotSize: v })}>최소 수량·배수</Check>
        <label className="field">
          납기 D+
          <input type="number" min={1} max={200} value={s.mrp.dueDay} onChange={(e) => setMrp({ dueDay: Math.max(1, Math.min(200, Number(e.target.value) || 1)) })} />
        </label>
        <Seg size="sm" label="오더 방식" value={s.orderMode} onChange={(v) => s.setSim({ orderMode: v })}
          options={[{ value: 'staged', label: '반제품 입고' }, { value: 'single', label: '단일 오더' }]} />
      </div>
      <div className="view-body scroll pad">
        <div className="tiles">
          <div className="stat">
            <span>생산 수요</span>
            <b>{fmt(s.qty)} <i>{itemOf(ctx, ctx.root).uom}</i></b>
            <em>납기 D+{s.mrp.dueDay}</em>
          </div>
          <div className="stat">
            <span><TermLink k="mrp.planned">계획오더</TermLink></span>
            <b>{rows.length} <i>건</i></b>
            <em>구매 {rows.filter((r) => r.kind === 'BUY').length} · 생산 {rows.filter((r) => r.kind === 'MAKE').length} · 외주 {rows.filter((r) => r.kind === 'SUBCON').length}</em>
          </div>
          <div className="stat">
            <span>재고로 충당</span>
            <b>{covered.length} <i>품목</i></b>
            <em>순소요량 0 → 오더 없음</em>
          </div>
          <div className={`stat${late.length ? ' bad' : ' good'}`}>
            <span>가장 이른 착수·발주</span>
            <b>D{mrp.minDay >= 0 ? '+' : '−'}{Math.abs(mrp.minDay)}</b>
            <em>
              <Icon name={late.length ? 'warn' : 'check'} size={12} />
              {late.length ? `${late.length}건은 오늘(D+0)보다 먼저 시작했어야 합니다` : '오늘 시작해도 납기를 맞출 수 있습니다'}
            </em>
          </div>
        </div>

        <div className="gantt" role="img" aria-label="리드타임 역산 일정">
          <div className="g-axis">
            <div className="g-label">품목 (Low-Level Code 순)</div>
            <div className="g-track">
              {ticks.map((d) => (
                <span key={d} className={`tick${d === 0 ? ' today' : ''}`} style={{ left: `${x(d)}%` }}>
                  {d === 0 ? '오늘' : `D${d > 0 ? '+' : ''}${d}`}
                </span>
              ))}
            </div>
          </div>
          {rows.map((r) => {
            const it = itemOf(ctx, r.item);
            const w = Math.max(x(r.due) - x(r.release), 0.6);
            return (
              <button key={r.item} className={`g-row${s.select === r.item ? ' sel' : ''}`} onClick={() => s.selectItem(r.item)}>
                <div className="g-label" style={{ paddingLeft: 6 + r.llc * 12 }}>
                  <TypeTile type={it.type} size={18} />
                  <span className="nm">{it.name}</span>
                  <span className="qt">{fmt(r.planned)} {it.uom}</span>
                </div>
                <div className="g-track">
                  {min < 0 && <span className="today-line" style={{ left: `${x(0)}%` }} />}
                  <span className={`bar k-${r.kind}${r.release < 0 ? ' late' : ''}`} style={{ left: `${x(r.release)}%`, width: `${w}%` }}
                    title={`${it.name}: D${r.release >= 0 ? '+' : ''}${r.release} ${r.kind === 'BUY' ? '발주' : '착수'} → D+${r.due} 필요 (리드타임 ${r.leadTime}일)`}>
                    <i>{KIND_LABEL[r.kind]} {r.leadTime}일</i>
                  </span>
                </div>
              </button>
            );
          })}
          <div className="g-legend">
            <span><i className="sw k-MAKE" /> 생산 오더</span>
            <span><i className="sw k-BUY" /> 구매 오더</span>
            <span><i className="sw k-SUBCON" /> 외주 오더</span>
            <span><i className="sw late" /> 오늘보다 앞서 시작해야 함</span>
            <span className="hint">막대 오른쪽 끝 = 필요일(상위 오더의 착수일), 왼쪽 끝 = 필요일 − 리드타임</span>
          </div>
        </div>
      </div>
    </div>
  );
}
