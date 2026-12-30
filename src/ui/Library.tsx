import { useEffect, useRef, useState } from 'react';
import { CLIENT_ID } from '../cloud/google';
import { type Library as Lib, type SavedBom, exportFile, liveBoms } from '../data/library';
import { SCENARIOS } from '../data/scenarios';
import type { Scenario } from '../domain/types';
import { signIn, signOut, syncNow } from '../state/cloud';
import { type CloudState, useStore } from '../state/store';
import { Icon } from './parts';

/** BOM 의 크기: 품목 수와 가장 깊은 레벨 */
function stats(sc: Scenario) {
  const kids = new Map(sc.boms.map((b) => [b.parent, b.lines.map((l) => l.child)]));
  const depth = (id: string, seen: Set<string>): number => {
    if (seen.has(id)) return 0;
    const next = new Set(seen).add(id);
    return Math.max(0, ...(kids.get(id) ?? []).map((c) => 1 + depth(c, next)));
  };
  return { items: sc.items.length, levels: depth(sc.root, new Set()) };
}

const when = (ms: number): string => {
  const d = Date.now() - ms;
  if (d < 60_000) return '방금';
  if (d < 3600_000) return `${Math.floor(d / 60_000)}분 전`;
  if (d < 86_400_000) return `${Math.floor(d / 3600_000)}시간 전`;
  const t = new Date(ms);
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
};

const download = (name: string, data: unknown) => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
};
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'bom';

/** 드라이브에 연결되어 있는지 (로그인했고 연결이 살아 있음) */
export const isLinked = (cloud: CloudState): boolean => !!cloud.user && (cloud.status === 'synced' || cloud.status === 'syncing' || cloud.status === 'error');

/**
 * 상단 바의 계정 버튼. 사용자는 이것만 누르면 자기 드라이브에 연결된다.
 * 클라이언트 ID 는 이 사이트를 배포하는 쪽이 한 번 넣어 두는 값이라, 없으면 버튼 자체를 보이지 않는다.
 */
export function AccountButton() {
  const cloud = useStore((s) => s.cloud);
  const set = useStore((s) => s.set);
  if (!CLIENT_ID) return null;
  if (isLinked(cloud)) {
    const label = cloud.status === 'syncing' ? '드라이브에 저장하는 중' : cloud.status === 'error' ? '드라이브에 올리지 못했습니다' : '드라이브에 저장됨';
    return (
      <button className="acct linked" onClick={() => set({ libraryOpen: true })} title={`${cloud.user!.email}\n${label} · 누르면 내 BOM 보관함이 열립니다`} aria-label={`${cloud.user!.email} 계정, ${label}`}>
        <span className="avatar">{(cloud.user!.name || cloud.user!.email || 'G').slice(0, 1).toUpperCase()}</span>
        <b className={`dot ${cloud.status}`} />
      </button>
    );
  }
  const busy = cloud.status === 'connecting';
  const again = cloud.status === 'expired';
  return (
    <button className={`acct${again ? ' warn' : ''}`} disabled={busy} onClick={() => void signIn()}
      title={again ? `${cloud.user?.email ?? ''} · 드라이브 연결이 끊겼습니다. 누르면 다시 연결합니다.` : 'Google 계정으로 로그인하면 내 BOM이 내 Google 드라이브에 자동으로 저장됩니다.'}>
      <Icon name="cloud" size={13} />
      <span>{busy ? '연결하는 중…' : again ? '다시 연결' : 'Google 로그인'}</span>
    </button>
  );
}

/** 지금 열린 BOM 이 어디에 저장되어 있는지 한 줄로 */
export function saveState(cloud: CloudState, bom?: SavedBom): { text: string; tone: 'ok' | 'busy' | 'warn' | 'local' } {
  const linked = isLinked(cloud);
  if (cloud.status === 'connecting') return { text: 'Google 드라이브에 연결하는 중', tone: 'busy' };
  if (cloud.status === 'expired') return { text: '이 브라우저에 저장됨 · 드라이브 연결이 끊겼습니다', tone: 'warn' };
  if (cloud.status === 'error') return { text: '이 브라우저에 저장됨 · 드라이브에 올리지 못했습니다', tone: 'warn' };
  if (!linked) return { text: '이 브라우저에 저장됨', tone: 'local' };
  if (cloud.status === 'syncing' || (bom && bom.syncedAt !== bom.updatedAt)) return { text: 'Google 드라이브에 저장하는 중', tone: 'busy' };
  return { text: 'Google 드라이브에 저장됨', tone: 'ok' };
}

function NameInput({ bom }: { bom: SavedBom }) {
  const rename = useStore((s) => s.renameBom);
  const [v, setV] = useState(bom.name);
  useEffect(() => setV(bom.name), [bom.name]);
  const done = () => {
    if (v.trim() && v.trim() !== bom.name) rename(bom.id, v);
    else setV(bom.name);
  };
  return (
    <input className="lib-name" value={v} maxLength={40} aria-label="BOM 이름" onChange={(e) => setV(e.target.value)} onBlur={done}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        else if (e.key === 'Escape') {
          e.stopPropagation();
          setV(bom.name);
        }
      }} />
  );
}

