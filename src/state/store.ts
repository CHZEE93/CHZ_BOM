import { create } from 'zustand';
import { LESSONS } from '../data/lessons';
import {
  type Library, activeBom, addBom, commitLibrary, getLibrary, importInto, liveBoms, removeBom, uniqueName, updateBom,
} from '../data/library';
import { SCENARIOS, scenarioById } from '../data/scenarios';
import { CUSTOM_ID, blankCustom } from '../data/scenarios/custom';
import { type Issue, cloneBoms, defaultOptions, diffBoms, lineKey, wouldCycle } from '../domain/bom';
import { DEFAULT_MRP, type MrpOpts } from '../domain/mrp';
import { DEFAULT_SIM } from '../domain/sim';
import type {
  Bom, BomLine, CompareKind, CostMode, IssueMethod, Item, ItemType, LessonCategory, Operation, OrderMode, Scenario, Scene, StageTab, SystemId, TreeMode, WorkCenter,
} from '../domain/types';
import { getSim } from './compute';

export type Mode = 'basic' | 'advanced';

/** Google 드라이브 연결 상태 */
export interface CloudState {
  /** unconfigured: 클라이언트 ID 가 없음 · expired: 로그인했었지만 다시 연결해야 함 */
  status: 'unconfigured' | 'signedOut' | 'connecting' | 'syncing' | 'synced' | 'expired' | 'error';
  user?: { name: string; email: string };
  syncedAt?: number;
  error?: string;
  notice?: string;
}

export interface Version {
  label: string;
  note: string;
  boms: Bom[];
}

export interface State {
  mode: Mode;
  theme: 'light' | 'dark';
  scenarioId: string;
  /** 편집 가능한 작업본. 원본 시나리오는 건드리지 않는다. */
  work: Scenario;
  versions: Version[];
  cmpVersion: number;
  qty: number;
  options: Record<string, string>;
  subs: Record<string, string>;

  tab: StageTab;
  treeMode: TreeMode;
  layout: 'tree' | 'graph';
  depth?: number;
  compare: CompareKind;
  blowPhantom: boolean;
  superBom: boolean;
  select?: string;
  highlight: string[];
  highlightTypes: ItemType[];
  level?: number;
  collapsed: Record<string, boolean>;
  exScrap: boolean;
  exYield: boolean;
  mrp: MrpOpts;

  orderMode: OrderMode;
  issue: IssueMethod;
  usageVar: number;
  timeVar: number;
  defects: number;
  priceVar: number;
  /** 적용된 이벤트 수. 0 = 시작 전 */
  cursor: number;
  playing: boolean;
  speed: number;

  costMode: CostMode;
  system?: SystemId;
  flowStep?: number;
  flowSel?: string;
  concept?: string;
  trace: 'forward' | 'backward' | 'both';
  lotSel?: string;
  defectLot?: string;

  lessonId?: string;
  stepIdx: number;
  rightTab: 'lesson' | 'detail';
  category: 'all' | LessonCategory;
  searchOpen: boolean;
  /** BOM 편집 도구 표시. 직접 만드는 BOM 에서는 처음부터 켜져 있다. */
  editing: boolean;
  /** 내 BOM 보관함. 이 브라우저에 저장되고, 로그인하면 드라이브와 맞춘다. */
  library: Library;
  libraryOpen: boolean;
  cloud: CloudState;
  /** 작업본의 BOM·공정·품목을 원본에서 바꿨는지. 학습 단계는 원본 기준으로 쓰여 있어서, 단계를 열 때 되돌린다. */
  dirty: boolean;
  editIssue?: Issue;
}

