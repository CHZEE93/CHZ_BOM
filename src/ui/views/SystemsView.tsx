import { BUSINESS_FLOW, FLOWS, SYSTEMS } from '../../data/systems';
import type { SystemId } from '../../domain/types';
import { useStore } from '../../state/store';
import { TermLink } from '../parts';

const W = 1000;
const H = 540;
const NW = 150;
const NH = 74;

/** ERP·MES·WMS·QMS 는 서로 모두 연결되므로 QMS 를 삼각형 안쪽에 두어 선이 겹치지 않게 한다 */
const POS: Record<SystemId, { x: number; y: number }> = {
  PLM: { x: 110, y: 90 },
  ERP: { x: 450, y: 90 },
  WMS: { x: 880, y: 270 },
  QMS: { x: 640, y: 270 },
  MES: { x: 450, y: 450 },
  POP: { x: 110, y: 450 },
};

const ORDER: SystemId[] = ['PLM', 'ERP', 'MES', 'POP', 'WMS', 'QMS'];

export function SystemsView() {
  const system = useStore((s) => s.system);
  const flowStep = useStore((s) => s.flowStep);
  const flowSel = useStore((s) => s.flowSel);
  const set = useStore((s) => s.set);
  const step = flowStep ? BUSINESS_FLOW.find((f) => f.n === flowStep) : undefined;

  const flowOn = (id: string, from: SystemId, to: SystemId) => {
    if (flowSel) return flowSel === id;
    if (step) return step.flows.includes(id);
    if (system) return from === system || to === system;
    return true;
  };
  const sysOn = (id: SystemId) => {
    if (flowSel) {
      const f = FLOWS.find((x) => x.id === flowSel);
      return f ? f.from === id || f.to === id : true;
    }
    if (step) return step.systems.includes(id);
    if (system) return system === id || FLOWS.some((f) => (f.from === system && f.to === id) || (f.to === system && f.from === id));
    return true;
  };

  /* 같은 두 시스템 사이의 흐름을 방향별로 묶는다 */
  const lanes = new Map<string, typeof FLOWS>();
  for (const f of FLOWS) {
    const k = `${f.from}>${f.to}`;
    lanes.set(k, [...(lanes.get(k) ?? []), f]);
  }

  const geom = (from: SystemId, to: SystemId) => {
    const a = POS[from];
    const b = POS[to];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len;
    const uy = dy / len;
    // 진행 방향의 오른쪽으로 비켜서 왕복 선이 겹치지 않게
    const nx = -uy;
    const ny = ux;
    const edge = (p: { x: number; y: number }, sx: number, sy: number) => {
      const t = Math.min(Math.abs(sx) > 1e-6 ? NW / 2 / Math.abs(sx) : Infinity, Math.abs(sy) > 1e-6 ? NH / 2 / Math.abs(sy) : Infinity);
      return { x: p.x + sx * (t + 6), y: p.y + sy * (t + 6) };
    };
    const s = edge(a, ux, uy);
    const e = edge(b, -ux, -uy);
    const off = 7;
    return { x1: s.x + nx * off, y1: s.y + ny * off, x2: e.x + nx * off, y2: e.y + ny * off, ux, uy, nx, ny, horizontal: Math.abs(dx) >= Math.abs(dy) };
  };

  return (
    <div className="view">
      <div className="toolbar">
        <span className="legend">
          <TermLink k="sys.master">
            <i className="ln master" /> 기준정보·지시 (내려감)
          </TermLink>
          <TermLink k="sys.transaction">
            <i className="ln tx" /> 실적 (올라옴)
          </TermLink>
        </span>
        <span className="spacer" />
        {(system || flowStep || flowSel) && (
          <button className="btn sm" onClick={() => set({ system: undefined, flowStep: undefined, flowSel: undefined, playing: false })}>
            전체 보기
          </button>
        )}
        <span className="tb-label">시스템 범위와 기준정보 소유권은 회사의 아키텍처에 따라 다릅니다.</span>
      </div>
      <div className="view-body scroll">
        <div className="sysmap" style={{ width: W, height: H }}>
          <svg width={W} height={H}>
            <defs>
              <marker id="arr" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
                <path d="M0 0 8 4 0 8z" fill="context-stroke" />
              </marker>
            </defs>
            {[...lanes.entries()].map(([k, fs]) => {
              const g = geom(fs[0].from, fs[0].to);
              const on = fs.some((f) => flowOn(f.id, f.from, f.to));
              const kind = fs.every((f) => f.kind === 'transaction') ? 'tx' : 'master';
              return <line key={k} className={`sysline ${kind}${on ? '' : ' dim'}`} x1={g.x1} y1={g.y1} x2={g.x2} y2={g.y2} markerEnd="url(#arr)" />;
            })}
          </svg>
          {[...lanes.entries()].flatMap(([, fs]) => {
            const g = geom(fs[0].from, fs[0].to);
            const mx = (g.x1 + g.x2) / 2;
            const my = (g.y1 + g.y2) / 2;
            return fs.map((f, i) => {
              const along = (i - (fs.length - 1) / 2) * 24;
              const x = g.horizontal ? mx + g.nx * 14 : mx + g.nx * 12 + g.ux * along;
              const y = g.horizontal ? my + g.ny * (16 + i * 23) : my + g.ny * 12 + g.uy * along;
              const anchor = g.horizontal ? 'c' : g.nx > 0 ? 'l' : 'r';
              const on = flowOn(f.id, f.from, f.to);
              return (
                <button key={f.id} className={`flowpill ${f.kind === 'master' ? 'master' : 'tx'} a-${anchor}${on ? '' : ' dim'}${flowSel === f.id ? ' sel' : ''}`}
                  style={{ left: x, top: y }} title={f.desc}
                  onClick={() => set({ flowSel: flowSel === f.id ? undefined : f.id, rightTab: 'detail', concept: undefined, playing: false })}>
                  {f.label}
                </button>
              );
            });
          })}
          {ORDER.map((id) => {
            const def = SYSTEMS.find((x) => x.id === id)!;
            const p = POS[id];
            return (
              <button key={id} className={`sysnode${system === id ? ' sel' : ''}${sysOn(id) ? '' : ' dim'}`}
                style={{ left: p.x - NW / 2, top: p.y - NH / 2, width: NW, height: NH }}
                onClick={() => set({ system: system === id ? undefined : id, flowStep: undefined, flowSel: undefined, rightTab: 'detail', concept: undefined, playing: false })}>
                <b>{def.name}</b>
                <span>{def.full}</span>
                <em>{def.role}</em>
              </button>
            );
          })}
          {step && (
            <div className="stepcard">
              <span className={`pill ${step.kind === 'master' ? 'master' : 'tx'}`}>{step.kind === 'master' ? '기준정보 참조 · 계획' : '실적 발생 · 재고와 원가가 변함'}</span>
              <b>
                {step.n}. {step.title}
              </b>
              <p>{step.desc}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
