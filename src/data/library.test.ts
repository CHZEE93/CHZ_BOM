import { beforeEach, describe, expect, it } from 'vitest';
import { type DriveApi, DriveError, syncLibrary } from '../cloud/drive';
import { useStore } from '../state/store';
import {
  type Library, activeBom, addBom, applySynced, commitLibrary, exportFile, getLibrary, importInto, liveBoms, markSynced, mergeLibraries, normalizeLibrary,
  normalizeScenario, removeBom, resetLibraryCache, signature, toRemote, updateBom,
} from './library';
import { SCENARIOS } from './scenarios';
import { blankCustom } from './scenarios/custom';

const empty = (): Library => ({ version: 1, boms: [] });
const withItem = (name: string) => {
  const sc = blankCustom();
  sc.items.push({ id: 'X-1', name, type: 'PART', procurement: 'BUY', uom: 'EA', leadTime: 3, price: 100 });
  sc.boms[0].lines.push({ child: 'X-1', qty: 2 });
  return sc;
};

/** 메모리에만 있는 가짜 드라이브. 여러 기기가 같은 것을 함께 쓴다. */
function fakeDrive() {
  const state = { id: undefined as string | undefined, data: undefined as unknown, writes: 0, reads: 0 };
  const api: DriveApi = {
    me: async () => ({ name: '테스트', email: 'tester@example.com' }),
    find: async () => state.id,
    read: async (id) => {
      state.reads += 1;
      if (id !== state.id) throw new DriveError(404, 'File not found');
      return JSON.parse(JSON.stringify(state.data));
    },
    write: async (id, data) => {
      state.writes += 1;
      state.id = id ?? 'file-1';
      state.data = JSON.parse(JSON.stringify(data));
      return state.id;
    },
  };
  return { api, state };
}

describe('보관함', () => {
  it('BOM 을 더하고, 고치고, 지운다', () => {
    let lib = addBom(empty(), '첫 BOM', undefined, 1000);
    const id = lib.activeId!;
    expect(liveBoms(lib).map((b) => b.name)).toEqual(['첫 BOM']);
    lib = updateBom(lib, id, { scenario: withItem('볼트') }, 2000);
    expect(activeBom(lib)!.scenario!.items).toHaveLength(2);
    expect(activeBom(lib)!.updatedAt).toBe(2000);
    lib = removeBom(lib, id, 3000);
    expect(liveBoms(lib)).toHaveLength(0);
    // 지운 표시는 남고 내용은 버린다
    expect(lib.boms[0]).toMatchObject({ id, deleted: true });
    expect(lib.boms[0].scenario).toBeUndefined();
    expect(lib.activeId).toBeUndefined();
  });

  it('시계가 뒤로 가도 고친 시각은 늘어난다', () => {
    let lib = addBom(empty(), 'A', undefined, 5000);
    lib = updateBom(lib, lib.activeId!, { name: 'B' }, 100);
    expect(activeBom(lib)!.updatedAt).toBe(5001);
  });

  it('밖에서 온 데이터는 다듬어서 받는다', () => {
    expect(normalizeScenario(null)).toBeNull();
    expect(normalizeScenario({ items: [{ id: 'A' }], root: 'NOPE' })).toBeNull();
    const sc = normalizeScenario({
      id: 'hacked', code: 'Z', root: 'A',
      items: [{ id: 'A', name: '완제품', type: 'FG', procurement: 'MAKE' }, { id: 'B', type: '이상한값' }, { id: 'A', name: '중복' }, 'garbage'],
      boms: [{ parent: 'A', lines: [{ child: 'B', qty: 2 }, { child: 'GHOST', qty: 1 }, { child: 'B', qty: -1 }, { child: 'A', qty: 1 }] }, { parent: 'GHOST', lines: [] }],
      routings: [{ item: 'A', ops: [{ seq: 10, workCenter: '없는곳' }] }],
    })!;
    expect([sc.id, sc.code]).toEqual(['custom', 'M']);
    expect(sc.items.map((i) => i.id)).toEqual(['A', 'B']);
    expect(sc.items[1]).toMatchObject({ type: 'PART', procurement: 'BUY', uom: 'EA' });
    expect(sc.boms).toHaveLength(1);
    expect(sc.boms[0].lines).toEqual([{ child: 'B', qty: 2 }]);
    expect(sc.routings[0].ops[0].workCenter).toBe(sc.workCenters[0].id);
  });

  it('예제 시나리오 다섯 개를 모두 복사해 올 수 있다', () => {
    for (const src of SCENARIOS) {
      const sc = normalizeScenario(src)!;
      expect(sc.items).toHaveLength(src.items.length);
      expect(sc.boms.flatMap((b) => b.lines)).toHaveLength(src.boms.flatMap((b) => b.lines).length);
      expect(sc.routings.flatMap((r) => r.ops)).toHaveLength(src.routings.flatMap((r) => r.ops).length);
    }
  });

  it('내보낸 파일을 다시 가져오면 같은 내용이 새 BOM 으로 들어온다', () => {
    let lib = addBom(empty(), '펌프 시제품', withItem('볼트'), 1000);
    const text = JSON.stringify(exportFile(liveBoms(lib)));
    const res = importInto(lib, text, 2000);
    lib = res.library;
    expect(res.added).toEqual(['펌프 시제품 2']);
    const [a, b] = liveBoms(lib);
    expect(a.id).not.toBe(b.id);
    expect({ ...b.scenario, name: '' }).toEqual({ ...a.scenario, name: '' });
  });

  it('가져올 수 없는 파일은 이유를 알려 준다', () => {
    expect(() => importInto(empty(), '이건 JSON 이 아님')).toThrow('JSON 파일이 아닙니다');
    expect(() => importInto(empty(), '{"boms":[{"name":"x","scenario":{}}]}')).toThrow('가져올 수 있는 BOM');
    expect(() => importInto(empty(), '[1,2,3]')).toThrow('가져올 수 있는 BOM');
  });
});

