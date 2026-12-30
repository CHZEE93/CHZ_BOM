import { useEffect, useMemo, useState } from 'react';
import { termByKey } from '../data/glossary';
import { activeBom } from '../data/library';
import { LESSONS } from '../data/lessons';
import { BUSINESS_FLOW, FLOWS, SYSTEMS } from '../data/systems';
import { type Ctx, convFactor, flatList, itemOf, itemYield, validate, walk, whereUsed } from '../domain/bom';
import { ELEMENT_KEYS, ELEMENT_LABEL, total } from '../domain/cost';
import { MV_LABEL, PROC_LABEL, TYPE_LABEL, fmt, pct, signed, won } from '../domain/format';
import { LOC_LABEL, STATUS_LABEL, stockKey } from '../domain/sim';
import type { Item, ItemType, Procurement } from '../domain/types';
import { useCtx, useExplosion, useMrp, useSim, useStd } from '../state/hooks';
import { currentLesson, useStore } from '../state/store';
import { CLIENT_ID } from '../cloud/google';
import { signIn } from '../state/cloud';
import { isLinked, saveState } from './Library';
import { Check, Icon, Kv, Seg, TermLink, TypeBadge, TypeTile } from './parts';

/* ───────── 용어 카드 ───────── */

function TermCard({ k, onClose }: { k: string; onClose?: () => void }) {
  const show = useStore((s) => s.showConcept);
  const t = termByKey(k);
  if (!t) return null;
  return (
    <div className="card term-card">
      <div className="card-head">
        <span className="eyebrow">개념</span>
        {onClose && (
          <button className="iconbtn" onClick={onClose} title="닫기">
            <Icon name="close" size={12} />
          </button>
        )}
      </div>
      <h3>
        {t.ko} {t.en && <small>{t.en}</small>}
      </h3>
      <p>{t.desc}</p>
      {t.caution && (
        <p className="caution">
          <Icon name="warn" size={12} /> {t.caution}
        </p>
      )}
      {t.related && t.related.length > 0 && (
        <div className="chips">
          {t.related.map((r) => {
            const rt = termByKey(r);
            return rt ? (
              <button key={r} className="chip plain" onClick={() => show(r)}>
                {rt.ko}
              </button>
            ) : null;
          })}
        </div>
      )}
    </div>
  );
}

/* ───────── 학습 단계 ───────── */

/* ───────── 직접 만들기 안내 ───────── */

function BuilderGuide() {
  const s = useStore();
  const ctx = useCtx();
  const ex = useExplosion();
  let maxLevel = 0;
  let nodes = 0;
  walk(ex, (n) => {
    maxLevel = Math.max(maxLevel, n.level);
    nodes += 1;
  });
  const root = itemOf(ctx, ctx.root);
  const save = saveState(s.cloud, activeBom(s.library));
  return (
    <div className="pane-body">
      <span className="eyebrow">직접 만들기</span>
      <h2>{ctx.sc.name}</h2>
      <button className={`savechip ${save.tone}`} onClick={() => s.set({ libraryOpen: true })} title="내 BOM 보관함 열기">
        <Icon name={save.tone === 'ok' || save.tone === 'busy' ? 'cloud' : 'check'} size={12} /> {save.text}
      </button>
      <p className="lead">빈 완제품 하나에서 시작해 하위 품목을 붙여 가며 BOM을 만듭니다. 하위 품목 아래에 다시 품목을 붙이면 레벨이 하나씩 늘어납니다.</p>
      <Kv rows={[
        ['최상위 품목', `${root.name} (${root.id})`],
        ['BOM 레벨', maxLevel === 0 ? 'LEVEL 0 (하위 품목 없음)' : `LEVEL 0 ~ ${maxLevel}`],
        ['트리의 품목 수', `${nodes}개`],
        ['등록된 BOM', `${ctx.sc.boms.filter((b) => b.lines.length).length}건`],
      ]} />
      <h4>만드는 순서</h4>
      <ol className="bullets">
        <li>가운데 트리에서 품목을 선택하고 <b>＋</b>를 누르면 하위 품목이 하나 붙습니다.</li>
        <li>오른쪽 <b>선택 항목 상세</b>에서 품번, 품명, 유형, 소요량을 고칩니다.</li>
        <li>방금 붙인 하위 품목을 선택하고 다시 <b>＋</b>를 누르면 그 아래로 레벨이 하나 더 생깁니다. 구매품이었다면 제조 반제품으로 바뀝니다.</li>
        <li><b>공정</b> 탭에서 <b>공정 편집</b>을 켜면 품목마다 공정과 작업장을 추가하고 시간을 고칠 수 있습니다.</li>
        <li>소요량 계획, 생산·재고, 원가 탭으로 가면 내 BOM과 공정으로 계산한 결과가 나옵니다.</li>
      </ol>
      {CLIENT_ID && !isLinked(s.cloud) && (
        <div className="signin-card">
          <div>
            <b>{s.cloud.status === 'expired' ? '드라이브 연결이 끊겼습니다' : '내 Google 드라이브에 저장하기'}</b>
            <p>{s.cloud.status === 'expired' ? '다시 연결하면 그동안 고친 내용이 드라이브에 올라갑니다.' : '로그인하면 이 BOM이 내 드라이브에 자동으로 저장되고, 다른 PC에서도 이어서 쓸 수 있습니다.'}</p>
          </div>
          <button className="btn primary" disabled={s.cloud.status === 'connecting'} onClick={() => void signIn()}>
            <Icon name="cloud" size={12} /> {s.cloud.status === 'connecting' ? '연결하는 중…' : s.cloud.status === 'expired' ? '다시 연결' : 'Google 로그인'}
          </button>
        </div>
      )}
      <div className="tryit">
        <b>자동 저장</b>
        <p>
          고칠 때마다 이 브라우저에 저장되고, Google로 로그인해 두었다면 내 드라이브에도 저장됩니다. <b>보관함</b>에서 BOM을 여러 개 만들어 두거나 파일로 내보낼 수 있습니다. 학습 시나리오 A~E는 영향을 받지 않습니다.
        </p>
      </div>
      <div className="form-row">
        <button className="btn primary" onClick={() => { s.set({ tab: 'tree', treeMode: 'explosion', layout: 'tree', blowPhantom: false, editing: true }); s.selectItem(ctx.root); }}>
          <Icon name="edit" size={12} /> 편집 시작
        </button>
        <button className="btn" onClick={() => s.set({ libraryOpen: true })}>
          <Icon name="folder" size={12} /> 보관함
        </button>
        <button className="btn ghost" onClick={() => { if (window.confirm(`"${ctx.sc.name}"의 내용을 지우고 빈 제품에서 다시 시작할까요?`)) s.resetWork(); }}>
          <Icon name="reset" size={12} /> 처음부터 다시
        </button>
      </div>
    </div>
  );
}

