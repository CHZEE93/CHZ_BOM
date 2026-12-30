import type { Item, ItemType, Procurement, Scenario } from '../domain/types';
import { CUSTOM_ID, blankCustom } from './scenarios/custom';

/**
 * 내 BOM 보관함.
 * 직접 만든 BOM 여러 개를 이 브라우저(localStorage)에 보관하고,
 * 같은 모양 그대로 파일이나 Google 드라이브에 저장한다.
 */
export interface SavedBom {
  id: string;
  name: string;
  /** 마지막으로 고친 시각 (ms). 기기 사이에서 어느 쪽이 최신인지 가리는 기준. */
  updatedAt: number;
  /** 지운 BOM 은 내용 없이 표시만 남긴다. 다른 기기에서 되살아나지 않게 하려는 것. */
  deleted?: boolean;
  scenario?: Scenario;
  /** 드라이브와 마지막으로 맞췄을 때의 updatedAt. 이 기기에만 두고 올리지 않는다. */
  syncedAt?: number;
}

export interface Library {
  version: 1;
  /** 지금 열려 있는 BOM. 이 기기에만 둔다. */
  activeId?: string;
  boms: SavedBom[];
}

const KEY = 'chz_bom.library';
const OLD_KEY = 'chz_bom.custom';
/** 지운 표시를 보관하는 기간. 그 안에 한 번도 동기화하지 않은 기기에서는 되살아날 수 있다. */
const TOMBSTONE_MS = 90 * 24 * 3600 * 1000;

