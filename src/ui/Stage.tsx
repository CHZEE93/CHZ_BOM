import { useEffect } from 'react';
import type { StageTab } from '../domain/types';
import { useStore } from '../state/store';
import { Icon } from './parts';
import { revealEmphasis } from './reveal';
import { CostView } from './views/CostView';
import { LotView } from './views/LotView';
import { MrpView } from './views/MrpView';
import { RoutingView } from './views/RoutingView';
import { SimView } from './views/SimView';
import { SystemsView } from './views/SystemsView';
import { TreeView } from './views/TreeView';

const TABS: { value: StageTab; label: string; hint: string }[] = [
  { value: 'tree', label: 'BOM 구조', hint: '무엇을 얼마나 넣는가' },
  { value: 'routing', label: '공정', hint: '어떤 순서로 만드는가' },
  { value: 'mrp', label: '소요량 계획', hint: '무엇을 언제 얼마나 준비하는가' },
  { value: 'sim', label: '생산·재고', hint: '실제로 만들면 재고가 어떻게 움직이는가' },
  { value: 'lot', label: 'LOT 추적', hint: '어떤 LOT 가 어디에 들어갔는가' },
  { value: 'cost', label: '원가', hint: '얼마가 들었는가' },
  { value: 'systems', label: '시스템', hint: '어느 시스템이 무엇을 맡는가' },
];

export function Stage() {
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  const issue = useStore((s) => s.editIssue);
  const set = useStore((s) => s.set);

  // 학습 단계를 누르거나 품목을 고르면, 강조된 것이 스크롤 밖에 있더라도 보이는 곳으로 데려온다
  const lessonId = useStore((s) => s.lessonId);
  const stepIdx = useStore((s) => s.stepIdx);
  const scenarioId = useStore((s) => s.scenarioId);
  const select = useStore((s) => s.select);
  const highlight = useStore((s) => s.highlight);
  const types = useStore((s) => s.highlightTypes);
  const level = useStore((s) => s.level);
  const treeMode = useStore((s) => s.treeMode);
  const layout = useStore((s) => s.layout);
  const compare = useStore((s) => s.compare);
  const system = useStore((s) => s.system);
  const lotSel = useStore((s) => s.lotSel);
  const costMode = useStore((s) => s.costMode);
  useEffect(() => {
    // 화면이 그려지고 자리 잡은 뒤에 잰다
    const a = requestAnimationFrame(() => revealEmphasis());
    const b = window.setTimeout(() => revealEmphasis(), 120);
    return () => {
      cancelAnimationFrame(a);
      window.clearTimeout(b);
    };
  }, [lessonId, stepIdx, scenarioId, tab, select, highlight, types, level, treeMode, layout, compare, system, lotSel, costMode]);

  return (
    <section className="stage">
      <nav className="stage-tabs" role="tablist" aria-label="보기">
        {TABS.map((t, i) => (
          <button key={t.value} role="tab" aria-selected={tab === t.value} className={tab === t.value ? 'on' : ''} onClick={() => setTab(t.value)} title={t.hint}>
            <i>{i + 1}</i>
            {t.label}
          </button>
        ))}
      </nav>
      {issue && issue.level === 'error' && (
        <div className="toast" role="alert">
          <Icon name="warn" />
          <div>
            <b>{issue.message}</b>
            <p>{issue.why}</p>
          </div>
          <button className="iconbtn" onClick={() => set({ editIssue: undefined })} title="닫기"><Icon name="close" size={12} /></button>
        </div>
      )}
      {tab === 'tree' && <TreeView />}
      {tab === 'routing' && <RoutingView />}
      {tab === 'mrp' && <MrpView />}
      {tab === 'sim' && <SimView />}
      {tab === 'lot' && <LotView />}
      {tab === 'cost' && <CostView />}
      {tab === 'systems' && <SystemsView />}
    </section>
  );
}
