import { type DriveApi, DriveError, makeDrive, syncLibrary } from '../cloud/drive';
import { CLIENT_ID, SignInCancelled, currentToken, forgetToken, requestToken } from '../cloud/google';
import { applySynced, getLibrary, liveBoms, signature } from '../data/library';
import { type CloudState, useStore } from './store';

/**
 * Google 드라이브 동기화를 화면 상태와 잇는다.
 * 보관함이 바뀌면 잠시 뒤 드라이브와 맞추고, 결과를 다시 보관함에 반영한다.
 */
const ACCOUNT_KEY = 'chz_bom.cloud';
interface Remembered {
  email: string;
  name: string;
  fileId?: string;
}

const remembered = (): Remembered | undefined => {
  try {
    const r = JSON.parse(localStorage.getItem(ACCOUNT_KEY) ?? 'null') as Remembered | null;
    return r && typeof r.email === 'string' ? r : undefined;
  } catch {
    return undefined;
  }
};
const remember = (r: Remembered | undefined) => {
  try {
    if (r) localStorage.setItem(ACCOUNT_KEY, JSON.stringify(r));
    else localStorage.removeItem(ACCOUNT_KEY);
  } catch {
    /* 무시 */
  }
};

const setCloud = (patch: Partial<CloudState>) => useStore.setState((s) => ({ cloud: { ...s.cloud, ...patch } }));
const signedIn = () => ['syncing', 'synced', 'error'].includes(useStore.getState().cloud.status) && !!useStore.getState().cloud.user;

let drive: DriveApi = makeDrive(() => currentToken() ?? '');
/** 테스트에서 가짜 드라이브를 끼운다 */
export const useDrive = (d: DriveApi) => {
  drive = d;
};

let fileId: string | undefined;
let lastSig: string | undefined;
let running = false;
let again = false;
let timer: number | undefined;

const message = (e: unknown): string => (e instanceof Error && e.message ? e.message : '알 수 없는 오류가 났습니다.');

/** 드라이브와 한 번 맞춘다. 이미 도는 중이면 끝난 뒤 한 번 더 돈다. */
export async function syncNow(): Promise<void> {
  if (!signedIn() && useStore.getState().cloud.status !== 'connecting') return;
  if (running) {
    again = true;
    return;
  }
  running = true;
  window.clearTimeout(timer);
  setCloud({ status: 'syncing', error: undefined });
  try {
    // 토큰이 곧 끝나면 창 없이 조용히 다시 받아 본다
    if (!currentToken()) await requestToken(false, useStore.getState().cloud.user?.email);
    const res = await syncLibrary(drive, getLibrary(), fileId);
    fileId = res.fileId;
    const me = remembered();
    if (me) remember({ ...me, fileId });
    // 맞추는 사이에 이 기기에서 더 고친 것이 있으면 그것을 남긴다
    const next = applySynced(getLibrary(), res.library);
    lastSig = signature(res.library);
    useStore.getState().applyLibrary(next);
    setCloud({
      status: 'synced',
      syncedAt: Date.now(),
      error: undefined,
      notice: res.conflicts.length ? `다른 기기에서도 고친 BOM이 있어 사본으로 남겼습니다: ${res.conflicts.join(', ')}` : useStore.getState().cloud.notice,
    });
  } catch (e) {
    if (e instanceof SignInCancelled || (e instanceof DriveError && e.status === 401)) {
      forgetToken();
      setCloud({ status: 'expired', error: undefined });
    } else if (e instanceof DriveError && e.status === 403) {
      setCloud({ status: 'error', error: `드라이브가 요청을 거절했습니다. Google Cloud 프로젝트에서 Google Drive API를 사용 설정했는지 확인하십시오. (${e.message})` });
    } else setCloud({ status: 'error', error: message(e) });
  } finally {
    running = false;
    if (again) {
      again = false;
      void syncNow();
    } else if (signedIn() && signature(getLibrary()) !== lastSig) schedule(800);
  }
}

const schedule = (ms = 1500) => {
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void syncNow(), ms);
};

/** Google 로 로그인하고 바로 한 번 맞춘다. 사용자가 누른 버튼에서만 부른다. */
export async function signIn(): Promise<void> {
  if (!CLIENT_ID) return;
  const before = remembered();
  setCloud({ status: 'connecting', error: undefined, notice: undefined });
  try {
    await requestToken(true, before?.email);
    let user = { name: before?.name ?? '', email: before?.email ?? '' };
    try {
      user = await drive.me();
    } catch (e) {
      if (e instanceof DriveError && (e.status === 401 || e.status === 403)) throw e;
    }
    // 다른 계정으로 바꿔 로그인하면, 이 브라우저에 있던 BOM 이 새 계정의 드라이브로 올라간다. 먼저 묻는다.
    if (before && user.email && before.email !== user.email && liveBoms(getLibrary()).length) {
      const ok = window.confirm(`이 브라우저의 내 BOM은 ${before.email} 계정과 맞춰 왔습니다.\n${user.email} 계정의 드라이브에도 합쳐서 저장할까요?`);
      if (!ok) {
        forgetToken();
        setCloud({ status: 'expired', user: { name: before.name, email: before.email } });
        return;
      }
    }
    if (before?.email !== user.email) fileId = undefined;
    else fileId = before?.fileId;
    remember({ email: user.email, name: user.name, fileId });
    setCloud({ user });
    await syncNow();
  } catch (e) {
    forgetToken();
    if (e instanceof SignInCancelled) setCloud({ status: before ? 'expired' : 'signedOut', user: before ? { name: before.name, email: before.email } : undefined });
    else if (e instanceof DriveError && e.status === 403) setCloud({ status: 'error', error: `드라이브가 요청을 거절했습니다. Google Cloud 프로젝트에서 Google Drive API를 사용 설정했는지 확인하십시오. (${e.message})` });
    else setCloud({ status: 'error', error: message(e) });
  }
}

/** 이 브라우저에서 로그아웃한다. 이 브라우저의 BOM 과 드라이브의 BOM 은 둘 다 그대로 남는다. */
export function signOut(): void {
  window.clearTimeout(timer);
  forgetToken();
  remember(undefined);
  fileId = undefined;
  lastSig = undefined;
  setCloud({ status: 'signedOut', user: undefined, syncedAt: undefined, error: undefined, notice: undefined });
}

let started = false;
/** 앱을 켤 때 한 번: 연결 상태를 되살리고, 보관함이 바뀔 때마다 맞추도록 걸어 둔다 */
export function initCloud(): void {
  if (started) return;
  started = true;
  if (!CLIENT_ID) return setCloud({ status: 'unconfigured' });
  const me = remembered();
  if (me && currentToken()) {
    // 같은 탭에서 새로 고친 경우: 받은 토큰이 아직 살아 있다
    fileId = me.fileId;
    setCloud({ status: 'connecting', user: { name: me.name, email: me.email } });
    void syncNow();
  } else if (me) setCloud({ status: 'expired', user: { name: me.name, email: me.email } });
  else setCloud({ status: 'signedOut' });

  useStore.subscribe((s, prev) => {
    if (s.library !== prev.library && signedIn() && signature(s.library) !== lastSig) schedule();
  });
  // 다른 기기에서 고친 것을 받아 오도록, 탭으로 돌아왔을 때 한 번 맞춘다
  document.addEventListener('visibilitychange', () => {
    const c = useStore.getState().cloud;
    if (document.visibilityState === 'visible' && signedIn() && Date.now() - (c.syncedAt ?? 0) > 60_000) void syncNow();
  });
}