function CloudPanel({ cloud }: { cloud: CloudState }) {
  if (!CLIENT_ID && !import.meta.env.DEV) {
    // 배포된 사이트를 쓰는 사람에게는 설정 방법이 아니라 지금 상태만 알린다
    return (
      <section className="lib-cloud">
        <h4><Icon name="cloud" size={13} /> Google 드라이브에 저장</h4>
        <p>이 사이트에는 아직 Google 로그인이 켜져 있지 않습니다. BOM은 이 브라우저에 자동 저장되고, 파일로 내보내 다른 PC로 옮길 수 있습니다.</p>
      </section>
    );
  }
  if (!CLIENT_ID) {
    return (
      <section className="lib-cloud">
        <h4><Icon name="cloud" size={13} /> Google 드라이브에 저장</h4>
        <p>
          <b>사용자는 따로 설정할 것이 없습니다.</b> 상단의 <b>Google 로그인</b>만 누르면 자기 드라이브에 자동으로 연결됩니다. 다만 그 버튼이 나오려면 이 사이트를 운영하는 쪽이 Google에 앱을 한 번 등록해 두어야 하는데, 아직 등록되어 있지 않습니다.
        </p>
        <details>
          <summary>운영자 설정 · 한 번만 하면 모든 사용자에게 적용됩니다</summary>
          <ol className="bullets">
            <li><b>console.cloud.google.com</b>에서 프로젝트를 만들고 <b>Google Drive API</b>를 사용 설정합니다.</li>
            <li><b>OAuth 동의 화면</b>을 만들고(외부), 테스트 사용자에 본인 Google 계정을 추가합니다.</li>
            <li><b>사용자 인증 정보 → OAuth 클라이언트 ID → 웹 애플리케이션</b>을 만들고, 승인된 JavaScript 원본에 <code>{window.location.origin}</code>을 넣습니다.</li>
            <li>프로젝트 폴더에 <code>.env.local</code> 파일을 만들고 <code>VITE_GOOGLE_CLIENT_ID=발급받은 ID</code> 한 줄을 적습니다.</li>
            <li>개발 서버를 다시 시작합니다. 배포할 때는 배포 주소도 승인된 원본에 넣고, 빌드 환경 변수에 같은 값을 넣습니다.</li>
            <li>다른 사람도 로그인할 수 있게 하려면 OAuth 동의 화면을 <b>프로덕션으로 게시</b>합니다. 테스트 상태에서는 등록한 테스트 사용자만 로그인됩니다.</li>
          </ol>
        </details>
        <p className="hint">이 안내는 개발 중에만 보입니다. 설정하지 않아도 BOM은 이 브라우저에 자동 저장되고, 파일로 내보내 옮길 수 있습니다.</p>
      </section>
    );
  }
  const linked = isLinked(cloud);
  const busy = cloud.status === 'connecting' || cloud.status === 'syncing';
  return (
    <section className="lib-cloud">
      <h4><Icon name="cloud" size={13} /> Google 드라이브에 저장</h4>
      {linked ? (
        <div className="lib-account">
          <span className="avatar">{(cloud.user!.name || cloud.user!.email || 'G').slice(0, 1).toUpperCase()}</span>
          <div>
            <b>{cloud.user!.name || 'Google 계정'}</b>
            <em>{cloud.user!.email}</em>
          </div>
          <span className={`lib-sync ${cloud.status}`}>
            {cloud.status === 'syncing' ? '맞추는 중…' : cloud.status === 'error' ? '올리지 못함' : `맞춤 · ${when(cloud.syncedAt ?? Date.now())}`}
          </span>
          <button className="btn sm" disabled={busy} onClick={() => void syncNow()}><Icon name="reset" size={11} /> 지금 맞추기</button>
          <button className="btn sm ghost" onClick={signOut}>로그아웃</button>
        </div>
      ) : (
        <div className="lib-account">
          <div>
            {cloud.status === 'expired' && cloud.user ? (
              <>
                <b>드라이브 연결이 끊겼습니다</b>
                <em>{cloud.user.email} · 보안을 위해 연결은 탭을 닫거나 한 시간이 지나면 끊깁니다. BOM은 이 브라우저에 그대로 있습니다.</em>
              </>
            ) : (
              <>
                <b>로그인하면 드라이브에도 저장합니다</b>
                <em>다른 PC에서 같은 계정으로 로그인하면 만든 BOM을 그대로 이어서 쓸 수 있습니다.</em>
              </>
            )}
          </div>
          <button className="btn primary" disabled={busy} onClick={() => void signIn()}>
            {busy ? '연결하는 중…' : cloud.status === 'expired' ? '다시 연결' : 'Google로 로그인'}
          </button>
          {cloud.status === 'expired' && <button className="btn sm ghost" onClick={signOut}>연결 해제</button>}
        </div>
      )}
      {cloud.error && <p className="lib-msg bad" role="alert"><Icon name="warn" size={12} /> {cloud.error}</p>}
      {cloud.notice && <p className="lib-msg"><Icon name="warn" size={12} /> {cloud.notice}</p>}
      <p className="hint">
        드라이브의 앱 전용 숨은 폴더에 파일 하나로 저장합니다. 이 앱은 그 폴더만 읽고 쓸 수 있고, 드라이브의 다른 파일은 볼 수 없습니다.
      </p>
    </section>
  );
}