describe('기기와 드라이브 합치기', () => {
  it('서로 없는 BOM 은 양쪽 것을 모두 남긴다', () => {
    const a = addBom(empty(), 'A', undefined, 1000);
    const b = addBom(empty(), 'B', undefined, 1000);
    const { library, conflicts } = mergeLibraries(a, toRemote(b), 5000);
    expect(liveBoms(library).map((x) => x.name).sort()).toEqual(['A', 'B']);
    expect(conflicts).toEqual([]);
    expect(library.activeId).toBe(a.activeId);
  });

  it('같은 BOM 은 나중에 고친 쪽이 남는다', () => {
    const base = markSynced(addBom(empty(), 'A', undefined, 1000));
    const id = base.activeId!;
    const remote = toRemote(updateBom(base, id, { scenario: withItem('드라이브에서 고침') }, 3000));
    const { library, conflicts } = mergeLibraries(base, remote, 5000);
    expect(activeBom(library)!.scenario!.items[1].name).toBe('드라이브에서 고침');
    expect(conflicts).toEqual([]);
    expect(liveBoms(library)).toHaveLength(1);
  });

  it('양쪽에서 따로 고쳤으면 진 쪽을 사본으로 남긴다', () => {
    const base = markSynced(addBom(empty(), 'A', undefined, 1000));
    const id = base.activeId!;
    const local = updateBom(base, id, { scenario: withItem('이 기기에서 고침') }, 2000);
    const remote = toRemote(updateBom(base, id, { scenario: withItem('다른 기기에서 고침') }, 3000));
    const { library, conflicts } = mergeLibraries(local, remote, 5000);
    expect(conflicts).toEqual(['A']);
    const names = Object.fromEntries(liveBoms(library).map((b) => [b.name, b.scenario!.items[1].name]));
    expect(names).toEqual({ A: '다른 기기에서 고침', 'A (충돌 사본)': '이 기기에서 고침' });
  });

  it('다른 기기에서 지운 BOM 은 이 기기에서도 지워지고, 오래된 지운 표시는 정리된다', () => {
    const base = markSynced(addBom(empty(), 'A', undefined, 1000));
    const remote = toRemote(removeBom(base, base.activeId!, 2000));
    const soon = mergeLibraries(base, remote, 3000).library;
    expect(liveBoms(soon)).toHaveLength(0);
    expect(soon.boms).toHaveLength(1);
    expect(soon.activeId).toBeUndefined();
    const later = mergeLibraries(base, remote, 2000 + 91 * 24 * 3600 * 1000).library;
    expect(later.boms).toHaveLength(0);
  });

  it('맞추는 사이에 더 고친 것은 덮어쓰지 않고, 가짜 충돌도 만들지 않는다', () => {
    const start = addBom(empty(), 'A', undefined, 1000);
    const id = start.activeId!;
    const synced = markSynced(start); // 드라이브에는 1000 시점이 올라갔다
    const edited = updateBom(start, id, { scenario: withItem('맞추는 사이에 고침') }, 2000);
    const now = applySynced(edited, synced);
    expect(activeBom(now)!.scenario!.items[1].name).toBe('맞추는 사이에 고침');
    expect(activeBom(now)!.syncedAt).toBe(1000);
    // 다음 동기화: 드라이브에는 1000 시점 그대로다. 충돌이 아니라 그냥 올리면 된다.
    const next = mergeLibraries(now, toRemote(synced), 3000);
    expect(next.conflicts).toEqual([]);
    expect(liveBoms(next.library)).toHaveLength(1);
  });
});

