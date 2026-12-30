import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type Ctx, type ExNode, applyEco, diffBoms, explode, flatten, isHighlighted, itemOf, makeCtx, walk, whereUsed,
} from '../../domain/bom';
import { activeBom } from '../../data/library';
import { PROC_LABEL, TYPE_LABEL, TYPE_ORDER, fmt } from '../../domain/format';
import type { CompareKind, ItemType, TreeMode } from '../../domain/types';
import { useCtx, useExplosion } from '../../state/hooks';
import { useStore } from '../../state/store';
import { saveState } from '../Library';
import { Check, Empty, Icon, Seg, TypeTile } from '../parts';

const NODE_W = 212;
const NODE_H = 46;
const GAP_X = 52;
const GAP_Y = 8;
const PAD = 16;
const HEAD = 28;

export type Mark = 'added' | 'removed' | 'changed' | 'only';
const MARK_LABEL: Record<Mark, string> = { added: '추가', removed: '삭제', changed: '수량 변경', only: '이 관점에만' };

interface Placed {
  node: ExNode;
  col: number;
  x: number;
  y: number;
  kids: Placed[];
  hasKids: boolean;
}

/** 가상품 노드를 건너뛰고 하위 구성품을 상위에 직접 붙인다 */
function skipPhantoms(ctx: Ctx, n: ExNode, level = 0): ExNode {
  const kids: ExNode[] = [];
  for (const c of n.children) {
    if (itemOf(ctx, c.item).type === 'PHANTOM' && c.children.length) {
      for (const g of skipPhantoms(ctx, c, level).children) {
        kids.push({ ...g, per: g.per * c.per, calc: [`${itemOf(ctx, c.item).name} 전개분`, ...c.calc, ...g.calc] });
      }
    } else kids.push(skipPhantoms(ctx, c, level + 1));
  }
  return { ...n, level, children: kids };
}

/** 내 BOM 이 어디에 저장되어 있는지. 누르면 보관함이 열린다. */
function SaveChip() {
  const cloud = useStore((s) => s.cloud);
  const library = useStore((s) => s.library);
  const set = useStore((s) => s.set);
  const save = saveState(cloud, activeBom(library));
  return (
    <button className={`savechip ${save.tone}`} onClick={() => set({ libraryOpen: true })} title="내 BOM 보관함 열기">
      <Icon name={save.tone === 'ok' || save.tone === 'busy' ? 'cloud' : 'check'} size={12} /> {save.text}
    </button>
  );
}

function useLit(ctx: Ctx) {
  const highlight = useStore((s) => s.highlight);
  const types = useStore((s) => s.highlightTypes);
  const level = useStore((s) => s.level);
  return (item: string, col: number, parent?: string) => isHighlighted({ highlight, types, level }, item, itemOf(ctx, item).type, col, parent);
}