export function Library() {
  const open = useStore((s) => s.libraryOpen);
  const lib: Lib = useStore((s) => s.library);
  const cloud = useStore((s) => s.cloud);
  const scenarioId = useStore((s) => s.scenarioId);
  const set = useStore((s) => s.set);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean }>();
  const [from, setFrom] = useState('');
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setMsg(undefined);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && set({ libraryOpen: false });
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, set]);

  if (!open) return null;
  const st = useStore.getState();
  const close = () => set({ libraryOpen: false });
  const boms = liveBoms(lib).sort((a, b) => b.updatedAt - a.updatedAt);
  const linked = isLinked(cloud);

  const onFile = async (f?: File) => {
    if (!f) return;
    try {
      if (f.size > 5_000_000) throw new Error('파일이 너무 큽니다 (5MB 초과).');
      const added = st.importBoms(await f.text());
      setMsg({ text: `${added.length}개를 가져왔습니다: ${added.join(', ')}` });
    } catch (e) {
      setMsg({ text: e instanceof Error ? e.message : '파일을 읽지 못했습니다.', bad: true });
    }
    if (file.current) file.current.value = '';
  };

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="libbox" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="내 BOM 보관함" aria-modal="true">
        <header>
          <h3><Icon name="folder" size={14} /> 내 BOM 보관함</h3>
          <span className="pill">{boms.length}개</span>
          <span className="spacer" />
          <button className="iconbtn" onClick={close} title="닫기 (Esc)"><Icon name="close" size={12} /></button>
        </header>

        <div className="lib-actions">
          <button className="btn primary" onClick={() => { st.newBom(); close(); }}><Icon name="plus" size={11} /> 새 BOM</button>
          <span className="lib-from">
            <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="복사해 올 예제">
              <option value="">예제를 복사해 시작…</option>
              {SCENARIOS.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
            </select>
            <button className="btn" disabled={!from} onClick={() => { st.newBom(from); close(); }}>복사</button>
          </span>
          <span className="spacer" />
          <button className="btn" onClick={() => file.current?.click()}><Icon name="upload" size={11} /> 파일에서 가져오기</button>
          <button className="btn" disabled={!boms.length} onClick={() => download(`chz_bom-${new Date().toISOString().slice(0, 10)}.json`, exportFile(boms))}>
            <Icon name="download" size={11} /> 모두 내보내기
          </button>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={(e) => void onFile(e.target.files?.[0])} />
        </div>
        {msg && <p className={`lib-msg${msg.bad ? ' bad' : ''}`} role="status">{msg.text}</p>}

        <ul className="lib-list">
          {boms.map((b) => {
            const active = b.id === lib.activeId;
            const s = stats(b.scenario!);
            return (
              <li key={b.id} className={active && scenarioId === 'custom' ? 'on' : ''}>
                <div className="lib-main">
                  <NameInput bom={b} />
                  <em>
                    {s.levels === 0 ? 'LEVEL 0' : `LEVEL 0~${s.levels}`} · 품목 {s.items}개 · {when(b.updatedAt)} 고침
                    {linked && <span className={`lib-where${b.syncedAt === b.updatedAt ? ' ok' : ''}`}>{b.syncedAt === b.updatedAt ? '드라이브에 저장됨' : '올리는 중'}</span>}
                  </em>
                </div>
                {active && scenarioId === 'custom'
                  ? <span className="pill">열려 있음</span>
                  : <button className="btn sm primary" onClick={() => { st.openBom(b.id); close(); }}>열기</button>}
                <button className="iconbtn" title="복제" onClick={() => st.duplicateBom(b.id)}><Icon name="copy" size={12} /></button>
                <button className="iconbtn" title="이 BOM만 파일로 내보내기" onClick={() => download(`${fileSafe(b.name)}.json`, exportFile([b]))}><Icon name="download" size={12} /></button>
                <button className="iconbtn danger" title="삭제"
                  onClick={() => {
                    if (window.confirm(`"${b.name}"을(를) 지울까요?${linked ? '\n드라이브와 다른 기기에서도 지워집니다.' : ''}\n되돌릴 수 없습니다.`)) st.deleteBom(b.id);
                  }}>
                  <Icon name="trash" size={12} />
                </button>
              </li>
            );
          })}
          {!boms.length && <li className="none">아직 만든 BOM이 없습니다. <b>새 BOM</b>으로 시작하거나 예제를 복사해 고쳐 보십시오.</li>}
        </ul>

        <CloudPanel cloud={cloud} />
      </div>
    </div>
  );
}
