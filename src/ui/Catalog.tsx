import { useEffect, useRef } from 'react';
import { LESSONS } from '../data/lessons';
import type { LessonCategory } from '../domain/types';
import { useStore } from '../state/store';
import { Icon } from './parts';
import { reveal } from './reveal';

const CATS: { value: 'all' | LessonCategory; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'concept', label: '개념' },
  { value: 'plan', label: '계획' },
  { value: 'exec', label: '실행' },
  { value: 'manage', label: '관리' },
  { value: 'scenario', label: '사례' },
];

export function Catalog() {
  const mode = useStore((s) => s.mode);
  const category = useStore((s) => s.category);
  const lessonId = useStore((s) => s.lessonId);
  const stepIdx = useStore((s) => s.stepIdx);
  const set = useStore((s) => s.set);
  const openLesson = useStore((s) => s.openLesson);
  const gotoStep = useStore((s) => s.gotoStep);
  const closeLesson = useStore((s) => s.closeLesson);

  // 다른 학습을 열면 먼저 열려 있던 학습이 접히면서 목록이 밀린다.
  // 방금 연 학습과 지금 단계가 항상 보이도록 목록을 맞춘다.
  const listRef = useRef<HTMLDivElement>(null);
  const prevLesson = useRef<string | undefined>(undefined);
  useEffect(() => {
    const list = listRef.current;
    if (!list || !lessonId) {
      prevLesson.current = lessonId;
      return;
    }
    const open = list.querySelector('.lesson.open');
    const on = list.querySelector('.steps button.on');
    if (open && prevLesson.current !== lessonId) reveal([open], { margin: 4, lead: open.querySelector('.lesson-head') });
    if (on) reveal([on], { margin: 4 });
    prevLesson.current = lessonId;
  }, [lessonId, stepIdx, category, mode]);

  const allowed = LESSONS.filter((l) => mode !== 'basic' || l.level === 'basic');
  const hidden = LESSONS.length - allowed.length;
  const list = allowed.filter((l) => category === 'all' || l.category === category);

  return (
    <aside className="catalog">
      <header>
        <h3>학습 목록</h3>
        <div className="cats" role="tablist">
          {CATS.map((c) => {
            const n = c.value === 'all' ? allowed.length : allowed.filter((l) => l.category === c.value).length;
            return (
              <button key={c.value} role="tab" aria-selected={category === c.value} className={category === c.value ? 'on' : ''} onClick={() => set({ category: c.value })}>
                {c.label} <i>{n}</i>
              </button>
            );
          })}
        </div>
      </header>
      <div className="cat-list" ref={listRef}>
        {list.map((l) => {
          const open = l.id === lessonId;
          return (
            <div key={l.id} className={`lesson${open ? ' open' : ''}`}>
              <button className="lesson-head" onClick={() => (open ? closeLesson() : openLesson(l.id))} aria-expanded={open}>
                <span className={`bullet${open ? ' on' : ''}`} />
                <span className="lt">
                  <b>{l.title}</b>
                  <em>{l.sub}</em>
                </span>
                {l.level === 'advanced' && <span className="lv">심화</span>}
                <Icon name={open ? 'down' : 'right'} size={12} />
              </button>
              {open && (
                <ol className="steps">
                  {l.steps.map((st, i) => (
                    <li key={i}>
                      <button className={i === stepIdx ? 'on' : i < stepIdx ? 'done' : ''} aria-current={i === stepIdx ? 'step' : undefined} onClick={() => gotoStep(i)}>
                        <span className="num">{i + 1}</span>
                        <span className="lt">
                          <b>{st.title}</b>
                          <em>{st.sub}</em>
                        </span>
                      </button>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          );
        })}
        {mode === 'basic' && hidden > 0 && (
          <button className="more" onClick={() => useStore.getState().setMode('advanced')}>
            심화 학습 {hidden}개 더 보기 <Icon name="right" size={11} />
          </button>
        )}
      </div>
    </aside>
  );
}