export const newId = (): string => {
  try {
    return crypto.randomUUID();
  } catch {
    return `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  }
};

const TYPES: ItemType[] = ['FG', 'SEMI', 'PART', 'RAW', 'CONSUMABLE', 'PACKAGING', 'PHANTOM', 'BYPRODUCT'];
const PROCS: Procurement[] = ['MAKE', 'BUY', 'SUBCON', 'NONE'];
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const num = (x: unknown, d: number) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const str = (x: unknown, d: string) => (typeof x === 'string' && x.trim() ? x : d);

/**
 * 파일이나 드라이브에서 읽은 내용을 화면이 그릴 수 있는 시나리오로 다듬는다.
 * 밖에서 온 데이터는 믿지 않는다: 모양이 맞지 않는 줄은 버리고, 쓸 수 없으면 null.
 */
export function normalizeScenario(x: unknown): Scenario | null {
  if (!isObj(x) || !Array.isArray(x.items)) return null;
  const base = blankCustom();
  const items: Item[] = [];
  const seen = new Set<string>();
  for (const raw of x.items) {
    if (!isObj(raw) || typeof raw.id !== 'string' || !raw.id || seen.has(raw.id)) continue;
    seen.add(raw.id);
    const type = TYPES.includes(raw.type as ItemType) ? (raw.type as ItemType) : 'PART';
    const procurement = PROCS.includes(raw.procurement as Procurement) ? (raw.procurement as Procurement) : 'BUY';
    items.push({ ...(raw as unknown as Item), id: raw.id, name: str(raw.name, raw.id), type, procurement, uom: str(raw.uom, 'EA'), leadTime: Math.max(0, num(raw.leadTime, 1)) });
  }
  const root = typeof x.root === 'string' && seen.has(x.root) ? x.root : undefined;
  if (!root) return null;

  const boms = (Array.isArray(x.boms) ? x.boms : []).flatMap((b) => {
    if (!isObj(b) || typeof b.parent !== 'string' || !seen.has(b.parent) || !Array.isArray(b.lines)) return [];
    const lines = b.lines.filter((l) => isObj(l) && typeof l.child === 'string' && seen.has(l.child) && l.child !== b.parent && typeof l.qty === 'number' && Number.isFinite(l.qty) && l.qty > 0);
    return [{ ...b, parent: b.parent, baseQty: Math.max(0.0001, num(b.baseQty, 1)), revision: str(b.revision, 'A'), effectiveFrom: str(b.effectiveFrom, '2026-01-01'), lines }];
  }) as Scenario['boms'];

  const workCenters = (Array.isArray(x.workCenters) ? x.workCenters : []).flatMap((w) =>
    isObj(w) && typeof w.id === 'string' && w.id ? [{ ...w, id: w.id, name: str(w.name, w.id), laborRate: Math.max(0, num(w.laborRate, 0)), overheadRate: Math.max(0, num(w.overheadRate, 0)) }] : [],
  ) as Scenario['workCenters'];
  if (!workCenters.length) workCenters.push(...base.workCenters);
  const wcIds = new Set(workCenters.map((w) => w.id));

  const routings = (Array.isArray(x.routings) ? x.routings : []).flatMap((r) => {
    if (!isObj(r) || typeof r.item !== 'string' || !seen.has(r.item) || !Array.isArray(r.ops)) return [];
    const ops = r.ops
      .filter((o) => isObj(o) && typeof o.seq === 'number')
      .map((o) => ({ ...o, name: str(o.name, '공정'), workCenter: wcIds.has(o.workCenter as string) ? o.workCenter : workCenters[0].id, setup: Math.max(0, num(o.setup, 0)), run: Math.max(0, num(o.run, 0)) }));
    return [{ item: r.item, ops }];
  }) as Scenario['routings'];

  const stock = (Array.isArray(x.stock) ? x.stock : []).filter((s) => isObj(s) && typeof s.item === 'string' && seen.has(s.item)) as Scenario['stock'];
  const conversions = (Array.isArray(x.conversions) ? x.conversions : []).filter((c) => isObj(c) && typeof c.item === 'string' && seen.has(c.item)) as Scenario['conversions'];

  // 옵션·설계 관점·ECO 는 품목을 가리키는 곳이 많아 검증하기 어렵다. 모양이 맞을 때만 가져온다.
  const options = Array.isArray(x.options) && x.options.every((o) => isObj(o) && typeof o.id === 'string' && Array.isArray(o.choices) && o.choices.length > 0) ? (x.options as Scenario['options']) : undefined;
  const groups = new Set((options ?? []).map((o) => o.id));
  for (const b of boms) b.lines = b.lines.filter((l) => !l.option || groups.has(l.option.group));

  return {
    ...base,
    name: str(x.name, base.name),
    industry: str(x.industry, base.industry),
    summary: str(x.summary, base.summary),
    strategy: (['MTS', 'MTO', 'ATO', 'CTO', 'ETO'] as const).includes(x.strategy as never) ? (x.strategy as Scenario['strategy']) : base.strategy,
    process: (['discrete', 'process', 'repetitive', 'batch', 'project'] as const).includes(x.process as never) ? (x.process as Scenario['process']) : base.process,
    root,
    defaultQty: Math.max(1, Math.round(num(x.defaultQty, 10))),
    items,
    boms,
    routings,
    workCenters,
    stock,
    conversions,
    ...(options ? { options } : {}),
    id: CUSTOM_ID,
    code: 'M',
  };
}

const normalizeBom = (x: unknown): SavedBom | null => {
  if (!isObj(x) || typeof x.id !== 'string' || !x.id) return null;
  const updatedAt = num(x.updatedAt, 0);
  if (x.deleted) return { id: x.id, name: str(x.name, '삭제됨'), updatedAt, deleted: true };
  const scenario = normalizeScenario(x.scenario);
  if (!scenario) return null;
  const name = str(x.name, scenario.name);
  return { id: x.id, name, updatedAt, scenario: { ...scenario, name }, ...(typeof x.syncedAt === 'number' ? { syncedAt: x.syncedAt } : {}) };
};

export function normalizeLibrary(x: unknown): Library {
  const boms: SavedBom[] = [];
  const seen = new Set<string>();
  if (isObj(x) && Array.isArray(x.boms)) {
    for (const raw of x.boms) {
      const b = normalizeBom(raw);
      if (b && !seen.has(b.id)) {
        seen.add(b.id);
        boms.push(b);
      }
    }
  }
  const activeId = isObj(x) && typeof x.activeId === 'string' && boms.some((b) => b.id === x.activeId && !b.deleted) ? x.activeId : undefined;
  return { version: 1, activeId, boms };
}

export const liveBoms = (lib: Library): SavedBom[] => lib.boms.filter((b) => !b.deleted && b.scenario);
export const activeBom = (lib: Library): SavedBom | undefined => liveBoms(lib).find((b) => b.id === lib.activeId);

/** 새 BOM 을 만들어 연다. from 이 있으면 그 내용을 복사해 시작한다. */
export function addBom(lib: Library, name: string, from?: Scenario, now = Date.now()): Library {
  const scenario = normalizeScenario(from ?? blankCustom()) ?? blankCustom();
  const id = newId();
  return { ...lib, activeId: id, boms: [...lib.boms, { id, name, updatedAt: now, scenario: { ...scenario, name } }] };
}

export const uniqueName = (lib: Library, want: string): string => {
  const names = new Set(liveBoms(lib).map((b) => b.name));
  if (!names.has(want)) return want;
  for (let n = 2; ; n++) if (!names.has(`${want} ${n}`)) return `${want} ${n}`;
};

export function updateBom(lib: Library, id: string, patch: { name?: string; scenario?: Scenario }, now = Date.now()): Library {
  return {
    ...lib,
    boms: lib.boms.map((b) => {
      if (b.id !== id || b.deleted) return b;
      const name = patch.name?.trim() || b.name;
      const scenario = patch.scenario ?? b.scenario!;
      return { ...b, name, scenario: { ...scenario, name }, updatedAt: Math.max(now, b.updatedAt + 1) };
    }),
  };
}

export function removeBom(lib: Library, id: string, now = Date.now()): Library {
  const boms = lib.boms.map((b) => (b.id === id ? { id: b.id, name: b.name, updatedAt: Math.max(now, b.updatedAt + 1), deleted: true as const, syncedAt: b.syncedAt } : b));
  const next: Library = { ...lib, boms };
  if (lib.activeId === id) next.activeId = liveBoms(next).sort((a, b) => b.updatedAt - a.updatedAt)[0]?.id;
  return next;
}

/* ───────── 이 브라우저에 저장 ───────── */

let cache: Library | undefined;

const read = (): Library => {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return normalizeLibrary(JSON.parse(raw));
    // 보관함이 생기기 전에 저장해 둔 BOM 하나를 옮겨 온다
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const sc = normalizeScenario(JSON.parse(old));
      if (sc) return addBom({ version: 1, boms: [] }, sc.name === '내 BOM' ? '내 BOM 1' : sc.name, sc);
    }
  } catch {
    /* 저장소를 쓸 수 없거나 내용이 깨진 경우 */
  }
  return { version: 1, boms: [] };
};

export const getLibrary = (): Library => (cache ??= read());

/** 보관함을 바꾸고 이 브라우저에 저장한다. 저장하지 못했으면 false. */
export function commitLibrary(lib: Library): boolean {
  cache = lib;
  try {
    localStorage.setItem(KEY, JSON.stringify(lib));
    localStorage.removeItem(OLD_KEY);
    return true;
  } catch {
    return false;
  }
}

/** 테스트용: 메모리에 든 보관함을 비운다 */
export const resetLibraryCache = (): void => {
  cache = undefined;
};

/** 지금 열려 있는 내 BOM. 하나도 없으면 빈 작업본 (보관함에는 아직 넣지 않는다). */
export const activeScenario = (): Scenario => {
  const b = activeBom(getLibrary());
  return b?.scenario ? structuredClone(b.scenario) : blankCustom();
};

/* ───────── 병합: 기기와 드라이브 사이 ───────── */

export interface MergeResult {
  library: Library;
  /** 양쪽에서 따로 고쳐 사본으로 남긴 BOM 이름 */
  conflicts: string[];
}

/**
 * 이 기기의 보관함과 드라이브의 보관함을 합친다.
 * BOM 마다 나중에 고친 쪽을 남긴다. 마지막 동기화 뒤에 양쪽에서 모두 고쳤으면
 * 진 쪽을 "(충돌 사본)"으로 따로 남겨 아무것도 잃지 않게 한다.
 */
export function mergeLibraries(local: Library, remote: Library, now = Date.now()): MergeResult {
  const out: SavedBom[] = [];
  const conflicts: string[] = [];
  const remoteById = new Map(remote.boms.map((b) => [b.id, b]));
  const localIds = new Set(local.boms.map((b) => b.id));

  for (const l of local.boms) {
    const r = remoteById.get(l.id);
    if (!r) {
      out.push(l);
      continue;
    }
    if (l.updatedAt === r.updatedAt) {
      out.push({ ...l, syncedAt: l.updatedAt });
      continue;
    }
    const bothChanged = l.syncedAt !== undefined && l.updatedAt > l.syncedAt && r.updatedAt > l.syncedAt;
    const [win, lose] = l.updatedAt > r.updatedAt ? [l, r] : [r, l];
    out.push({ ...win, syncedAt: win === r ? r.updatedAt : l.syncedAt });
    if (bothChanged && !lose.deleted && lose.scenario && JSON.stringify(lose.scenario) !== JSON.stringify(win.scenario)) {
      const name = `${lose.name} (충돌 사본)`;
      out.push({ id: newId(), name, updatedAt: now, scenario: { ...lose.scenario, name } });
      conflicts.push(lose.name);
    }
  }
  for (const r of remote.boms) if (!localIds.has(r.id)) out.push({ ...r, syncedAt: r.updatedAt });

  const boms = out.filter((b) => !b.deleted || now - b.updatedAt < TOMBSTONE_MS);
  const activeId = boms.some((b) => b.id === local.activeId && !b.deleted) ? local.activeId : undefined;
  return { library: { version: 1, activeId, boms }, conflicts };
}

/**
 * 동기화가 도는 사이에 이 기기에서 더 고친 것이 있을 수 있다.
 * 동기화 결과(synced)를 지금 보관함(current)에 얹되, 그 사이에 고친 BOM 은 지금 것을 남긴다.
 */
export function applySynced(current: Library, synced: Library): Library {
  const byId = new Map(synced.boms.map((b) => [b.id, b]));
  const seen = new Set<string>();
  const boms: SavedBom[] = [];
  for (const c of current.boms) {
    seen.add(c.id);
    const s = byId.get(c.id);
    if (!s) boms.push(c);
    else if (c.updatedAt > s.updatedAt) boms.push({ ...c, syncedAt: s.syncedAt });
    else boms.push(s);
  }
  for (const s of synced.boms) if (!seen.has(s.id)) boms.push(s);
  const activeId = boms.some((b) => b.id === current.activeId && !b.deleted) ? current.activeId : undefined;
  return { version: 1, activeId, boms };
}

/** 드라이브에 올릴 모양: 이 기기에만 두는 값은 뺀다 */
export const toRemote = (lib: Library): Library => ({
  version: 1,
  boms: lib.boms.map(({ syncedAt: _s, ...b }) => b),
});

/** 올린 뒤: 지금 내용이 드라이브와 같다고 표시한다 */
export const markSynced = (lib: Library): Library => ({ ...lib, boms: lib.boms.map((b) => ({ ...b, syncedAt: b.updatedAt })) });

/** 드라이브에 올릴 필요가 있는지 가리는 지문 */
export const signature = (lib: Library): string =>
  lib.boms.map((b) => `${b.id}:${b.updatedAt}:${b.deleted ? 1 : 0}`).sort().join('|');

/* ───────── 파일로 내보내기 · 가져오기 ───────── */

export interface ExportFile {
  format: 'chz_bom';
  version: 1;
  exportedAt: string;
  boms: { name: string; scenario: Scenario }[];
}

export const exportFile = (boms: SavedBom[], now = new Date()): ExportFile => ({
  format: 'chz_bom',
  version: 1,
  exportedAt: now.toISOString(),
  boms: boms.filter((b) => !b.deleted && b.scenario).map((b) => ({ name: b.name, scenario: b.scenario! })),
});

/** 내보낸 파일의 글자를 읽어 보관함에 새 BOM 으로 더한다. 같은 이름이 있으면 번호를 붙인다. */
export function importInto(lib: Library, text: string, now = Date.now()): { library: Library; added: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('JSON 파일이 아닙니다.');
  }
  // 내보내기 파일, 보관함 통째, 시나리오 하나 — 세 모양을 모두 받는다
  const list: { name?: unknown; scenario: unknown }[] =
    isObj(data) && Array.isArray(data.boms) ? (data.boms as { name?: unknown; scenario: unknown }[]) : isObj(data) && Array.isArray(data.items) ? [{ name: data.name, scenario: data }] : [];
  let next = lib;
  const added: string[] = [];
  for (const e of list) {
    if (!isObj(e) || (e as { deleted?: unknown }).deleted) continue;
    const sc = normalizeScenario(e.scenario);
    if (!sc) continue;
    const name = uniqueName(next, str(e.name, sc.name));
    next = addBom(next, name, sc, now + added.length);
    added.push(name);
  }
  if (!added.length) throw new Error('이 파일에서 가져올 수 있는 BOM을 찾지 못했습니다.');
  return { library: next, added };
}
