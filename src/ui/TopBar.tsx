import { liveBoms } from '../data/library';
import { SCENARIOS } from '../data/scenarios';
import { itemOf, walk } from '../domain/bom';
import { useCtx, useExplosion } from '../state/hooks';
import { type Mode, useStore } from '../state/store';
import { AccountButton } from './Library';
import { Icon, Seg } from './parts';

export function TopBar() {
  const s = useStore();
  const ctx = useCtx();
  const ex = useExplosion();
  let maxLevel = 0;
  walk(ex, (n) => {
    if (!n.excluded) maxLevel = Math.max(maxLevel, n.level);
  });
  const root = itemOf(ctx, ctx.root);

  return (
    <header className="topbar">
      <div className="brand">
        <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
          <rect x="1.5" y="1.5" width="27" height="27" rx="6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path d="M8 9h6M8 15h6M8 21h6M14 9v12M14 12h8M14 18h8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="22" cy="12" r="1.9" fill="currentColor" />
          <circle cx="22" cy="18" r="1.9" fill="currentColor" />
        </svg>
        <div>
          <b>CHZ_BOM</b>
          <span>제조 BOM을 직접 움직여 보며 배우기</span>
        </div>
      </div>

      <div className="tb-group">
        <span className="tb-cap">시나리오</span>
        <div className="scn" role="tablist" aria-label="학습용 제조 시나리오">
          {SCENARIOS.map((sc) => (
            <button key={sc.id} role="tab" aria-selected={s.scenarioId === sc.id} className={s.scenarioId === sc.id ? 'on' : ''} title={`${sc.industry} · ${sc.summary}`}
              onClick={() => {
                s.loadScenario(sc.id);
                s.set({ lessonId: undefined, rightTab: 'lesson', tab: 'tree', treeMode: 'explosion', layout: 'tree', compare: sc.views ? 'E' : sc.eco ? 'eco' : 'snapshot' });
              }}>
              <i>{sc.code}</i>
              <span>{sc.name}</span>
            </button>
          ))}
          <button role="tab" aria-selected={s.scenarioId === 'custom'} className={`mine${s.scenarioId === 'custom' ? ' on' : ''}`} title="빈 제품에서 시작해 BOM 을 직접 만듭니다. 하위 품목을 붙일수록 레벨이 늘어납니다."
            onClick={() => (s.scenarioId === 'custom' ? s.set({ lessonId: undefined, rightTab: 'lesson', tab: 'tree', treeMode: 'explosion', layout: 'tree', blowPhantom: false, editing: true }) : s.openBom())}>
            <i><Icon name="plus" size={10} /></i>
            <span>내 BOM 만들기</span>
          </button>
          <button className="lib" title={`내 BOM 보관함 (${liveBoms(s.library).length}개) · 저장, 불러오기, Google 드라이브`} aria-label="내 BOM 보관함" onClick={() => s.set({ libraryOpen: true })}>
            <Icon name="folder" size={13} />
          </button>
        </div>
      </div>

      <div className="tb-group">
        <span className="tb-cap">BOM 레벨</span>
        <div className="levels" aria-label="BOM 레벨 강조">
          {Array.from({ length: maxLevel + 1 }, (_, i) => (
            <button key={i} className={s.level === i ? 'on' : ''} title={`레벨 ${i} 품목 강조`} onClick={() => s.set({ level: s.level === i ? undefined : i, tab: 'tree', treeMode: 'explosion', layout: 'tree', depth: undefined, collapsed: {}, highlight: [], highlightTypes: [] })}>
              {i}
            </button>
          ))}
        </div>
      </div>

      <div className="tb-group">
        <span className="tb-cap">생산 수량</span>
        <div className="qty">
          <button onClick={() => s.setQty(s.qty - Math.max(1, Math.round(ctx.sc.defaultQty / 10)))} title="줄이기"><Icon name="minus" size={11} /></button>
          <input type="number" min={1} value={s.qty} onChange={(e) => s.setQty(Number(e.target.value))} aria-label={`${root.name} 생산 목표 수량`} />
          <span>{root.uom}</span>
          <button onClick={() => s.setQty(s.qty + Math.max(1, Math.round(ctx.sc.defaultQty / 10)))} title="늘리기"><Icon name="plus" size={11} /></button>
        </div>
      </div>

      <span className="spacer" />

      <Seg<Mode> label="학습 모드" value={s.mode} onChange={s.setMode}
        options={[
          { value: 'basic', label: '기본 학습', title: '핵심 개념을 순서대로' },
          { value: 'advanced', label: '심화 학습', title: '원가, 변경 관리, 시스템까지' },
        ]} />
      <AccountButton />
      <button className="searchbtn" onClick={() => s.set({ searchOpen: true })} title="검색 (Ctrl K)">
        <Icon name="search" /> <span>검색</span> <kbd>Ctrl K</kbd>
      </button>
      <button className="iconbtn lg" onClick={s.toggleTheme} title={s.theme === 'light' ? '어두운 화면' : '밝은 화면'}>
        <Icon name={s.theme === 'light' ? 'moon' : 'sun'} />
      </button>
    </header>
  );
}