interface Actions {
  set: (patch: Partial<State>) => void;
  setMode: (m: Mode) => void;
  toggleTheme: () => void;
  loadScenario: (id: string) => void;
  setQty: (q: number) => void;
  setOption: (group: string, value: string) => void;
  setSub: (parent: string, child: string, alt?: string) => void;
  setTab: (t: StageTab) => void;
  selectItem: (id?: string) => void;
  showConcept: (key?: string) => void;
  toggleCollapse: (key: string) => void;
  setSim: (patch: Partial<Pick<State, 'orderMode' | 'issue' | 'usageVar' | 'timeVar' | 'defects' | 'priceVar'>>) => void;
  setCursor: (n: number) => void;
  stepCursor: (d: number) => void;
  openLesson: (id: string, step?: number) => void;
  gotoStep: (idx: number) => void;
  applyScene: (scene: Scene) => void;
  /* 내 BOM 보관함 */
  /** 내 BOM 화면을 연다. id 를 주면 그 BOM 을, 없으면 마지막으로 열었던 것을 연다. */
  openBom: (id?: string) => void;
  /** 새 BOM 을 만들어 연다. from 은 복사해 올 예제 시나리오 id. */
  newBom: (from?: string) => void;
  renameBom: (id: string, name: string) => void;
  duplicateBom: (id: string) => void;
  deleteBom: (id: string) => void;
  /** 내보낸 파일의 내용을 가져온다. 가져온 BOM 이름을 돌려주고, 못 읽으면 던진다. */
  importBoms: (text: string) => string[];
  /** 드라이브와 맞춘 결과를 반영한다. 열려 있는 BOM 이 다른 기기에서 바뀌었으면 화면도 다시 그린다. */
  applyLibrary: (lib: Library) => void;
  /** 열려 있던 학습을 닫는다. 그 단계가 걸어 둔 강조도 함께 푼다. */
  closeLesson: () => void;
  /* BOM 편집 */
  addChild: (parent: string) => void;
  renameItem: (id: string, next: string) => void;
  /* 공정(Routing)·작업장 편집 */
  addOp: (item: string) => void;
  updateOp: (item: string, seq: number, patch: Partial<Operation>) => void;
  removeOp: (item: string, seq: number) => void;
  moveOp: (item: string, seq: number, dir: -1 | 1) => void;
  addWorkCenter: () => void;
  updateWorkCenter: (id: string, patch: Partial<WorkCenter>) => void;
  removeWorkCenter: (id: string) => void;
  updateLine: (parent: string, child: string, patch: Partial<BomLine>) => void;
  removeLine: (parent: string, child: string) => void;
  addLine: (parent: string, child: string, qty: number) => void;
  moveLine: (from: string, child: string, to: string) => void;
  updateItem: (id: string, patch: Partial<Item>) => void;
  addItem: (item: Item, parent: string, qty: number) => void;
  createVersion: () => void;
  resetWork: () => void;
}

const cloneScenario = (sc: Scenario): Scenario => structuredClone(sc);

const savedTheme = (): 'light' | 'dark' => {
  try {
    const t = localStorage.getItem('chz_bom.theme');
    if (t === 'light' || t === 'dark') return t;
  } catch {
    /* 저장소를 쓸 수 없는 환경 */
  }
  return 'light';
};

const scenarioState = (id: string) => {
  const sc = scenarioById(id);
  return {
    scenarioId: sc.id,
    work: cloneScenario(sc),
    versions: [{ label: 'Rev A', note: '원본', boms: cloneBoms(sc.boms) }] as Version[],
    cmpVersion: 0,
    qty: sc.defaultQty,
    options: defaultOptions(sc),
    subs: {} as Record<string, string>,
    select: sc.root,
    collapsed: {} as Record<string, boolean>,
    cursor: 0,
    playing: false,
    lotSel: undefined,
    defectLot: undefined,
    editIssue: undefined,
    editing: sc.id === CUSTOM_ID,
    dirty: false,
  };
};

/** 비교 화면의 기본 대상: 설계 BOM 이 있으면 E-BOM, 없으면 ECO, 그것도 없으면 저장 버전 */
const defaultCompare = (sc: Scenario): CompareKind => (sc.views?.length ? 'E' : sc.eco ? 'eco' : 'snapshot');

/** 학습 단계가 바뀔 때 되돌리는 보기 상태 */
const VIEW_BASE = {
  treeMode: 'explosion' as TreeMode,
  layout: 'tree' as const,
  depth: undefined,
  blowPhantom: false,
  superBom: false,
  highlight: [] as string[],
  highlightTypes: [] as ItemType[],
  level: undefined,
  costMode: 'rollup' as CostMode,
  system: undefined,
  flowStep: undefined,
  flowSel: undefined,
  concept: undefined,
  trace: 'both' as const,
  defectLot: undefined,
  lotSel: undefined,
  editing: false,
  ...DEFAULT_SIM,
  playing: false,
};