function LessonPane() {
  const s = useStore();
  const lesson = currentLesson(s);
  const sc = s.work;
  if (!lesson && sc.id === 'custom') return <BuilderGuide />;
  if (!lesson) {
    return (
      <div className="pane-body">
        <span className="eyebrow">시나리오 {sc.code}</span>
        <h2>{sc.name}</h2>
        <p className="lead">{sc.summary}</p>
        <Kv rows={[['산업', sc.industry], ['생산 방식', <TermLink key="s" k={`mfg.${sc.strategy}`}>{sc.strategy}</TermLink>], ['공정 특성', <TermLink key="p" k={`mfg.${sc.process}`}>{termByKey(`mfg.${sc.process}`)?.ko ?? sc.process}</TermLink>]]} />
        <h4>이 시나리오에서 배우는 것</h4>
        <ul className="bullets">{sc.learn.map((l) => <li key={l}>{l}</li>)}</ul>
        <button className="btn primary" onClick={() => s.openLesson(LESSONS.find((l) => l.id === `sc-${sc.id}`)?.id ?? LESSONS[0].id)}>
          이 시나리오 학습 시작 <Icon name="right" size={12} />
        </button>
      </div>
    );
  }
  const step = lesson.steps[s.stepIdx] ?? lesson.steps[0];
  const idx = lesson.steps.indexOf(step);
  const li = LESSONS.indexOf(lesson);
  const visible = LESSONS.filter((l) => s.mode !== 'basic' || l.level === 'basic');
  const nextLesson = visible[visible.indexOf(lesson) + 1] ?? LESSONS[li + 1];
  return (
    <div className="pane-body">
      <span className="eyebrow">
        {lesson.title} · 단계 {idx + 1}/{lesson.steps.length}
      </span>
      <h2>{step.title}</h2>
      <p className="lead">{step.sub}</p>
      {step.body.map((p, i) => <p key={i}>{p}</p>)}
      {step.facts && step.facts.length > 0 && <Kv rows={step.facts} />}
      {step.tryIt && (
        <div className="tryit">
          <b>직접 해 보기</b>
          <p>{step.tryIt}</p>
        </div>
      )}
      {step.terms && step.terms.length > 0 && (
        <div className="chips">
          {step.terms.map((k) => {
            const t = termByKey(k);
            return t ? (
              <button key={k} className="chip plain" onClick={() => s.showConcept(k)}>
                <Icon name="book" size={11} /> {t.ko}
              </button>
            ) : null;
          })}
        </div>
      )}
      <div className="stepnav">
        <button className="btn" disabled={idx === 0} onClick={() => s.gotoStep(idx - 1)}>
          <Icon name="left" size={12} /> 이전
        </button>
        <span className="dots">{lesson.steps.map((_, i) => <i key={i} className={i === idx ? 'on' : i < idx ? 'done' : ''} onClick={() => s.gotoStep(i)} />)}</span>
        {idx < lesson.steps.length - 1 ? (
          <button className="btn primary" onClick={() => s.gotoStep(idx + 1)}>
            다음 <Icon name="right" size={12} />
          </button>
        ) : nextLesson ? (
          <button className="btn primary" onClick={() => s.openLesson(nextLesson.id)} title={nextLesson.title}>
            다음 학습 <Icon name="right" size={12} />
          </button>
        ) : (
          <button className="btn" disabled>완료</button>
        )}
      </div>
      <button className="linkbtn" onClick={() => s.gotoStep(idx)} title="이 단계의 화면 상태로 되돌립니다">
        <Icon name="reset" size={11} /> 이 단계 화면으로 되돌리기
      </button>
    </div>
  );
}

/* ───────── 품목 상세 ───────── */

const TYPES: ItemType[] = ['FG', 'SEMI', 'RAW', 'PART', 'PHANTOM', 'CONSUMABLE', 'PACKAGING', 'BYPRODUCT'];
const PROCS: Procurement[] = ['MAKE', 'BUY', 'SUBCON', 'NONE'];

