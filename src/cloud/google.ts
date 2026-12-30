import { DRIVE_SCOPE } from './drive';

/**
 * Google 로그인. 백엔드 없이 브라우저에서 바로 Google 에 접근 토큰을 받는다
 * (Google Identity Services 의 토큰 방식).
 *
 * - 클라이언트 ID 는 비밀이 아니다. 어느 주소에서 쓸 수 있는지는 Google Cloud 콘솔의
 *   "승인된 JavaScript 원본"이 정한다.
 * - 토큰은 한 시간쯤 유효하다. 탭을 닫으면 사라지도록 sessionStorage 에만 둔다.
 */
export const CLIENT_ID: string = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? '';

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
  error_description?: string;
}
interface TokenClient {
  requestAccessToken(overrides?: { prompt?: string; login_hint?: string }): void;
}
interface Gis {
  accounts: {
    oauth2: {
      initTokenClient(cfg: {
        client_id: string;
        scope: string;
        callback: (r: TokenResponse) => void;
        error_callback?: (e: { type?: string; message?: string }) => void;
      }): TokenClient;
      hasGrantedAllScopes(r: TokenResponse, ...scopes: string[]): boolean;
    };
  };
}

const gis = (): Gis | undefined => (window as unknown as { google?: Gis }).google;

let loading: Promise<Gis> | undefined;
/** Google 의 로그인 스크립트를 필요할 때 한 번만 불러온다 */
export function loadGis(): Promise<Gis> {
  const ready = gis();
  if (ready?.accounts?.oauth2) return Promise.resolve(ready);
  loading ??= new Promise<Gis>((resolve, reject) => {
    const el = document.createElement('script');
    el.src = 'https://accounts.google.com/gsi/client';
    el.async = true;
    el.onload = () => {
      const g = gis();
      if (g?.accounts?.oauth2) resolve(g);
      else reject(new Error('Google 로그인 스크립트를 불러왔지만 쓸 수 없습니다.'));
    };
    el.onerror = () => {
      loading = undefined;
      reject(new Error('Google 로그인 스크립트를 불러오지 못했습니다. 네트워크 연결이나 차단 프로그램을 확인하십시오.'));
    };
    document.head.appendChild(el);
  });
  return loading;
}

const TOKEN_KEY = 'chz_bom.gtoken';
interface Held {
  token: string;
  /** 만료 시각 (ms) */
  exp: number;
}
let held: Held | undefined;

const restore = (): Held | undefined => {
  try {
    const raw = sessionStorage.getItem(TOKEN_KEY);
    const h = raw ? (JSON.parse(raw) as Held) : undefined;
    if (h && typeof h.token === 'string' && typeof h.exp === 'number') return h;
  } catch {
    /* 저장소를 쓸 수 없는 환경 */
  }
  return undefined;
};

/** 지금 쓸 수 있는 토큰. 만료가 1분 안쪽이면 없는 것으로 친다. */
export function currentToken(): string | undefined {
  held ??= restore();
  return held && held.exp - Date.now() > 60_000 ? held.token : undefined;
}

export function forgetToken(): void {
  held = undefined;
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* 무시 */
  }
}

/** 로그인 창이 뜨지 못했거나 사용자가 닫았을 때 */
export class SignInCancelled extends Error {}

/**
 * 토큰을 받는다.
 * interactive 가 false 면 창을 띄우지 않고 조용히 다시 받으려 하고, 안 되면 SignInCancelled 를 던진다.
 */
export async function requestToken(interactive: boolean, hint?: string): Promise<string> {
  if (!CLIENT_ID) throw new Error('Google 클라이언트 ID가 설정되지 않았습니다.');
  const g = await loadGis();
  return new Promise<string>((resolve, reject) => {
    const client = g.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: DRIVE_SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          const denied = r.error === 'access_denied' || r.error === 'interaction_required' || r.error === 'consent_required' || r.error === 'login_required';
          return reject(denied ? new SignInCancelled(r.error) : new Error(r.error_description || r.error || 'Google 로그인에 실패했습니다.'));
        }
        if (!g.accounts.oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE)) {
          return reject(new Error('드라이브에 앱 데이터를 저장할 권한을 허용하지 않아 연결하지 못했습니다. 다시 로그인하면서 권한을 허용해 주십시오.'));
        }
        held = { token: r.access_token, exp: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        try {
          sessionStorage.setItem(TOKEN_KEY, JSON.stringify(held));
        } catch {
          /* 무시 */
        }
        resolve(r.access_token);
      },
      error_callback: (e) => reject(e.type === 'popup_closed' || e.type === 'popup_failed_to_open' ? new SignInCancelled(e.type) : new Error(e.message || 'Google 로그인 창을 열지 못했습니다.')),
    });
    // 처음 로그인할 때는 계정을 고르게 하고, 다시 연결할 때는 쓰던 계정으로 바로 잇는다
    client.requestAccessToken({ prompt: !interactive ? 'none' : hint ? '' : 'select_account', ...(hint ? { login_hint: hint } : {}) });
  });
}