/** 하위 품목이 생긴 제조 품목에는 공정이 하나는 있어야 생산오더·원가 화면이 채워진다. 없으면 기본 조립 공정을 붙인다. */
const ensureRoutings = (sc: Scenario) => {
  const wc = sc.workCenters[0]?.id;
  if (!wc) return;
  for (const b of sc.boms) {
    if (!b.lines.length || sc.routings.some((r) => r.item === b.parent)) continue;
    const it = sc.items.find((i) => i.id === b.parent);
    if (it?.procurement === 'MAKE') sc.routings.push({ item: it.id, ops: [{ seq: 10, name: '조립', workCenter: wc, setup: 10, run: 5 }] });
  }
};

/** 공정 순번을 10, 20, 30… 으로 다시 매기고, BOM 라인의 투입 공정 번호도 따라 옮긴다 */
const renumberOps = (sc: Scenario, item: string) => {
  const r = sc.routings.find((x) => x.item === item);
  if (!r) return;
  const map = new Map<number, number>();
  r.ops.forEach((o, i) => {
    const next = (i + 1) * 10;
    map.set(o.seq, next);
    o.seq = next;
  });
  const b = sc.boms.find((x) => x.parent === item);
  for (const l of b?.lines ?? []) if (l.op !== undefined) l.op = map.get(l.op);
};

const ITEM_ID = /^[A-Z0-9][A-Z0-9._-]{0,23}$/;

const simOf = (s: State) => getSim(s.work, s.options, s.subs, s.qty, s.orderMode, s.issue, s.usageVar, s.timeVar, s.defects, s.priceVar, s.mrp);

