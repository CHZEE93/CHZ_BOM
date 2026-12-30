import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import { initCloud } from './state/cloud';
import { useStore } from './state/store';

// 개발 중 콘솔에서 상태를 들여다보기 위한 손잡이 (배포 빌드에는 포함되지 않는다)
if (import.meta.env.DEV) (window as unknown as { __bom: typeof useStore }).__bom = useStore;

// Google 드라이브 연결 상태를 되살리고, 보관함이 바뀔 때마다 맞추도록 걸어 둔다
initCloud();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