describe('드라이브 동기화', () => {
  it('처음에는 파일을 만들고, 달라진 것이 없으면 다시 올리지 않는다', async () => {
    const { api, state } = fakeDrive();
    const local = addBom(empty(), 'A', withItem('볼트'), 1000);
    const first = await syncLibrary(api, local, undefined, 2000);
    expect([first.uploaded, first.downloaded, state.writes]).toEqual([true, false, 1]);
    expect(activeBom(first.library)!.syncedAt).toBe(1000);
    // 올린 파일에는 이 기기에만 두는 값이 없다
    expect(JSON.stringify(state.data)).not.toMatch(/syncedAt|activeId/);
    const second = await syncLibrary(api, first.library, first.fileId, 3000);
    expect([second.uploaded, second.downloaded, state.writes]).toEqual([false, false, 1]);
  });

  it('두 기기가 번갈아 맞추면 같은 보관함이 된다', async () => {
    const { api } = fakeDrive();
    let pc = addBom(empty(), 'PC에서 만든 것', undefined, 1000);
    let laptop = addBom(empty(), '노트북에서 만든 것', undefined, 1100);
    pc = (await syncLibrary(api, pc, undefined, 2000)).library;
    const l1 = await syncLibrary(api, laptop, undefined, 2100);
    laptop = l1.library;
    expect([l1.uploaded, l1.downloaded]).toEqual([true, true]);
    const p2 = await syncLibrary(api, pc, undefined, 2200);
    pc = p2.library;
    expect([p2.uploaded, p2.downloaded]).toEqual([false, true]);
    expect(signature(pc)).toBe(signature(laptop));
    expect(liveBoms(pc).map((b) => b.name).sort()).toEqual(['PC에서 만든 것', '노트북에서 만든 것']);

    // 노트북에서 하나를 고치고 하나를 지운다 → PC 가 그대로 따라온다
    const keep = liveBoms(laptop).find((b) => b.name === 'PC에서 만든 것')!;
    const drop = liveBoms(laptop).find((b) => b.name === '노트북에서 만든 것')!;
    laptop = removeBom(updateBom(laptop, keep.id, { scenario: withItem('노트북에서 고침') }, 3000), drop.id, 3100);
    laptop = (await syncLibrary(api, laptop, undefined, 3200)).library;
    pc = (await syncLibrary(api, pc, undefined, 3300)).library;
    expect(liveBoms(pc).map((b) => [b.name, b.scenario!.items[1]?.name])).toEqual([['PC에서 만든 것', '노트북에서 고침']]);
  });

  it('기억해 둔 파일이 사라졌으면 새로 만든다', async () => {
    const { api, state } = fakeDrive();
    const local = addBom(empty(), 'A', undefined, 1000);
    const res = await syncLibrary(api, local, 'gone-file', 2000);
    expect(res.fileId).toBe('file-1');
    expect(state.writes).toBe(1);
  });

  it('드라이브의 내용이 깨져 있어도 이 기기의 BOM 은 잃지 않는다', async () => {
    const { api, state } = fakeDrive();
    state.id = 'file-1';
    state.data = { boms: [{ id: 'broken' }, 'garbage', { id: 'ok', name: '멀쩡한 것', updatedAt: 500, scenario: blankCustom() }] };
    const local = addBom(empty(), 'A', undefined, 1000);
    const res = await syncLibrary(api, local, undefined, 2000);
    expect(liveBoms(res.library).map((b) => b.name).sort()).toEqual(['A', '멀쩡한 것']);
    expect(normalizeLibrary(state.data).boms).toHaveLength(2);
  });

  it('드라이브가 거절하면 오류를 그대로 올려 보낸다', async () => {
    const { api } = fakeDrive();
    api.find = async () => {
      throw new DriveError(401, 'Invalid Credentials');
    };
    await expect(syncLibrary(api, empty())).rejects.toMatchObject({ status: 401 });
  });
});