/** 입력을 마쳤을 때(포커스 이동·Enter)만 반영하는 입력란. 한 글자마다 전체 계산을 다시 돌리지 않는다. */
function CommitInput({ value, onCommit, ...rest }: { value: string; onCommit: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <input {...rest} value={v} onChange={(e) => setV(e.target.value)}
      onBlur={() => {
        if (v.trim() && v !== value) onCommit(v);
        setV(value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }} />
  );
}

function ItemEditor({ ctx, item }: { ctx: Ctx; item: Item }) {
  const s = useStore();
  const [addId, setAddId] = useState('');
  const [addQty, setAddQty] = useState(1);
  const parents = [...ctx.rawBoms.values()].flatMap((b) => b.lines.filter((l) => l.child === item.id).map((l) => ({ bom: b, line: l })));
  const hosts = [...ctx.items.values()].filter((i) => i.procurement !== 'BUY' && i.id !== item.id);
  const canHost = item.procurement !== 'BUY';
  const custom = ctx.sc.id === 'custom';
  return (
    <div className="editor">
      <h4><Icon name="edit" size={12} /> BOM 편집</h4>
      <div className="form-row">
        <label className="code">품번
          <CommitInput className="mono" value={item.id} onCommit={(v) => s.renameItem(item.id, v)} aria-label="품번" />
        </label>
        <label className="grow">품명
          <CommitInput value={item.name} onCommit={(v) => s.updateItem(item.id, { name: v.trim() })} aria-label="품명" />
        </label>
      </div>
      <div className="form-row">
        <label>유형
          <select value={item.type} onChange={(e) => s.updateItem(item.id, { type: e.target.value as ItemType, ...(e.target.value === 'PHANTOM' ? { procurement: 'NONE' as Procurement } : {}) })}>
            {TYPES.map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
          </select>
        </label>
        <label>조달
          <select value={item.procurement} onChange={(e) => s.updateItem(item.id, { procurement: e.target.value as Procurement })}>
            {PROCS.map((p) => <option key={p} value={p}>{p === 'NONE' ? '없음 (가상품)' : PROC_LABEL[p]}</option>)}
          </select>
        </label>
        <label>단위
          <CommitInput value={item.uom} onCommit={(v) => s.updateItem(item.id, { uom: v.trim().toUpperCase() })} aria-label="단위" style={{ width: 52 }} />
        </label>
      </div>
      <div className="form-row">
        {(item.procurement === 'BUY' || item.procurement === 'SUBCON') && (
          <label>{item.procurement === 'SUBCON' ? '외주가공비 (원)' : '구매단가 (원)'}
            <input type="number" min={0} step="any" value={item.price ?? 0} onChange={(e) => s.updateItem(item.id, { price: Math.max(0, Number(e.target.value) || 0) })} />
          </label>
        )}
        <label>리드타임 (일)
          <input type="number" min={0} step={1} value={item.leadTime} onChange={(e) => s.updateItem(item.id, { leadTime: Math.max(0, Math.round(Number(e.target.value)) || 0) })} />
        </label>
      </div>
      {parents.map(({ bom, line }) => (
        <div className="line-edit" key={`${bom.parent}-${line.option?.value ?? ''}`}>
          <div className="le-head">
            <span>상위 <b>{itemOf(ctx, bom.parent).name}</b> 의 구성품으로</span>
            <button className="iconbtn danger" title="이 라인 삭제" onClick={() => s.removeLine(bom.parent, item.id)}><Icon name="close" size={11} /></button>
          </div>
          <div className="form-row">
            <label>소요량 ({line.uom ?? item.uom})
              <input type="number" step="any" min={0} value={line.qty} onChange={(e) => s.updateLine(bom.parent, item.id, { qty: Number(e.target.value) })} />
            </label>
            <label>스크랩률 %
              <input type="number" step="0.5" min={0} max={50} value={+((line.scrap ?? 0) * 100).toFixed(2)} onChange={(e) => s.updateLine(bom.parent, item.id, { scrap: Number(e.target.value) / 100 || undefined })} />
            </label>
            <label>투입 공정
              <select value={line.op ?? ''} onChange={(e) => s.updateLine(bom.parent, item.id, { op: e.target.value ? Number(e.target.value) : undefined })}>
                <option value="">첫 공정</option>
                {(ctx.routings.get(bom.parent)?.ops ?? []).map((o) => <option key={o.seq} value={o.seq}>{o.seq} {o.name}</option>)}
              </select>
            </label>
          </div>
          <label className="wide">상위 품목 변경
            <select value={bom.parent} onChange={(e) => s.moveLine(bom.parent, item.id, e.target.value)}>
              {hosts.map((h) => <option key={h.id} value={h.id}>{h.name} ({h.id})</option>)}
            </select>
          </label>
        </div>
      ))}
      <div className="form-row add">
        <button className="btn sm primary" onClick={() => s.addChild(item.id)} title="새 품목을 만들어 이 품목 아래에 붙입니다">
          <Icon name="plus" size={11} /> 새 하위 품목
        </button>
        {!canHost && <span className="hint inline">구매품에 하위 품목을 붙이면 제조 반제품으로 바뀝니다.</span>}
      </div>
      {canHost && ctx.items.size > 1 && (
        <div className="form-row add">
          <label className="grow">이미 있는 품목을 하위로 추가
            <select value={addId} onChange={(e) => setAddId(e.target.value)}>
              <option value="">품목 선택…</option>
              {[...ctx.items.values()].filter((i) => i.id !== item.id).map((i) => <option key={i.id} value={i.id}>{i.name} ({i.id})</option>)}
            </select>
          </label>
          <label>수량<input type="number" step="any" min={0} value={addQty} onChange={(e) => setAddQty(Number(e.target.value))} /></label>
          <button className="btn sm" disabled={!addId || !(addQty > 0)} onClick={() => s.addLine(item.id, addId, addQty)}>추가</button>
        </div>
      )}
      <div className="form-row end">
        <button className="btn sm" onClick={s.createVersion} title="현재 BOM 을 새 버전으로 저장합니다">버전 생성</button>
        <button className="btn sm" onClick={() => s.set({ tab: 'tree', treeMode: 'compare', compare: 'snapshot' })}>변경 전후 비교</button>
        <button className="btn sm ghost" onClick={() => { if (window.confirm(custom ? '지금까지 만든 내 BOM을 지우고 빈 상태에서 다시 시작할까요?' : '이 시나리오에서 바꾼 내용을 모두 버리고 원본으로 되돌릴까요?')) s.resetWork(); }}>
          {custom ? '처음부터 다시' : '원본으로 되돌리기'}
        </button>
      </div>
      <p className="hint">저장된 버전 {s.versions.length}개: {s.versions.map((v) => v.label).join(' → ')}</p>
    </div>
  );
}

/* ───────── 공정(Routing) 편집 ───────── */

const num = (v: string, min = 0) => Math.max(min, Number(v) || 0);

function RoutingEditor({ ctx, item }: { ctx: Ctx; item: Item }) {
  const s = useStore();
  const sc = ctx.sc;
  const ops = sc.routings.find((r) => r.item === item.id)?.ops ?? [];
  const bom = ctx.rawBoms.get(item.id);
  const usedWc = new Set(sc.routings.flatMap((r) => r.ops.map((o) => o.workCenter)));
  if (item.procurement !== 'MAKE') {
    return (
      <div className="editor">
        <h4><Icon name="edit" size={12} /> 공정 편집</h4>
        <p className="hint">
          {item.procurement === 'SUBCON'
            ? '외주가공 품목은 외주처가 가공하므로 우리 Routing 이 없습니다. 조달 방식을 제조로 바꾸면 공정을 붙일 수 있습니다.'
            : '사 오는 품목에는 공정이 없습니다. 조달 방식을 제조로 바꾸거나 하위 품목을 붙이면 공정을 가질 수 있습니다.'}
        </p>
      </div>
    );
  }
  return (
    <div className="editor">
      <h4><Icon name="edit" size={12} /> 공정 편집 · {item.name}</h4>
      {ops.map((o, i) => {
        const fed = bom?.lines.filter((l) => (l.op ?? ops[0].seq) === o.seq).length ?? 0;
        return (
          <div className="line-edit" key={o.seq}>
            <div className="le-head">
              <span className="seqno">{o.seq}</span>
              <CommitInput className="op-name" value={o.name} onCommit={(v) => s.updateOp(item.id, o.seq, { name: v.trim() })} aria-label={`${o.seq} 공정 이름`} />
              <button className="iconbtn" title="앞으로" disabled={i === 0} onClick={() => s.moveOp(item.id, o.seq, -1)}><Icon name="up" size={12} /></button>
              <button className="iconbtn" title="뒤로" disabled={i === ops.length - 1} onClick={() => s.moveOp(item.id, o.seq, 1)}><Icon name="down" size={12} /></button>
              <button className="iconbtn danger" title="이 공정 삭제" onClick={() => s.removeOp(item.id, o.seq)}><Icon name="close" size={11} /></button>
            </div>
            <label className="wide">작업장
              <select value={o.workCenter} onChange={(e) => s.updateOp(item.id, o.seq, { workCenter: e.target.value })}>
                {sc.workCenters.map((w) => <option key={w.id} value={w.id}>{w.name} ({w.id})</option>)}
              </select>
            </label>
            <div className="form-row">
              <label>준비 (분/오더)
                <input type="number" min={0} step="any" value={o.setup} onChange={(e) => s.updateOp(item.id, o.seq, { setup: num(e.target.value) })} />
              </label>
              <label>작업 (분/{item.uom})
                <input type="number" min={0} step="any" value={o.run} onChange={(e) => s.updateOp(item.id, o.seq, { run: num(e.target.value) })} />
              </label>
              <label>인원
                <input type="number" min={1} step={1} value={o.crew ?? 1} onChange={(e) => s.updateOp(item.id, o.seq, { crew: Math.round(num(e.target.value, 1)) })} />
              </label>
            </div>
            <div className="form-row">
              <label>대기 (분)
                <input type="number" min={0} step="any" value={o.queue ?? 0} onChange={(e) => s.updateOp(item.id, o.seq, { queue: num(e.target.value) || undefined })} />
              </label>
              <label>이동 (분)
                <input type="number" min={0} step="any" value={o.move ?? 0} onChange={(e) => s.updateOp(item.id, o.seq, { move: num(e.target.value) || undefined })} />
              </label>
              <label>수율 %
                <input type="number" min={1} max={100} step="0.5" value={+((o.yield ?? 1) * 100).toFixed(2)}
                  onChange={(e) => {
                    const y = Math.min(100, num(e.target.value, 1)) / 100;
                    s.updateOp(item.id, o.seq, { yield: y < 1 ? y : undefined });
                  }} />
              </label>
            </div>
            <div className="le-foot">
              <Check checked={!!o.inspect} onChange={(v) => s.updateOp(item.id, o.seq, { inspect: v || undefined })} title="이 공정에서 품질검사를 합니다">검사 공정</Check>
              <span className="hint inline">{fed ? `자재 ${fed}종 투입` : '투입 자재 없음'}</span>
            </div>
          </div>
        );
      })}
      {!ops.length && <p className="hint">아직 공정이 없습니다. 공정을 추가하면 작업시간과 가공비가 계산됩니다.</p>}
      <div className="form-row add">
        <button className="btn sm primary" onClick={() => s.addOp(item.id)}><Icon name="plus" size={11} /> 공정 추가</button>
        <span className="hint inline">순서를 바꾸면 번호가 10, 20, 30… 으로 다시 매겨지고, 자재의 투입 공정도 따라갑니다.</span>
      </div>
      <details>
        <summary>작업장 관리 ({sc.workCenters.length})</summary>
        {sc.workCenters.map((w) => (
          <div className="line-edit" key={w.id}>
            <div className="le-head">
              <span className="seqno">{w.id}</span>
              <CommitInput className="op-name" value={w.name} onCommit={(v) => s.updateWorkCenter(w.id, { name: v.trim() })} aria-label={`${w.id} 작업장 이름`} />
              <button className="iconbtn danger" title={usedWc.has(w.id) ? '공정이 쓰고 있는 작업장입니다' : '이 작업장 삭제'} onClick={() => s.removeWorkCenter(w.id)}><Icon name="close" size={11} /></button>
            </div>
            <div className="form-row">
              <label>노무비 (원/인·시간)
                <input type="number" min={0} step={1000} value={w.laborRate} onChange={(e) => s.updateWorkCenter(w.id, { laborRate: num(e.target.value) })} />
              </label>
              <label>간접비 (원/시간)
                <input type="number" min={0} step={1000} value={w.overheadRate} onChange={(e) => s.updateWorkCenter(w.id, { overheadRate: num(e.target.value) })} />
              </label>
            </div>
          </div>
        ))}
        <div className="form-row add">
          <button className="btn sm" onClick={s.addWorkCenter}><Icon name="plus" size={11} /> 작업장 추가</button>
        </div>
      </details>
    </div>
  );
}

function ItemPane({ ctx, id }: { ctx: Ctx; id: string }) {
  const s = useStore();
  const item = itemOf(ctx, id);
  const std = useStd();
  const mrp = useMrp();
  const st = ctx.stock.get(id);
  const bom = ctx.boms.get(id);
  const rawBom = ctx.rawBoms.get(id);
  const routing = ctx.routings.get(id);
  const uses = useMemo(() => flatList(whereUsed(ctx, id)).filter((n) => n.level === 1), [ctx, id]);
  const unit = std.unit.get(id);
  const row = mrp.byItem.get(id);
  const y = itemYield(ctx, id);
  const subLines = [...ctx.rawBoms.values()].flatMap((b) => b.lines.filter((l) => (l.child === id || s.subs[`${b.parent}>${l.child}`] === id) && l.substitutes?.length).map((l) => ({ parent: b.parent, line: l })));
  const available = (st?.onHand ?? 0) - (st?.reserved ?? 0) - (item.safetyStock ?? 0) + (st?.onOrder ?? 0);
  const convs = ctx.sc.conversions.filter((c) => c.item === id);
  return (
    <>
      <div className="item-head">
        <TypeTile type={item.type} size={34} />
        <div>
          <h2>{item.name}</h2>
          <span className="mono">{item.id}{item.spec ? ` · ${item.spec}` : ''}</span>
        </div>
      </div>
      <TypeBadge item={item} />
      {item.note && <p className="lead">{item.note}</p>}
      {s.editing && s.tab === 'routing' && <RoutingEditor ctx={ctx} item={item} />}
      {s.editing && <ItemEditor ctx={ctx} item={item} />}
      {s.editing && s.tab !== 'routing' && <RoutingEditor ctx={ctx} item={item} />}
      {item.type === 'PHANTOM' && (
        <Kv rows={[
          ['생산지시', '없음. 상위 오더에 풀려 들어감'],
          ['재고·입고', '일반적으로 없음'],
          ['LOT', '자체 LOT 없음. 구성품 LOT 가 상위에 직접 연결'],
          ['원가', '구성품 원가가 그대로 상위로 전달'],
        ]} />
      )}
      <h4>품목 기준정보</h4>
      <Kv rows={[
        [<TermLink key="u" k="bom.uom">재고 단위</TermLink>, item.uom + (convs.length ? ` (${convs.map((c) => `1 ${c.from} = ${fmt(c.factor)} ${c.to}`).join(', ')})` : '')],
        [<TermLink key="l" k="mrp.leadTime">리드타임</TermLink>, `${item.leadTime}일`],
        ...(item.price !== undefined ? [[item.procurement === 'SUBCON' ? '외주가공비' : '표준 구매단가', won(item.price)] as [React.ReactNode, React.ReactNode]] : []),
        ...(unit ? [[<TermLink key="c" k="cost.standard">표준원가</TermLink>, won(total(unit))] as [React.ReactNode, React.ReactNode]] : []),
        ...(item.minOrder || item.multiple ? [[<TermLink key="m" k="mrp.lotSize">수량 규칙</TermLink>, [item.minOrder && `최소 ${fmt(item.minOrder)}`, item.multiple && `${fmt(item.multiple)} 단위`].filter(Boolean).join(' · ')] as [React.ReactNode, React.ReactNode]] : []),
        ['추적', [item.lotTracked && 'LOT', item.serialTracked && 'Serial'].filter(Boolean).join(' · ') || '추적 안 함'],
        ...(item.shelfLifeDays ? [['유효기간', `${item.shelfLifeDays}일`] as [React.ReactNode, React.ReactNode]] : []),
        ...(y < 1 ? [[<TermLink key="y" k="bom.yield">수율</TermLink>, pct(y)] as [React.ReactNode, React.ReactNode]] : []),
      ]} />
      {item.type !== 'PHANTOM' && (
        <>
          <h4>재고</h4>
          <Kv rows={[
            [<TermLink key="a" k="mrp.onHand">현재고</TermLink>, `${fmt(st?.onHand ?? 0)} ${item.uom}`],
            [<TermLink key="b" k="mrp.reserved">예약</TermLink>, fmt(st?.reserved ?? 0)],
            [<TermLink key="c" k="mrp.safety">안전재고</TermLink>, fmt(item.safetyStock ?? 0)],
            [<TermLink key="d" k="mrp.onOrder">입고 예정</TermLink>, fmt(st?.onOrder ?? 0)],
            [<TermLink key="e" k="mrp.available">가용재고</TermLink>, <b key="v">{fmt(available)} {item.uom}</b>],
          ]} />
          {st?.lots && st.lots.length > 0 && <p className="hint">보유 LOT: {st.lots.map((l) => `${l.lot} (${fmt(l.qty)})`).join(', ')}</p>}
        </>
      )}
      {row && s.tab === 'mrp' && (
        <>
          <h4>MRP 계산 과정</h4>
          <ol className="trace">
            {row.sources.filter((x) => x.parent).map((x, i) => <li key={`s${i}`} className="src">{x.calc}</li>)}
            {row.trace.map((t, i) => <li key={i}>{t}</li>)}
          </ol>
        </>
      )}
      {rawBom && item.procurement !== 'BUY' && (
        <>
          <h4>
            <TermLink k="bom.header">BOM Header</TermLink>
          </h4>
          <Kv rows={[
            [<TermLink key="b" k="bom.baseQty">기준수량</TermLink>, `${fmt(rawBom.baseQty)} ${item.uom}`],
            [<TermLink key="r" k="bom.revision">Revision</TermLink>, rawBom.revision],
            [<TermLink key="e" k="bom.effective">유효 시작일</TermLink>, rawBom.effectiveFrom],
            ['구성품', `${bom?.lines.length ?? 0}개${rawBom.lines.length !== (bom?.lines.length ?? 0) ? ` (옵션 포함 전체 ${rawBom.lines.length}개)` : ''}`],
            ...(rawBom.byProducts?.length ? [[<TermLink key="p" k="bom.byproduct">부산물</TermLink>, rawBom.byProducts.map((b) => `${itemOf(ctx, b.item).name} ${fmt(b.qty)}`).join(', ')] as [React.ReactNode, React.ReactNode]] : []),
          ]} />
          <ul className="lines">
            {bom?.lines.map((l, i) => {
              const c = itemOf(ctx, l.child);
              return (
                <li key={i} onClick={() => s.selectItem(c.id)}>
                  <TypeTile type={c.type} size={16} />
                  <span className="nm">{c.name}</span>
                  <span className="q">
                    {l.fixed ? '고정 ' : ''}{fmt(l.qty)} {l.uom ?? c.uom}
                    {l.scrap ? ` +${fmt(l.scrap * 100, 1)}%` : ''}
                    {l.op ? ` · ${l.op}공정` : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {routing && (
        <p className="hint">
          <TermLink k="rt.routing">Routing</TermLink>: {routing.ops.map((o) => `${o.seq} ${o.name}`).join(' → ')}
        </p>
      )}
      {uses.length > 0 && (
        <>
          <h4>
            <TermLink k="bom.implosion">사용처</TermLink> ({uses.length})
          </h4>
          <ul className="lines">
            {uses.map((u) => {
              const p = itemOf(ctx, u.item);
              return (
                <li key={u.key} onClick={() => s.selectItem(p.id)}>
                  <TypeTile type={p.type} size={16} />
                  <span className="nm">{p.name}</span>
                  <span className="q">1 {p.uom} 당 {fmt(u.per)} {item.uom}{u.line?.uom && u.line.uom !== item.uom && convFactor(ctx, id, u.line.uom, item.uom) ? ` (${fmt(u.line.qty)} ${u.line.uom})` : ''}</span>
                </li>
              );
            })}
          </ul>
          <button className="linkbtn" onClick={() => s.set({ tab: 'tree', treeMode: 'implosion' })}>역전개로 전체 사용처 보기</button>
        </>
      )}
      {subLines.map(({ parent, line }) => {
        const cur = s.subs[`${parent}>${line.child}`];
        return (
          <div className="subs" key={`${parent}>${line.child}`}>
            <h4>
              <TermLink k="bom.substitute">대체 자재</TermLink> · {itemOf(ctx, parent).name}
            </h4>
            <Seg size="sm" value={cur ?? line.child} onChange={(v) => s.setSub(parent, line.child, v === line.child ? undefined : v)}
              options={[line.child, ...(line.substitutes ?? [])].map((x) => ({ value: x, label: `${itemOf(ctx, x).name} · 재고 ${fmt(ctx.stock.get(x)?.onHand ?? 0)}` }))} />
            <p className="hint">대체 자재를 고르면 소요량·MRP·원가·LOT 계보가 그 품목 기준으로 다시 계산됩니다.</p>
          </div>
        );
      })}
      {unit && s.tab === 'cost' && (
        <>
          <h4>
            <TermLink k="cost.rollup">원가 구성</TermLink> (1 {item.uom})
          </h4>
          <Kv rows={ELEMENT_KEYS.filter((k) => unit[k]).map((k) => [<TermLink key={k} k={`cost.${k}`}><i className={`sw el-${k}`} /> {ELEMENT_LABEL[k]}</TermLink>, won(unit[k])])} />
          {(std.ops.get(id) ?? []).length > 0 && (
            <ul className="lines">
              {std.ops.get(id)!.map((o) => (
                <li key={o.seq}><span className="nm">{o.seq} {o.name}</span><span className="q">{fmt(o.minutes, 1)}분 · {won(o.labor + o.overhead)}</span></li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

/* ───────── 탭별 맥락 카드 ───────── */

function EventCard() {
  const { sim, state, prev, event } = useSim();
  const ctx = useCtx(useStore((s) => s.orderMode));
  if (!event) return null;
  const t = termByKey(`mv.${event.type}`);
  const it = event.item ? itemOf(ctx, event.item) : undefined;
  const keys = it ? [...new Set([...Object.keys(state.stock), ...Object.keys(prev.stock)])].filter((k) => k.startsWith(`${it.id}|`) && (state.stock[k] ?? 0) !== (prev.stock[k] ?? 0)) : [];
  const o = event.order ? state.orders[event.order] : undefined;
  const po = event.order ? prev.orders[event.order] : undefined;
  return (
    <div className="card">
      <span className="eyebrow">트랜잭션 #{event.n + 1} / {sim.events.length} · D+{event.day}</span>
      <h3>{event.title}</h3>
      <p>{event.detail}</p>
      {keys.length > 0 && it && (
        <table className="mini">
          <thead><tr><th>위치</th><th className="num">전</th><th className="num">후</th><th className="num">변화</th></tr></thead>
          <tbody>
            {keys.map((k) => {
              const [, loc, status] = k.split('|');
              const a = prev.stock[k] ?? 0;
              const b = state.stock[k] ?? 0;
              return (
                <tr key={k}>
                  <td>{LOC_LABEL[loc as keyof typeof LOC_LABEL]}{status !== 'OK' ? ` · ${STATUS_LABEL[status as 'QI' | 'NG']}` : ''}</td>
                  <td className="num">{fmt(a)}</td><td className="num">{fmt(b)}</td><td className="num"><b>{signed(b - a)}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {o && (
        <Kv rows={[
          ['오더 재공원가', `${won(po ? total(po.cost) - po.out : 0)} → ${won(o.status === 'CLOSED' ? 0 : total(o.cost) - o.out)}`],
          ['누적 투입', `재료 ${won(o.cost.material)} · 노무 ${won(o.cost.labor)} · 간접 ${won(o.cost.overhead)}${o.cost.subcon ? ` · 외주 ${won(o.cost.subcon)}` : ''}`],
          ...(o.variance && o.status === 'CLOSED' ? [['원가차이', `${signed(Math.round(o.variance.total), won)} (사용량 ${signed(Math.round(o.variance.usage), won)}, 시간 ${signed(Math.round(o.variance.time), won)}, 불량 ${signed(Math.round(o.variance.scrap), won)})`] as [React.ReactNode, React.ReactNode]] : []),
        ]} />
      )}
      {t && (
        <div className="concept-inline">
          <b>{MV_LABEL[event.type]} ({t.en})</b>
          <p>{t.desc}</p>
          {t.caution && <p className="caution"><Icon name="warn" size={12} /> {t.caution}</p>}
        </div>
      )}
      <p className="hint">{event.item && it ? `장부 재고 = ${fmt(state.stock[stockKey(it.id, event.to ?? 'RM')] ?? 0)} ${it.uom} (${LOC_LABEL[event.to ?? 'RM']})` : ''}</p>
    </div>
  );
}

function LotCard() {
  const { sim, cursor, state } = useSim();
  const ctx = useCtx(useStore((s) => s.orderMode));
  const lotSel = useStore((s) => s.lotSel);
  const lot = lotSel ? state.lots[lotSel] : undefined;
  if (!lot) return <p className="hint">LOT 를 선택하면 투입·산출 이력을 보여 줍니다.</p>;
  const edges = sim.edges.filter((e) => e.n < cursor);
  const ins = edges.filter((e) => e.to === lot.id);
  const outs = edges.filter((e) => e.from === lot.id);
  const it = itemOf(ctx, lot.item);
  return (
    <div className="card">
      <span className="eyebrow">LOT</span>
      <h3 className="mono">{lot.id}</h3>
      <Kv rows={[
        ['품목', it.name],
        ['수량', `${fmt(lot.qty)} / 최초 ${fmt(lot.orig)} ${it.uom}`],
        ['위치·상태', `${LOC_LABEL[lot.loc]} · ${STATUS_LABEL[lot.status]}`],
        ['발생', lot.kind === 'OPENING' ? `기초재고 (${lot.date})` : lot.kind === 'PURCHASE' ? `구매입고 ${lot.date}` : `생산입고 ${lot.date} · ${lot.order}`],
        ...(lot.supplier ? [['공급업체', lot.supplier] as [React.ReactNode, React.ReactNode]] : []),
        ...(lot.expiry ? [[<TermLink key="e" k="st.expiry">유효기한</TermLink>, lot.expiry] as [React.ReactNode, React.ReactNode]] : []),
      ]} />
      {lot.serials && (
        <p className="hint">
          <TermLink k="st.serial">Serial</TermLink>: {lot.serials.slice(0, 4).join(', ')}{lot.serials.length > 4 ? ` 외 ${lot.serials.length - 4}개` : ''}
        </p>
      )}
      <h4>이 LOT 에 들어간 것 ({ins.length})</h4>
      <ul className="lines">
        {ins.map((e, i) => <li key={i}><span className="nm mono">{e.from}</span><span className="q">{itemOf(ctx, state.lots[e.from]?.item ?? '').name} {fmt(e.qty)}</span></li>)}
        {!ins.length && <li className="none">{lot.kind === 'PRODUCTION' ? 'LOT 관리 자재가 투입되지 않았습니다' : '외부에서 들어온 LOT 입니다'}</li>}
      </ul>
      <h4>이 LOT 가 들어간 곳 ({outs.length})</h4>
      <ul className="lines">
        {outs.map((e, i) => <li key={i}><span className="nm mono">{e.to}</span><span className="q">{itemOf(ctx, state.lots[e.to]?.item ?? '').name} {fmt(e.qty)}</span></li>)}
        {!outs.length && <li className="none">{lot.loc === 'CUST' ? '고객에게 출하되었습니다' : '아직 다른 LOT 에 투입되지 않았습니다'}</li>}
      </ul>
      {ins.length > 1 && <p className="hint"><TermLink k="st.merge">LOT 병합·혼합</TermLink>: 여러 투입 LOT 가 이 LOT 하나로 합쳐졌습니다.</p>}
      {outs.length > 1 && <p className="hint"><TermLink k="st.split">LOT 분할</TermLink>: 이 LOT 가 여러 산출 LOT 로 나뉘어 들어갔습니다.</p>}
    </div>
  );
}

function SystemCard() {
  const system = useStore((s) => s.system);
  const flowStep = useStore((s) => s.flowStep);
  const flowSel = useStore((s) => s.flowSel);
  const set = useStore((s) => s.set);
  const flow = FLOWS.find((f) => f.id === flowSel);
  const def = SYSTEMS.find((x) => x.id === system);
  const step = BUSINESS_FLOW.find((f) => f.n === flowStep);
  if (flow) {
    return (
      <div className="card">
        <span className="eyebrow">{flow.kind === 'master' ? '기준정보·지시' : '실적'} 흐름</span>
        <h3>{flow.from} → {flow.to}: {flow.label}</h3>
        <p>{flow.desc}</p>
      </div>
    );
  }
  if (def) {
    return (
      <div className="card">
        <span className="eyebrow">시스템</span>
        <h3>{def.name} <small>{def.full}</small></h3>
        <p>{def.role}</p>
        <h4>주요 기능</h4>
        <ul className="bullets">{def.functions.map((f) => <li key={f}>{f}</li>)}</ul>
        <h4>보통 원본을 갖는 데이터</h4>
        <ul className="bullets">{def.owns.map((f) => <li key={f}>{f}</li>)}</ul>
        <h4>주고받는 정보</h4>
        <ul className="lines">
          {FLOWS.filter((f) => f.from === def.id || f.to === def.id).map((f) => (
            <li key={f.id} onClick={() => set({ flowSel: f.id })}><span className="nm">{f.from} → {f.to}</span><span className="q">{f.label}</span></li>
          ))}
        </ul>
      </div>
    );
  }
  if (step) {
    return (
      <div className="card">
        <span className="eyebrow">업무 흐름 {step.n}/13</span>
        <h3>{step.title}</h3>
        <p>{step.desc}</p>
        <Kv rows={[['관련 시스템', step.systems.join(' · ')], ['성격', step.kind === 'master' ? '기준정보를 참조해 계획·지시를 만듦' : '실적이 발생해 재고·원가가 변함'], ['트랜잭션', step.mv?.map((m) => MV_LABEL[m]).join(', ') ?? '없음']]} />
      </div>
    );
  }
  return <p className="hint">시스템이나 화살표 위의 이름을 누르면 설명이 나옵니다. 아래에서 재생하면 업무 흐름 13단계를 순서대로 보여 줍니다.</p>;
}

function DetailPane() {
  const s = useStore();
  const ctx = useCtx();
  const issues = useMemo(() => validate(ctx), [ctx]);
  const id = s.select && ctx.items.has(s.select) ? s.select : ctx.root;
  return (
    <div className="pane-body">
      {s.editIssue && (
        <div className={`issue ${s.editIssue.level}`}>
          <b><Icon name="warn" size={12} /> {s.editIssue.message}</b>
          <p>{s.editIssue.why}</p>
          <div className="row">
            {s.editIssue.concept && <button className="linkbtn" onClick={() => s.showConcept(s.editIssue!.concept)}>관련 개념 보기</button>}
            <button className="linkbtn" onClick={() => s.set({ editIssue: undefined })}>닫기</button>
          </div>
        </div>
      )}
      {s.concept && <TermCard k={s.concept} onClose={() => s.showConcept(undefined)} />}
      {s.tab === 'systems' && <SystemCard />}
      {(s.tab === 'sim' || (s.tab === 'cost' && (s.costMode === 'wip'))) && <EventCard />}
      {s.tab === 'lot' && <LotCard />}
      {s.tab !== 'systems' && <ItemPane ctx={ctx} id={id} />}
      {issues.length > 0 && (
        <>
          <h4>BOM 검증 ({issues.length})</h4>
          {issues.map((i, k) => (
            <div key={k} className={`issue ${i.level}`}>
              <b>{i.message}</b>
              <p>{i.why}</p>
              {i.concept && <button className="linkbtn" onClick={() => s.showConcept(i.concept)}>관련 개념 보기</button>}
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function Explain() {
  const rightTab = useStore((s) => s.rightTab);
  const set = useStore((s) => s.set);
  return (
    <aside className="explain">
      <header>
        <Seg value={rightTab} onChange={(v) => set({ rightTab: v })} options={[{ value: 'lesson', label: '단계 설명' }, { value: 'detail', label: '선택 항목 상세' }]} />
      </header>
      {rightTab === 'lesson' ? <LessonPane /> : <DetailPane />}
    </aside>
  );
}