export const useStore = create<State & Actions>((set, get) => {
  /** 보관함을 저장하고 화면 상태에도 반영한다 */
  const commit = (lib: Library): Library => {
    commitLibrary(lib);
    set({ library: lib });
    return lib;
  };
  /** 열어 둘 BOM 이 반드시 하나 있게 한다 */
  const ensureActive = (): Library => {
    let lib = getLibrary();
    if (activeBom(lib)) return lib;
    const last = liveBoms(lib).sort((a, b) => b.updatedAt - a.updatedAt)[0];
    lib = last ? { ...lib, activeId: last.id } : addBom(lib, uniqueName(lib, '내 BOM 1'));
    return commit(lib);
  };
  /** 내 BOM 을 고친 화면 상태 */
  const BUILDER = { lessonId: undefined, rightTab: 'lesson' as const, tab: 'tree' as StageTab, treeMode: 'explosion' as TreeMode, layout: 'tree' as const, blowPhantom: false, compare: 'snapshot' as CompareKind, editing: true };
  const showCustom = () => set({ ...scenarioState(CUSTOM_ID), highlight: [], highlightTypes: [], level: undefined, depth: undefined, ...BUILDER });

  const edit = (fn: (sc: Scenario) => void) => {
    const work = cloneScenario(get().work);
    fn(work);
    ensureRoutings(work);
    if (work.id === CUSTOM_ID) {
      const lib = ensureActive();
      commit(updateBom(lib, lib.activeId!, { scenario: work }));
    }
    set({ work, dirty: true, editIssue: undefined, cursor: 0, playing: false, lotSel: undefined, defectLot: undefined });
  };
  const bomOf = (sc: Scenario, parent: string): Bom => {
    let b = sc.boms.find((x) => x.parent === parent);
    if (!b) {
      b = { parent, baseQty: 1, revision: 'A', effectiveFrom: '2024-01-01', lines: [] };
      sc.boms.push(b);
    }
    return b;
  };
  const cycleIssue = (parent: string, child: string): Issue | undefined => {
    const s = get();
    const path = wouldCycle(new Map(s.work.boms.map((b) => [b.parent, b])), parent, child);
    if (!path) return undefined;
    const name = (id: string) => s.work.items.find((i) => i.id === id)?.name ?? id;
    return {
      level: 'error', code: 'CYCLE', item: child, parent,
      message: `넣을 수 없습니다. 순환 참조가 됩니다: ${path.map(name).join(' → ')}`,
      why: '상위 품목을 자기 하위(또는 그 아래)에 다시 넣으면 전개가 끝없이 반복됩니다. 소요량도 원가도 계산할 수 없어서 BOM 저장 단계에서 막습니다.',
      concept: 'bom.cycle',
    };
  };

  return {
    mode: 'basic',
    theme: savedTheme(),
    ...scenarioState('pump'),
    tab: 'tree',
    compare: 'E',
    exScrap: true,
    exYield: true,
    mrp: DEFAULT_MRP,
    speed: 1,
    ...VIEW_BASE,
    lessonId: undefined,
    stepIdx: 0,
    rightTab: 'lesson',
    category: 'all',
    searchOpen: false,
    library: getLibrary(),
    libraryOpen: false,
    cloud: { status: 'unconfigured' },

    set: (patch) => set(patch),
    setMode: (mode) => set({ mode, editIssue: undefined }),
    toggleTheme: () => {
      const theme = get().theme === 'light' ? 'dark' : 'light';
      try {
        localStorage.setItem('chz_bom.theme', theme);
      } catch {
        /* 무시 */
      }
      set({ theme });
    },
    loadScenario: (id) => {
      if (id === CUSTOM_ID) ensureActive();
      set({ ...scenarioState(id), highlight: [], highlightTypes: [], level: undefined, depth: undefined });
    },

    openBom: (id) => {
      let lib = ensureActive();
      if (id && id !== lib.activeId && liveBoms(lib).some((b) => b.id === id)) lib = commit({ ...lib, activeId: id });
      showCustom();
    },
    newBom: (from) => {
      const lib = getLibrary();
      const src = from ? SCENARIOS.find((s) => s.id === from) : undefined;
      commit(addBom(lib, uniqueName(lib, src ? `${src.name} 사본` : `내 BOM ${liveBoms(lib).length + 1}`), src));
      showCustom();
    },
    renameBom: (id, name) => {
      const lib = getLibrary();
      const want = name.trim().slice(0, 40);
      const cur = liveBoms(lib).find((b) => b.id === id);
      if (!cur || !want || want === cur.name) return;
      commit(updateBom(lib, id, { name: uniqueName({ ...lib, boms: lib.boms.filter((b) => b.id !== id) }, want) }));
      const s = get();
      if (s.scenarioId === CUSTOM_ID && lib.activeId === id) set({ work: { ...s.work, name: activeBom(getLibrary())!.name } });
    },
    duplicateBom: (id) => {
      const lib = getLibrary();
      const src = liveBoms(lib).find((b) => b.id === id);
      if (!src) return;
      // 복제는 보관함에만 더한다. 지금 열려 있는 BOM 은 그대로 둔다.
      commit({ ...addBom(lib, uniqueName(lib, `${src.name} 사본`), src.scenario), activeId: lib.activeId });
    },
    deleteBom: (id) => {
      const wasActive = getLibrary().activeId === id;
      commit(removeBom(getLibrary(), id));
      if (get().scenarioId === CUSTOM_ID && wasActive) {
        ensureActive();
        showCustom();
      }
    },
    importBoms: (text) => {
      const before = getLibrary();
      const { library, added } = importInto(before, text);
      // 가져온 것은 보관함에만 더한다. 열려 있던 BOM 은 바꾸지 않는다.
      commit({ ...library, activeId: before.activeId });
      return added;
    },
    applyLibrary: (lib) => {
      const s = get();
      const before = activeBom(getLibrary());
      commit(lib);
      if (s.scenarioId !== CUSTOM_ID) return;
      const after = activeBom(lib);
      if (!after) {
        ensureActive();
        showCustom();
      } else if (!before || before.id !== after.id || before.updatedAt !== after.updatedAt) showCustom();
    },
    setQty: (q) => set({ qty: Math.max(1, Math.min(100000, Math.round(q) || 1)), cursor: 0, playing: false, lotSel: undefined, defectLot: undefined }),
    setOption: (group, value) => set({ options: { ...get().options, [group]: value }, cursor: 0, playing: false, lotSel: undefined, defectLot: undefined }),
    setSub: (parent, child, alt) => {
      const subs = { ...get().subs };
      if (alt) subs[lineKey(parent, child)] = alt;
      else delete subs[lineKey(parent, child)];
      set({ subs, cursor: 0, playing: false, lotSel: undefined, defectLot: undefined });
    },
    setTab: (tab) => set({ tab, playing: false }),
    selectItem: (id) => set({ select: id, rightTab: id ? 'detail' : get().rightTab, concept: undefined }),
    showConcept: (key) => set({ concept: key, rightTab: key ? 'detail' : get().rightTab }),
    toggleCollapse: (key) => {
      const collapsed = { ...get().collapsed };
      if (collapsed[key]) delete collapsed[key];
      else collapsed[key] = true;
      set({ collapsed, depth: undefined });
    },
    setSim: (patch) => set({ ...patch, cursor: 0, playing: false, lotSel: undefined, defectLot: undefined }),
    setCursor: (n) => set({ cursor: Math.max(0, Math.min(simOf(get()).events.length, n)) }),
    stepCursor: (d) => {
      const s = get();
      if (s.tab === 'systems') {
        const next = Math.max(1, Math.min(13, (s.flowStep ?? 0) + d));
        set({ flowStep: next, system: undefined });
        return;
      }
      const max = simOf(s).events.length;
      const cursor = Math.max(0, Math.min(max, s.cursor + d));
      set({ cursor, playing: s.playing && cursor < max });
    },

    openLesson: (id, step = 0) => {
      const s = get();
      const lesson = LESSONS.find((l) => l.id === id);
      set({
        lessonId: id, stepIdx: step, rightTab: 'lesson',
        // 검색이나 "다음 학습"으로 열어도 왼쪽 목록에서 그 학습이 보이고 강조되도록 걸러내기를 맞춘다
        mode: lesson?.level === 'advanced' ? 'advanced' : s.mode,
        category: lesson && s.category !== 'all' && s.category !== lesson.category ? 'all' : s.category,
      });
      get().gotoStep(step);
    },
    gotoStep: (idx) => {
      const s = get();
      const lesson = LESSONS.find((l) => l.id === s.lessonId);
      if (!lesson) return;
      const i = Math.max(0, Math.min(lesson.steps.length - 1, idx));
      const merged: Scene = {};
      for (let k = 0; k <= i; k++) Object.assign(merged, lesson.steps[k].scene);
      // 한 번만 쓰는 지시는 누적하지 않는다
      const own = lesson.steps[i].scene;
      merged.simTo = own.simTo;
      merged.concept = own.concept;
      merged.defectItem = own.defectItem;
      // 선택과 강조는 그 단계가 가리키는 것만 쓴다. 앞 단계 것이 넘어오면 본문과 다른 품목이 강조된다.
      merged.select = own.select;
      merged.highlight = own.highlight;
      merged.highlightTypes = own.highlightTypes;
      merged.level = own.level;
      // 학습 본문은 시나리오 원본과 기본 설정을 기준으로 쓰여 있다. 이전 단계나 사용자가 바꿔 둔 것
      // (접은 노드, 수량, 선택 품목, 옵션, 대체 자재, 계산 옵션, BOM 편집)이 남으면 강조와 숫자가 본문과 어긋난다.
      const target = merged.scenario ?? s.scenarioId;
      const fresh = target !== s.scenarioId || s.dirty ? scenarioState(target) : undefined;
      const sc = fresh?.work ?? s.work;
      set({
        ...(fresh ?? {}),
        stepIdx: i, rightTab: 'lesson', ...VIEW_BASE, cursor: 0,
        qty: sc.defaultQty, options: defaultOptions(sc), subs: {}, collapsed: {}, select: sc.root,
        exScrap: true, exYield: true, mrp: DEFAULT_MRP, compare: defaultCompare(sc), cmpVersion: 0, editIssue: undefined,
      });
      get().applyScene(merged);
    },
    closeLesson: () => set({ lessonId: undefined, rightTab: 'lesson', playing: false, highlight: [], highlightTypes: [], level: undefined, concept: undefined }),
    applyScene: (scene) => {
      if (scene.scenario && scene.scenario !== get().scenarioId) get().loadScenario(scene.scenario);
      const p: Partial<State> = {};
      const copy = <K extends keyof Scene & keyof State>(k: K) => {
        if (scene[k] !== undefined) (p as Record<string, unknown>)[k] = scene[k];
      };
      (['tab', 'treeMode', 'layout', 'depth', 'compare', 'blowPhantom', 'superBom', 'highlight', 'highlightTypes', 'level',
        'orderMode', 'issue', 'usageVar', 'timeVar', 'defects', 'costMode', 'system', 'flowStep', 'concept', 'trace'] as const).forEach(copy);
      // 학습 장면에서 depth 9 이상은 "전체 펼침"이라는 뜻이다
      if (p.depth !== undefined && p.depth >= 9) p.depth = undefined;
      if (scene.compare && !scene.treeMode) p.treeMode = 'compare';
      if (scene.select !== undefined) p.select = scene.select;
      set(p);
      const s = get();
      const needsSim = scene.simTo !== undefined || scene.defectItem !== undefined || (s.tab === 'lot' && scene.select);
      if (!needsSim) return;
      const sim = simOf(s);
      const q: Partial<State> = {};
      if (scene.simTo === 'start') q.cursor = 0;
      else if (scene.simTo === 'end') q.cursor = sim.events.length;
      else if (scene.simTo) {
        const i = sim.events.findIndex((e) => e.type === scene.simTo);
        q.cursor = i >= 0 ? i + 1 : sim.events.length;
      }
      // LOT 계보는 생산 이력이 있어야 그려진다. 시점을 따로 정하지 않은 장면은 생산이 끝난 상태로 연다.
      else if (s.tab === 'lot') q.cursor = sim.events.length;
      const last = sim.states[sim.states.length - 1];
      const firstLot = (item: string) => Object.values(last.lots).find((l) => l.item === item)?.id;
      if (s.tab === 'lot' && scene.select) q.lotSel = firstLot(scene.select);
      if (scene.defectItem) {
        q.defectLot = firstLot(scene.defectItem);
        q.lotSel = q.defectLot;
        if (scene.simTo === undefined) q.cursor = sim.events.length;
      }
      set(q);
    },

    addChild: (parent) => {
      const s = get();
      const host = s.work.items.find((i) => i.id === parent);
      if (!host) return;
      let n = s.work.items.length;
      let id = '';
      do {
        n += 1;
        id = `NEW-${String(n).padStart(3, '0')}`;
      } while (s.work.items.some((i) => i.id === id));
      // 사 오던 품목에 하위가 생기면 더 이상 구매품이 아니다
      const convert = host.procurement === 'BUY' || (host.procurement === 'NONE' && host.type !== 'PHANTOM');
      edit((sc) => {
        const h = sc.items.find((i) => i.id === parent)!;
        if (convert) {
          h.procurement = 'MAKE';
          if (h.type !== 'FG' && h.type !== 'SEMI') h.type = 'SEMI';
          delete h.price;
        }
        sc.items.push({ id, name: `새 품목 ${n}`, type: 'PART', procurement: 'BUY', uom: 'EA', price: 1000, leadTime: 5, lotTracked: true });
        bomOf(sc, parent).lines.push({ child: id, qty: 1 });
      });
      set({
        select: id, rightTab: 'detail', concept: undefined, depth: undefined,
        editIssue: convert
          ? {
            level: 'info', code: 'TO_MAKE', item: parent,
            message: `${host.name} 을(를) 구매품에서 제조 반제품으로 바꿨습니다.`,
            why: '하위 품목이 생기면 그 품목은 사 오는 것이 아니라 하위 품목을 투입해 만드는 것이 됩니다. 그래서 조달 방식을 제조로, 유형을 반제품으로 바꾸고 기본 조립 공정을 붙였습니다.',
            concept: 'proc.MAKE',
          }
          : undefined,
      });
    },
    renameItem: (id, raw) => {
      const next = raw.trim().toUpperCase();
      const s = get();
      if (!next || next === id) return;
      if (!ITEM_ID.test(next)) {
        return set({
          editIssue: {
            level: 'error', code: 'BAD_ID', item: id,
            message: `품번 ${next} 은(는) 쓸 수 없습니다.`,
            why: '품번은 영문 대문자, 숫자, 하이픈(-), 밑줄(_), 점(.)으로 24자 이내로 적습니다. 품번은 여러 화면과 문서에서 품목을 가리키는 키라서 형식을 정해 둡니다.',
            concept: 'bom.itemCode',
          },
        });
      }
      if (s.work.items.some((i) => i.id === next)) {
        return set({
          editIssue: {
            level: 'error', code: 'DUP_ITEM', item: next,
            message: `품번 ${next} 은(는) 이미 품목 마스터에 있습니다.`,
            why: '품번은 품목을 가리키는 유일한 키입니다. 같은 품번을 두 번 등록하면 재고와 소요량이 어느 품목의 것인지 구분할 수 없습니다.',
            concept: 'bom.itemCode',
          },
        });
      }
      const r = (x: string) => (x === id ? next : x);
      const fixBoms = (boms: Bom[]) => {
        for (const b of boms) {
          b.parent = r(b.parent);
          for (const l of b.lines) {
            l.child = r(l.child);
            if (l.substitutes) l.substitutes = l.substitutes.map(r);
            if (l.subOf) l.subOf = r(l.subOf);
          }
          b.byProducts?.forEach((p) => { p.item = r(p.item); });
        }
      };
      const versions = structuredClone(s.versions);
      versions.forEach((v) => fixBoms(v.boms));
      edit((sc) => {
        sc.items.forEach((i) => { i.id = r(i.id); });
        fixBoms(sc.boms);
        sc.routings.forEach((x) => { x.item = r(x.item); });
        sc.stock.forEach((x) => { x.item = r(x.item); });
        sc.conversions.forEach((x) => { if (x.item) x.item = r(x.item); });
        sc.root = r(sc.root);
        if (sc.eco) {
          for (const c of sc.eco.changes) {
            c.parent = r(c.parent);
            if (c.kind === 'add') c.line.child = r(c.line.child);
            else c.child = r(c.child);
            if (c.kind === 'replace') c.by = r(c.by);
          }
        }
      });
      set({ versions, select: r(s.select ?? ''), subs: {}, highlight: s.highlight.map(r) });
    },
    addOp: (item) =>
      edit((sc) => {
        const wc = sc.workCenters[0]?.id ?? '';
        let r = sc.routings.find((x) => x.item === item);
        if (!r) {
          r = { item, ops: [] };
          sc.routings.push(r);
        }
        r.ops.push({ seq: 9999, name: `새 공정 ${r.ops.length + 1}`, workCenter: r.ops[r.ops.length - 1]?.workCenter ?? wc, setup: 10, run: 5 });
        renumberOps(sc, item);
      }),
    updateOp: (item, seq, patch) =>
      edit((sc) => {
        const r = sc.routings.find((x) => x.item === item);
        if (r) r.ops = r.ops.map((o) => (o.seq === seq ? { ...o, ...patch, seq: o.seq } : o));
      }),
    removeOp: (item, seq) => {
      const r = get().work.routings.find((x) => x.item === item);
      if (!r || r.ops.length <= 1) {
        return set({
          editIssue: {
            level: 'info', code: 'LAST_OP', item,
            message: '마지막 공정은 지울 수 없습니다.',
            why: '사내에서 만드는 품목은 공정이 하나는 있어야 작업시간과 가공비를 계산할 수 있습니다. 공정이 필요 없는 품목이라면 조달 방식을 구매나 외주로 바꾸십시오.',
            concept: 'rt.routing',
          },
        });
      }
      edit((sc) => {
        const rt = sc.routings.find((x) => x.item === item)!;
        rt.ops = rt.ops.filter((o) => o.seq !== seq);
        // 지운 공정에 투입하던 자재는 첫 공정으로 돌린다
        const b = sc.boms.find((x) => x.parent === item);
        for (const l of b?.lines ?? []) if (l.op === seq) l.op = undefined;
        renumberOps(sc, item);
      });
    },
    moveOp: (item, seq, dir) =>
      edit((sc) => {
        const r = sc.routings.find((x) => x.item === item);
        if (!r) return;
        const i = r.ops.findIndex((o) => o.seq === seq);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= r.ops.length) return;
        [r.ops[i], r.ops[j]] = [r.ops[j], r.ops[i]];
        renumberOps(sc, item);
      }),
    addWorkCenter: () =>
      edit((sc) => {
        let n = sc.workCenters.length;
        let id = '';
        do {
          n += 1;
          id = `WC-${String(n).padStart(2, '0')}`;
        } while (sc.workCenters.some((w) => w.id === id));
        sc.workCenters.push({ id, name: `새 작업장 ${n}`, laborRate: 30000, overheadRate: 20000, capacity: 480 });
      }),
    updateWorkCenter: (id, patch) =>
      edit((sc) => {
        sc.workCenters = sc.workCenters.map((w) => (w.id === id ? { ...w, ...patch, id: w.id } : w));
      }),
    removeWorkCenter: (id) => {
      const s = get();
      const used = s.work.routings.flatMap((r) => r.ops.filter((o) => o.workCenter === id).map(() => r.item));
      if (used.length || s.work.workCenters.length <= 1) {
        const name = s.work.workCenters.find((w) => w.id === id)?.name ?? id;
        return set({
          editIssue: {
            level: 'info', code: 'WC_USED', item: used[0],
            message: used.length ? `${name} 은(는) 공정 ${used.length}개가 쓰고 있어 지울 수 없습니다.` : '작업장은 하나는 남아 있어야 합니다.',
            why: '작업장은 공정이 수행되는 곳이고 임률과 간접비 배부율을 가집니다. 공정이 참조하는 작업장을 지우면 그 공정의 가공비를 계산할 수 없게 됩니다. 먼저 공정의 작업장을 다른 곳으로 바꾸십시오.',
            concept: 'rt.workCenter',
          },
        });
      }
      edit((sc) => {
        sc.workCenters = sc.workCenters.filter((w) => w.id !== id);
      });
    },
    updateLine: (parent, child, patch) =>
      edit((sc) => {
        const b = bomOf(sc, parent);
        b.lines = b.lines.map((l) => (l.child === child ? { ...l, ...patch } : l));
      }),
    removeLine: (parent, child) =>
      edit((sc) => {
        const b = bomOf(sc, parent);
        b.lines = b.lines.filter((l) => l.child !== child);
      }),
    addLine: (parent, child, qty) => {
      const issue = cycleIssue(parent, child);
      if (issue) return set({ editIssue: issue });
      edit((sc) => {
        const b = bomOf(sc, parent);
        const hit = b.lines.find((l) => l.child === child && !l.option);
        if (hit) hit.qty += qty;
        else b.lines.push({ child, qty });
      });
    },
    moveLine: (from, child, to) => {
      if (from === to) return;
      const issue = cycleIssue(to, child);
      if (issue) return set({ editIssue: issue });
      edit((sc) => {
        const src = bomOf(sc, from);
        const line = src.lines.find((l) => l.child === child);
        if (!line) return;
        src.lines = src.lines.filter((l) => l !== line);
        bomOf(sc, to).lines.push({ ...line, op: undefined });
      });
    },
    updateItem: (id, patch) =>
      edit((sc) => {
        sc.items = sc.items.map((i) => (i.id === id ? { ...i, ...patch } : i));
      }),
    addItem: (item, parent, qty) => {
      if (get().work.items.some((i) => i.id === item.id)) {
        return set({
          editIssue: {
            level: 'error', code: 'DUP_ITEM', item: item.id,
            message: `품번 ${item.id} 은(는) 이미 품목 마스터에 있습니다.`,
            why: '품번은 품목을 가리키는 유일한 키입니다. 같은 품번을 두 번 등록하면 재고와 소요량이 어느 품목의 것인지 구분할 수 없습니다.',
            concept: 'bom.itemCode',
          },
        });
      }
      edit((sc) => {
        sc.items.push(item);
        bomOf(sc, parent).lines.push({ child: item.id, qty });
      });
    },
    createVersion: () => {
      const s = get();
      const prev = s.versions[s.versions.length - 1];
      const changed = new Set(diffBoms(prev.boms, s.work.boms).map((d) => d.parent));
      if (!changed.size) {
        return set({
          editIssue: {
            level: 'info', code: 'NO_CHANGE', message: '직전 버전과 달라진 것이 없습니다.',
            why: 'BOM 버전은 구성이 바뀌었을 때만 새로 만듭니다. 변경 없이 버전만 늘리면 어느 버전으로 만들었는지 추적하기 어려워집니다.', concept: 'bom.revision',
          },
        });
      }
      const rev = String.fromCharCode(65 + s.versions.length);
      const work = cloneScenario(s.work);
      for (const b of work.boms) if (changed.has(b.parent)) b.revision = rev;
      set({
        work,
        versions: [...s.versions, { label: `Rev ${rev}`, note: `${changed.size}개 BOM 변경`, boms: cloneBoms(work.boms) }],
        cmpVersion: s.versions.length - 1,
        dirty: true,
        editIssue: undefined,
      });
    },
    resetWork: () => {
      if (get().scenarioId === CUSTOM_ID) {
        // 내 BOM 은 되돌릴 원본이 없다. 이름은 두고 내용만 빈 제품으로 돌린다.
        const lib = ensureActive();
        commit(updateBom(lib, lib.activeId!, { scenario: blankCustom() }));
      }
      set({ ...scenarioState(get().scenarioId), editing: get().editing });
    },
  };
});

export const currentLesson = (s: State) => LESSONS.find((l) => l.id === s.lessonId);