describe('화면 상태와 보관함', () => {
  beforeEach(() => {
    resetLibraryCache();
    commitLibrary({ version: 1, boms: [] });
    useStore.setState({ library: getLibrary() });
    useStore.getState().loadScenario('pump');
  });

  it('내 BOM 을 처음 열면 하나가 만들어지고, 고치면 보관함에 저장된다', () => {
    const s = useStore.getState();
    s.openBom();
    expect(liveBoms(getLibrary()).map((b) => b.name)).toEqual(['내 BOM 1']);
    expect(useStore.getState().scenarioId).toBe('custom');
    useStore.getState().addChild(useStore.getState().work.root);
    expect(activeBom(getLibrary())!.scenario!.items).toHaveLength(2);
    expect(useStore.getState().library).toBe(getLibrary());
  });

  it('BOM 을 여러 개 만들어 오가도 내용이 섞이지 않는다', () => {
    const g = () => useStore.getState();
    g().openBom();
    const first = getLibrary().activeId!;
    g().addChild(g().work.root);
    g().addChild(g().work.root);
    g().newBom();
    const second = getLibrary().activeId!;
    expect(second).not.toBe(first);
    expect(g().work.items).toHaveLength(1);
    g().addChild(g().work.root);
    g().openBom(first);
    expect(g().work.items).toHaveLength(3);
    g().openBom(second);
    expect(g().work.items).toHaveLength(2);
  });

  it('예제를 복사해 시작하면 예제 원본은 그대로다', () => {
    const g = () => useStore.getState();
    const pump = SCENARIOS.find((s) => s.id === 'pump')!;
    const before = JSON.stringify(pump);
    g().newBom('pump');
    expect(g().work.name).toBe(`${pump.name} 사본`);
    expect(g().work.items).toHaveLength(pump.items.length);
    g().addChild(g().work.root);
    g().renameItem(g().work.root, 'MY-PUMP');
    expect(JSON.stringify(pump)).toBe(before);
    expect(activeBom(getLibrary())!.scenario!.root).toBe('MY-PUMP');
  });

  it('이름을 바꾸고, 복제하고, 지운다', () => {
    const g = () => useStore.getState();
    g().openBom();
    const id = getLibrary().activeId!;
    g().renameBom(id, '  모터 조립품  ');
    expect([activeBom(getLibrary())!.name, g().work.name]).toEqual(['모터 조립품', '모터 조립품']);
    g().duplicateBom(id);
    expect(liveBoms(getLibrary()).map((b) => b.name).sort()).toEqual(['모터 조립품', '모터 조립품 사본']);
    expect(getLibrary().activeId).toBe(id);
    // 열려 있는 것을 지우면 남은 것이 열린다
    g().deleteBom(id);
    expect(g().work.name).toBe('모터 조립품 사본');
    // 마지막 것까지 지우면 빈 BOM 하나로 다시 시작한다
    g().deleteBom(getLibrary().activeId!);
    expect(liveBoms(getLibrary())).toHaveLength(1);
    expect(g().work.items).toHaveLength(1);
  });

  it('처음부터 다시는 이름을 두고 내용만 비운다', () => {
    const g = () => useStore.getState();
    g().openBom();
    g().renameBom(getLibrary().activeId!, '시제품');
    g().addChild(g().work.root);
    g().resetWork();
    expect([g().work.name, g().work.items.length, liveBoms(getLibrary()).length]).toEqual(['시제품', 1, 1]);
  });

  it('다른 기기에서 고친 내용이 내려오면 열려 있는 화면도 바뀐다', () => {
    const g = () => useStore.getState();
    g().openBom();
    const lib = getLibrary();
    const remote = updateBom(lib, lib.activeId!, { scenario: withItem('다른 기기에서 넣은 부품') }, Date.now() + 10_000);
    g().applyLibrary(markSynced(remote));
    expect(g().work.items.map((i) => i.name)).toContain('다른 기기에서 넣은 부품');
  });
});