export function TreeCanvas({ root, ctx, up, marks, zoom = 1, fixedOpen, editable }: {
  root: ExNode;
  ctx: Ctx;
  /** 역전개: 왼쪽이 기준 품목, 오른쪽으로 갈수록 상위 */
  up?: boolean;
  marks?: (n: ExNode, parent?: ExNode) => Mark | undefined;
  zoom?: number;
  /** 접기 상태를 무시하고 모두 펼친다 */
  fixedOpen?: boolean;
  /** 품목마다 하위 추가·라인 삭제 버튼을 보여 준다 */
  editable?: boolean;
}) {
  const select = useStore((s) => s.select);
  const collapsed = useStore((s) => s.collapsed);
  const depth = useStore((s) => s.depth);
  const level = useStore((s) => s.level);
  const selectItem = useStore((s) => s.selectItem);
  const toggle = useStore((s) => s.toggleCollapse);
  const addChild = useStore((s) => s.addChild);
  const removeLine = useStore((s) => s.removeLine);
  const lit = useLit(ctx);

  const layout = useMemo(() => {
    const nodes: Placed[] = [];
    let row = 0;
    let maxCol = 0;
    const visit = (n: ExNode, col: number): Placed => {
      const open = fixedOpen || (!collapsed[n.key] && (depth === undefined || col < depth));
      const p: Placed = { node: n, col, x: PAD + col * (NODE_W + GAP_X), y: 0, kids: [], hasKids: n.children.length > 0 };
      nodes.push(p);
      maxCol = Math.max(maxCol, col);
      if (open && n.children.length) {
        p.kids = n.children.map((c) => visit(c, col + 1));
        p.y = p.kids[0].y;
      } else {
        p.y = HEAD + PAD + row * (NODE_H + GAP_Y);
        row += 1;
      }
      return p;
    };
    visit(root, 0);
    return { nodes, maxCol, width: PAD * 2 + (maxCol + 1) * NODE_W + maxCol * GAP_X, height: HEAD + PAD * 2 + row * (NODE_H + GAP_Y) };
  }, [root, collapsed, depth, fixedOpen]);

  const parentOf = new Map<string, ExNode>();
  walk(root, (n, p) => p && parentOf.set(n.key, p));

  // 비교 화면에서는 달라진 노드와 거기까지 가는 경로만 진하게 남긴다
  const onPath = useMemo(() => {
    if (!marks) return null;
    const keep = new Set<string>();
    const visit = (n: ExNode, parent?: ExNode): boolean => {
      let hit = !!marks(n, parent);
      for (const c of n.children) if (visit(c, n)) hit = true;
      if (hit) keep.add(n.key);
      return hit;
    };
    visit(root);
    return keep.size ? keep : null;
  }, [root, marks]);
  const isLit = (n: ExNode, col: number) => (marks ? !onPath || onPath.has(n.key) : lit(n.item, col, parentOf.get(n.key)?.item));

  return (
    <div className="canvas" style={{ width: layout.width * zoom, height: layout.height * zoom }}>
      <div className="canvas-inner" style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}>
        {Array.from({ length: layout.maxCol + 1 }, (_, i) => (
          <div key={i} className={`lvband${level === i ? ' on' : ''}`} style={{ left: PAD + i * (NODE_W + GAP_X) - 8, width: NODE_W + 16, height: layout.height }}>
            <span>{up ? (i === 0 ? '기준 품목' : `${i}단계 상위`) : `LEVEL ${i}`}</span>
          </div>
        ))}
        <svg className="edges" width={layout.width} height={layout.height}>
          {layout.nodes.map((p) => {
            if (!p.kids.length) return null;
            const x0 = p.x + NODE_W;
            const y0 = p.y + NODE_H / 2;
            const xm = x0 + GAP_X / 2;
            const last = p.kids[p.kids.length - 1];
            const dimAll = !isLit(p.node, p.col);
            return (
              <g key={p.node.key} className={dimAll ? 'dim' : ''}>
                <path d={`M${x0} ${y0}H${xm}V${last.y + NODE_H / 2}`} />
                {p.kids.map((k) => (
                  <path key={k.node.key} d={`M${xm} ${k.y + NODE_H / 2}H${k.x}`} className={k.node.blown ? 'dash' : ''} />
                ))}
              </g>
            );
          })}
        </svg>
        {layout.nodes.map((p) => {
          const n = p.node;
          const it = itemOf(ctx, n.item);
          const mark = marks?.(n, parentOf.get(n.key));
          const cls = ['node', `t-${it.type}`];
          if (select === n.item) cls.push('sel');
          if (!isLit(n, p.col)) cls.push('dim');
          if (it.type === 'PHANTOM') cls.push('phantom');
          if (n.excluded) cls.push('excluded');
          if (mark) cls.push(`mk-${mark}`);
          const parent = parentOf.get(n.key);
          const canEdit = editable && !n.excluded && !n.cycle;
          if (canEdit) cls.push('editable');
          return (
            <div key={n.key} className={cls.join(' ')} style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }} onClick={() => selectItem(n.item)} role="button" tabIndex={0}
              onKeyDown={(e) => e.key === 'Enter' && selectItem(n.item)}>
              <TypeTile type={it.type} />
              <div className="node-main">
                <div className="node-name" title={it.name}>{it.name}</div>
                <div className="node-code">
                  {it.id}
                  {it.procurement !== 'NONE' && <i> · {PROC_LABEL[it.procurement]}</i>}
                  {n.line?.subOf && <i> · 대체</i>}
                </div>
              </div>
              <div className="node-qty">
                {p.col > 0 && <span className="per">{n.line?.fixed ? '고정' : `×${fmt(n.per)}`}</span>}
                <span className="req">
                  <b>{n.excluded ? '–' : fmt(n.req)}</b> {up ? (p.col > 0 ? '누적' : '') : it.uom}
                </span>
              </div>
              {mark && <span className="mark">{MARK_LABEL[mark]}</span>}
              {n.cycle && <span className="mark bad">순환</span>}
              {n.excluded && <span className="mark off">미선택 옵션</span>}
              {canEdit && (
                <span className="node-acts">
                  <button title={`${it.name} 아래에 새 하위 품목 추가 (LEVEL ${p.col + 1})`}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (collapsed[n.key]) toggle(n.key);
                      addChild(n.item);
                    }}>
                    <Icon name="plus" size={10} /> 하위
                  </button>
                  {parent && (
                    <button className="del" title={`${itemOf(ctx, parent.item).name} 의 BOM 에서 이 라인 삭제`}
                      onClick={(e) => {
                        e.stopPropagation();
                        removeLine(parent.item, n.line?.subOf ?? n.item);
                        selectItem(parent.item);
                      }}>
                      <Icon name="close" size={10} />
                    </button>
                  )}
                </span>
              )}
              {p.hasKids && !fixedOpen && (
                <button className="twist" title={p.kids.length ? '접기' : '펼치기'}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (depth !== undefined && !p.kids.length && !collapsed[n.key]) useStore.getState().set({ depth: undefined });
                    else toggle(n.key);
                  }}>
                  <Icon name={p.kids.length ? 'minus' : 'plus'} size={10} />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────── 그래프 보기: 품목이 한 번씩만 나오고 여러 상위와 선으로 이어진다 ───────── */

function GraphCanvas({ root, ctx, zoom }: { root: ExNode; ctx: Ctx; zoom: number }) {
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const lit = useLit(ctx);
  const g = useMemo(() => {
    const layer = new Map<string, number>();
    const total = new Map<string, number>();
    const count = new Map<string, number>();
    const edges = new Map<string, { from: string; to: string; per: number; fixed: boolean }>();
    walk(root, (n, p) => {
      if (n.excluded) return;
      layer.set(n.item, Math.max(layer.get(n.item) ?? 0, n.level));
      total.set(n.item, (total.get(n.item) ?? 0) + n.req);
      count.set(n.item, (count.get(n.item) ?? 0) + 1);
      if (p) edges.set(`${p.item}>${n.item}`, { from: p.item, to: n.item, per: n.per, fixed: !!n.line?.fixed });
    });
    const maxL = Math.max(...layer.values());
    const cols: string[][] = Array.from({ length: maxL + 1 }, () => []);
    const order = new Map<string, number>();
    walk(root, (n) => {
      if (!n.excluded && !order.has(n.item)) order.set(n.item, order.size);
    });
    for (const [id, l] of layer) cols[l].push(id);
    const rowOf = new Map<string, number>();
    cols.forEach((col, l) => {
      const score = (id: string) => {
        const ps = [...edges.values()].filter((e) => e.to === id && rowOf.has(e.from)).map((e) => rowOf.get(e.from)!);
        return l === 0 || !ps.length ? order.get(id)! : ps.reduce((a, b) => a + b, 0) / ps.length + order.get(id)! / 1000;
      };
      col.sort((a, b) => score(a) - score(b)).forEach((id, i) => rowOf.set(id, i));
    });
    const maxRows = Math.max(...cols.map((c) => c.length));
    const pos = new Map<string, { x: number; y: number; col: number }>();
    cols.forEach((col, l) => {
      const off = ((maxRows - col.length) * (NODE_H + GAP_Y + 6)) / 2;
      col.forEach((id, i) => pos.set(id, { x: PAD + l * (NODE_W + GAP_X + 40), y: HEAD + PAD + off + i * (NODE_H + GAP_Y + 6), col: l }));
    });
    return {
      pos, total, count, edges: [...edges.values()], maxL,
      width: PAD * 2 + (maxL + 1) * NODE_W + maxL * (GAP_X + 40),
      height: HEAD + PAD * 2 + maxRows * (NODE_H + GAP_Y + 6),
    };
  }, [root]);

  return (
    <div className="canvas" style={{ width: g.width * zoom, height: g.height * zoom }}>
      <div className="canvas-inner" style={{ width: g.width, height: g.height, transform: `scale(${zoom})` }}>
        {Array.from({ length: g.maxL + 1 }, (_, i) => (
          <div key={i} className="lvband" style={{ left: PAD + i * (NODE_W + GAP_X + 40) - 8, width: NODE_W + 16, height: g.height }}>
            <span>LLC {i}</span>
          </div>
        ))}
        <svg className="edges" width={g.width} height={g.height}>
          {g.edges.map((e) => {
            const a = g.pos.get(e.from)!;
            const b = g.pos.get(e.to)!;
            const x0 = a.x + NODE_W;
            const y0 = a.y + NODE_H / 2;
            const x1 = b.x;
            const y1 = b.y + NODE_H / 2;
            const hot = select === e.from || select === e.to;
            const dx = (x1 - x0) / 2;
            return (
              <g key={`${e.from}>${e.to}`} className={hot ? 'hot' : select ? 'dim' : ''}>
                <path d={`M${x0} ${y0}C${x0 + dx} ${y0} ${x1 - dx} ${y1} ${x1} ${y1}`} />
                {hot && (
                  <text x={x1 - 8} y={y1 - 5} textAnchor="end">
                    {e.fixed ? '고정' : `×${fmt(e.per)}`}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {[...g.pos.entries()].map(([id, p]) => {
          const it = itemOf(ctx, id);
          const cls = ['node', `t-${it.type}`];
          if (select === id) cls.push('sel');
          if (!lit(id, p.col)) cls.push('dim');
          if (it.type === 'PHANTOM') cls.push('phantom');
          return (
            <div key={id} className={cls.join(' ')} style={{ left: p.x, top: p.y, width: NODE_W, height: NODE_H }} onClick={() => selectItem(id)} role="button" tabIndex={0}>
              <TypeTile type={it.type} />
              <div className="node-main">
                <div className="node-name" title={it.name}>{it.name}</div>
                <div className="node-code">
                  {it.id}
                  {(g.count.get(id) ?? 0) > 1 && <i> · {g.count.get(id)}곳에서 사용</i>}
                </div>
              </div>
              <div className="node-qty">
                <span className="per">합계</span>
                <span className="req">
                  <b>{fmt(g.total.get(id) ?? 0)}</b> {it.uom}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ───────── 평탄화·요약: 품목별 합계 카드 ───────── */

function FlatCards({ root, ctx }: { root: ExNode; ctx: Ctx }) {
  const select = useStore((s) => s.select);
  const selectItem = useStore((s) => s.selectItem);
  const [leafOnly, setLeafOnly] = useState(false);
  const rows = useMemo(() => flatten(root), [root]);
  const groups = TYPE_ORDER.map((t) => ({
    type: t as ItemType,
    rows: rows.filter((r) => itemOf(ctx, r.item).type === t && (!leafOnly || r.leaf)),
  })).filter((g) => g.rows.length);
  return (
    <div className="flat">
      <div className="flat-note">
        <Seg size="sm" value={leafOnly ? 'leaf' : 'all'} onChange={(v) => setLeafOnly(v === 'leaf')}
          options={[{ value: 'all', label: '요약 BOM (전 품목)' }, { value: 'leaf', label: '평탄화 BOM (최하위만)' }]} />
        <p>
          {leafOnly
            ? '트리 구조를 버리고 최종적으로 조달해야 하는 품목만 남긴 목록입니다. 구매 요청이나 자재 준비에 씁니다.'
            : '같은 품번을 경로와 상관없이 한 줄로 합쳤습니다. 반제품과 그 하위 자재가 함께 보이므로, 금액이나 수량을 위아래로 더하면 중복 집계가 됩니다.'}
        </p>
      </div>
      {groups.map((g) => (
        <section key={g.type}>
          <h4>
            <TypeTile type={g.type} size={18} /> {TYPE_LABEL[g.type]} <em>{g.rows.length}종</em>
          </h4>
          <div className="flat-grid">
            {g.rows.map((r) => {
              const it = itemOf(ctx, r.item);
              return (
                <button key={r.item} className={`flat-card${select === r.item ? ' sel' : ''}${r.blown ? ' phantom' : ''}`} onClick={() => selectItem(r.item)}>
                  <span className="fc-name">{it.name}</span>
                  <span className="fc-code">{it.id}</span>
                  <span className="fc-qty">
                    <b>{fmt(r.total)}</b> {it.uom}
                  </span>
                  <span className="fc-meta">
                    {r.count > 1 ? `${r.count}개 경로 합산` : '1개 경로'} · L{r.levels.sort().join(', L')}
                    {r.blown ? ' · 재고 없음' : ''}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ───────── 비교 ───────── */

export function useCompare() {
  const work = useStore((s) => s.work);
  const options = useStore((s) => s.options);
  const subs = useStore((s) => s.subs);
  const qty = useStore((s) => s.qty);
  const kind = useStore((s) => s.compare);
  const versions = useStore((s) => s.versions);
  const cmpVersion = useStore((s) => s.cmpVersion);
  return useMemo(() => {
    const cur = makeCtx(work, { options, subs });
    const view = kind === 'E' || kind === 'S' ? work.views?.find((v) => v.id === kind) : undefined;
    let left: Ctx | null = null;
    let right: Ctx = cur;
    let leftLabel = '';
    let rightLabel = 'M-BOM (제조)';
    let leftNote = '';
    if (view) {
      left = makeCtx(work, { options, view });
      leftLabel = `${view.label} (${kind === 'E' ? '설계' : '서비스'})`;
      leftNote = view.summary;
    } else if (kind === 'eco' && work.eco) {
      left = cur;
      right = makeCtx(work, { options, subs, boms: applyEco(work.boms, work.eco) });
      leftLabel = `변경 전 · Rev ${work.eco.fromRev}`;
      rightLabel = `변경 후 · Rev ${work.eco.toRev}`;
      leftNote = `${work.eco.id} ${work.eco.title}`;
    } else if (kind === 'snapshot') {
      const v = versions[Math.min(cmpVersion, versions.length - 1)];
      left = makeCtx(work, { options, subs, boms: v.boms });
      leftLabel = `${v.label} (${v.note})`;
      rightLabel = '현재 작업본';
    }
    if (!left) return null;
    const lt = explode(left, left.root, qty);
    const rt = explode(right, right.root, qty);
    const structural = !view;
    const diffs = structural ? diffBoms([...left.boms.values()], [...right.boms.values()]) : [];
    const li = new Set<string>();
    const ri = new Set<string>();
    walk(lt, (n) => li.add(n.item));
    walk(rt, (n) => ri.add(n.item));
    const dmap = new Map(diffs.map((d) => [`${d.parent}>${d.child}`, d.kind]));
    const markL = (n: ExNode, p?: ExNode): Mark | undefined => {
      if (!structural) return ri.has(n.item) ? undefined : 'only';
      const k = p && dmap.get(`${p.item}>${n.item}`);
      return k === 'removed' ? 'removed' : k === 'changed' ? 'changed' : undefined;
    };
    const markR = (n: ExNode, p?: ExNode): Mark | undefined => {
      if (!structural) return li.has(n.item) ? undefined : 'only';
      const k = p && dmap.get(`${p.item}>${n.item}`);
      return k === 'added' ? 'added' : k === 'changed' ? 'changed' : undefined;
    };
    return { left, right, lt, rt, leftLabel, rightLabel, leftNote, markL, markR, diffs, structural, onlyLeft: [...li].filter((i) => !ri.has(i)), onlyRight: [...ri].filter((i) => !li.has(i)) };
  }, [work, options, subs, qty, kind, versions, cmpVersion]);
}

function ComparePanes({ zoom }: { zoom: number }) {
  const c = useCompare();
  const leftRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLDivElement>(null);

  // 두 창은 좁아서 한 번에 다 보이지 않는다. 처음 달라진 노드가 보이도록 맞추고, 스크롤은 함께 움직인다.
  useEffect(() => {
    for (const pane of [leftRef.current, rightRef.current]) {
      const hit = pane?.querySelector<HTMLElement>('.node[class*="mk-"]');
      if (!pane || !hit) continue;
      const pr = pane.getBoundingClientRect();
      const hr = hit.getBoundingClientRect();
      pane.scrollLeft = Math.max(0, hr.right - pr.left + pane.scrollLeft - pane.clientWidth + 28);
      pane.scrollTop = Math.max(0, hr.top - pr.top + pane.scrollTop - 70);
    }
  }, [c, zoom]);
  const sync = (from: HTMLDivElement | null, to: HTMLDivElement | null) => () => {
    if (!from || !to) return;
    if (Math.abs(to.scrollLeft - from.scrollLeft) > 1) to.scrollLeft = from.scrollLeft;
    if (Math.abs(to.scrollTop - from.scrollTop) > 1) to.scrollTop = from.scrollTop;
  };

  if (!c) return <Empty>이 시나리오에는 선택한 비교 대상이 없습니다. 위에서 다른 비교 대상을 고르세요.</Empty>;
  return (
    <div className="compare">
      <div className="pane">
        <header>
          <b>{c.leftLabel}</b>
          <span>{c.leftNote}</span>
        </header>
        <div className="scroll" ref={leftRef} onScroll={() => sync(leftRef.current, rightRef.current)()}>
          <TreeCanvas root={c.lt} ctx={c.left} marks={c.markL} zoom={zoom} fixedOpen />
        </div>
      </div>
      <div className="pane">
        <header>
          <b>{c.rightLabel}</b>
          <span>{c.structural ? `${c.diffs.length}개 라인이 달라집니다` : '제조 순서와 조달 단위로 다시 묶은 구조'}</span>
        </header>
        <div className="scroll" ref={rightRef} onScroll={() => sync(rightRef.current, leftRef.current)()}>
          <TreeCanvas root={c.rt} ctx={c.right} marks={c.markR} zoom={zoom} fixedOpen />
        </div>
      </div>
    </div>
  );
}

/* ───────── 탭 본체 ───────── */

export function TreeView() {
  const ctx = useCtx();
  const s = useStore();
  const [zoom, setZoom] = useState(0.9);
  const exAll = useExplosion(true);
  const exSel = useExplosion(false);
  const ex = s.superBom && ctx.sc.options?.length ? exAll : exSel;
  const shown = useMemo(() => (s.blowPhantom ? skipPhantoms(ctx, ex) : ex), [ctx, ex, s.blowPhantom]);
  const target = s.select && ctx.items.has(s.select) ? s.select : ctx.root;
  const up = useMemo(() => whereUsed(ctx, target), [ctx, target]);
  const sc = ctx.sc;
  const canEdit = s.editing && s.layout === 'tree' && !s.blowPhantom;
  const maxLevel = useMemo(() => {
    let m = 0;
    walk(ex, (n) => {
      if (!n.excluded) m = Math.max(m, n.level);
    });
    return m;
  }, [ex]);

  const cmpOptions: { value: CompareKind; label: string; disabled?: boolean }[] = [
    { value: 'E', label: 'E-BOM ↔ M-BOM', disabled: !sc.views?.some((v) => v.id === 'E') },
    { value: 'S', label: 'S-BOM ↔ M-BOM', disabled: !sc.views?.some((v) => v.id === 'S') },
    { value: 'eco', label: 'ECO 전 ↔ 후', disabled: !sc.eco },
    { value: 'snapshot', label: '저장 버전 ↔ 현재' },
  ];

  return (
    <div className="view">
      <div className="toolbar">
        <Seg<TreeMode> label="전개 방향" value={s.treeMode} onChange={(v) => s.set({ treeMode: v })}
          options={[
            { value: 'explosion', label: '정전개', title: '완제품에서 하위 품목으로' },
            { value: 'implosion', label: '역전개', title: '선택한 품목이 어디에 쓰이는지' },
            { value: 'flat', label: '평탄화', title: '품목별 소요량 합계' },
            { value: 'compare', label: '비교', title: '다른 관점·버전과 나란히' },
          ]} />
        {s.treeMode === 'explosion' && (
          <>
            <Seg size="sm" label="배치" value={s.layout} onChange={(v) => s.set({ layout: v })}
              options={[{ value: 'tree', label: '트리' }, { value: 'graph', label: '그래프' }]} />
            {s.layout === 'tree' && (
              <Seg size="sm" label="펼침 깊이" value={String(s.depth ?? 0)} onChange={(v) => s.set({ depth: v === '0' ? undefined : Number(v), collapsed: {} })}
                options={[{ value: '1', label: '1단계', title: '단일 레벨 BOM' }, { value: '2', label: '2단계' }, { value: '0', label: '전체', title: '다단계 BOM' }]} />
            )}
            <Check checked={s.blowPhantom} onChange={(v) => s.set({ blowPhantom: v })} title="가상품 노드를 건너뛰고 구성품을 상위에 바로 붙여 봅니다">가상품 전개</Check>
            <Check checked={s.exScrap} onChange={(v) => s.set({ exScrap: v })}>스크랩률</Check>
            <Check checked={s.exYield} onChange={(v) => s.set({ exYield: v })}>수율</Check>
            <button className={`btn sm editbtn${s.editing ? ' primary' : ''}`} aria-pressed={s.editing} title="품목을 추가·삭제하고 소요량을 고칩니다"
              onClick={() => s.set(s.editing ? { editing: false } : { editing: true, layout: 'tree', blowPhantom: false, rightTab: 'detail' })}>
              <Icon name="edit" size={11} /> BOM 편집
            </button>
          </>
        )}
        {s.treeMode === 'implosion' && (
          <label className="field">
            기준 품목
            <select value={target} onChange={(e) => s.selectItem(e.target.value)}>
              {[...ctx.items.values()].map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.id})
                </option>
              ))}
            </select>
          </label>
        )}
        {s.treeMode === 'compare' && (
          <>
            <label className="field">
              비교 대상
              <select value={s.compare} onChange={(e) => s.set({ compare: e.target.value as CompareKind })}>
                {cmpOptions.map((o) => (
                  <option key={o.value} value={o.value} disabled={o.disabled}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
            {s.compare === 'snapshot' && (
              <label className="field">
                기준 버전
                <select value={s.cmpVersion} onChange={(e) => s.set({ cmpVersion: Number(e.target.value) })}>
                  {s.versions.map((v, i) => (
                    <option key={i} value={i}>
                      {v.label} · {v.note}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {sc.options && s.treeMode !== 'compare' && (
          <span className="opts">
            {sc.options.map((g) => (
              <label key={g.id} className="field">
                {g.name}
                <select value={s.options[g.id]} onChange={(e) => s.setOption(g.id, e.target.value)}>
                  {g.choices.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {s.treeMode === 'explosion' && (
              <Check checked={s.superBom} onChange={(v) => s.set({ superBom: v })} title="선택하지 않은 옵션 라인까지 모두 표시 (150% BOM)">전체 옵션 표시</Check>
            )}
          </span>
        )}
        <span className="spacer" />
        {s.treeMode !== 'flat' && (
          <span className="zoom">
            <button onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))} title="축소"><Icon name="minus" size={12} /></button>
            <output>{Math.round(zoom * 100)}%</output>
            <button onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.1).toFixed(2)))} title="확대"><Icon name="plus" size={12} /></button>
          </span>
        )}
      </div>
      <div className="view-body">
        {s.treeMode === 'explosion' && canEdit && (
          <p className="build-hint">
            <Icon name="edit" size={12} />
            <span>
              품목에 있는 <b>＋ 하위</b>를 누르면 그 아래에 새 품목이 붙고, 하위 품목에 다시 누르면 레벨이 하나 더 생깁니다. 품번·품명·소요량은 오른쪽 상세에서 고칩니다.
            </span>
            <em>현재 LEVEL 0{maxLevel > 0 ? ` ~ ${maxLevel}` : ''}</em>
            {s.scenarioId === 'custom' && <SaveChip />}
          </p>
        )}
        {s.treeMode === 'explosion' && (
          <div className="scroll">
            {s.layout === 'graph' ? <GraphCanvas root={shown} ctx={ctx} zoom={zoom} /> : <TreeCanvas root={shown} ctx={ctx} zoom={zoom} editable={canEdit} />}
          </div>
        )}
        {s.treeMode === 'implosion' && (
          <div className="scroll">
            {up.children.length ? (
              <TreeCanvas root={up} ctx={ctx} up zoom={zoom} fixedOpen />
            ) : (
              <Empty>
                {itemOf(ctx, target).name} 은(는) 다른 품목의 구성품으로 쓰이지 않습니다. 최상위 품목입니다. 트리에서 부품이나 원자재를 선택해 보세요.
              </Empty>
            )}
          </div>
        )}
        {s.treeMode === 'flat' && <FlatCards root={exSel} ctx={ctx} />}
        {s.treeMode === 'compare' && <ComparePanes zoom={Math.min(zoom, 0.85)} />}
      </div>
    </div>
  );
}
