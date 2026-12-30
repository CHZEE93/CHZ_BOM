import { useEffect, useMemo, useRef, useState } from 'react';
import { GLOSSARY } from '../data/glossary';
import { LESSONS } from '../data/lessons';
import { TYPE_LABEL } from '../domain/format';
import { useStore } from '../state/store';
import { Icon } from './parts';

interface Hit {
  kind: '학습' | '단계' | '용어' | '품목';
  title: string;
  sub: string;
  run: () => void;
}

const SOUNDS: [string, string][] = [
  ['백플러시', 'backflush'], ['백플러쉬', 'backflush'], ['팬텀', 'phantom'], ['라우팅', 'routing'], ['로트', 'lot'],
  ['시리얼', 'serial'], ['롤업', 'roll-up'], ['스크랩', 'scrap'], ['리비전', 'revision'], ['피킹', 'pick'],
  ['리드타임', 'lead time'], ['제네알로지', 'genealogy'], ['계보', 'genealogy'], ['봄', 'bom'],
];

export function Search() {
  const open = useStore((s) => s.searchOpen);
  const set = useStore((s) => s.set);
  const work = useStore((s) => s.work);
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQ('');
      setIdx(0);
      setTimeout(() => input.current?.focus(), 0);
    }
  }, [open]);

  const hits = useMemo<Hit[]>(() => {
    const st = useStore.getState();
    const k = q.trim().toLowerCase();
    // 현장에서는 영어 용어를 소리 나는 대로 적는 일이 많아서, 한글 표기로도 찾을 수 있게 한다
    const keys = [k, ...SOUNDS.filter(([ko]) => k.includes(ko)).map(([ko, en]) => k.replace(ko, en))];
    const has = (...xs: (string | undefined)[]) => xs.some((x) => x && keys.some((key) => x.toLowerCase().includes(key)));
    const out: Hit[] = [];
    const loose: Hit[] = [];
    for (const l of LESSONS) {
      if (!k || has(l.title, l.sub, l.summary)) out.push({ kind: '학습', title: l.title, sub: l.sub, run: () => st.openLesson(l.id) });
      if (k) {
        l.steps.forEach((s, i) => {
          if (has(s.title, s.sub)) out.push({ kind: '단계', title: s.title, sub: `${l.title} · ${i + 1}단계`, run: () => st.openLesson(l.id, i) });
        });
      }
    }
    if (k) {
      for (const t of GLOSSARY) {
        const hit: Hit = { kind: '용어', title: `${t.ko}${t.en ? ` (${t.en})` : ''}`, sub: t.desc, run: () => st.showConcept(t.key) };
        if (has(t.ko, t.en)) out.push(hit);
        else if (has(t.desc, t.caution)) loose.push(hit);
      }
      for (const i of work.items) {
        if (has(i.id, i.name)) out.push({ kind: '품목', title: i.name, sub: `${i.id} · ${TYPE_LABEL[i.type]} · ${work.name}`, run: () => { st.set({ tab: 'tree', treeMode: 'explosion' }); st.selectItem(i.id); } });
      }
    }
    // 이름이 맞는 항목이 먼저, 설명에만 나오는 용어는 그 뒤에
    return [...out, ...loose].slice(0, 40);
  }, [q, work]);

  if (!open) return null;
  const close = () => set({ searchOpen: false });
  const pick = (h?: Hit) => {
    if (!h) return;
    close();
    h.run();
  };
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="검색">
        <div className="pal-input">
          <Icon name="search" />
          <input ref={input} value={q} placeholder="학습, 용어, 품번 검색 (예: 가상품, backflush, PT-BLT)"
            onChange={(e) => { setQ(e.target.value); setIdx(0); }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') close();
              else if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(hits.length - 1, i + 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
              else if (e.key === 'Enter') pick(hits[idx]);
            }} />
          <kbd>Esc</kbd>
        </div>
        <ul>
          {hits.map((h, i) => (
            <li key={i}>
              <button className={i === idx ? 'on' : ''} onMouseEnter={() => setIdx(i)} onClick={() => pick(h)}>
                <span className={`kind k-${h.kind}`}>{h.kind}</span>
                <b>{h.title}</b>
                <em>{h.sub}</em>
              </button>
            </li>
          ))}
          {!hits.length && <li className="none">일치하는 항목이 없습니다.</li>}
        </ul>
      </div>
    </div>
  );
}
