import { useEffect } from 'react';
import { useStore } from './state/store';
import { Catalog } from './ui/Catalog';
import { Explain } from './ui/Explain';
import { Ledger } from './ui/Ledger';
import { Library } from './ui/Library';
import { Search } from './ui/Search';
import { Stage } from './ui/Stage';
import { TopBar } from './ui/TopBar';

export function App() {
  const theme = useStore((s) => s.theme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    useStore.getState().openLesson('bom-basics');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        s.set({ searchOpen: !s.searchOpen });
        return;
      }
      const el = e.target as HTMLElement | null;
      if (s.searchOpen || s.libraryOpen || (el && /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(el.tagName))) return;
      const playable = s.tab === 'sim' || s.tab === 'lot' || s.tab === 'cost' || s.tab === 'systems';
      if (e.key === ' ' && playable) {
        e.preventDefault();
        s.set({ playing: !s.playing });
      } else if (e.key === 'ArrowRight' && playable) s.stepCursor(1);
      else if (e.key === 'ArrowLeft' && playable) s.stepCursor(-1);
      else if (e.key === ']') s.gotoStep(s.stepIdx + 1);
      else if (e.key === '[') s.gotoStep(s.stepIdx - 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <TopBar />
      <Catalog />
      <main className="center">
        <Stage />
        <Ledger />
      </main>
      <Explain />
      <Search />
      <Library />
    </div>
  );
}
