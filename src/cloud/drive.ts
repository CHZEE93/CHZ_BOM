import { type Library, type MergeResult, markSynced, mergeLibraries, normalizeLibrary, signature, toRemote } from '../data/library';

/**
 * Google 드라이브를 내 BOM 보관함의 저장소로 쓴다.
 *
 * 저장 위치는 드라이브의 "앱 데이터 폴더"다. 이 앱만 읽고 쓸 수 있는 숨은 폴더라서
 * 사용자의 다른 드라이브 파일에는 접근 권한을 요청하지 않는다 (scope: drive.appdata).
 * 보관함 전체를 JSON 파일 하나로 둔다.
 */
export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const FILE_NAME = 'chz_bom-library.json';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

export class DriveError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export interface DriveUser {
  name: string;
  email: string;
}

/** 드라이브에 하는 일 네 가지. 테스트에서는 가짜로 바꿔 끼운다. */
export interface DriveApi {
  me(): Promise<DriveUser>;
  /** 보관함 파일의 id. 아직 없으면 undefined. */
  find(): Promise<string | undefined>;
  read(id: string): Promise<unknown>;
  /** id 가 있으면 덮어쓰고, 없으면 새로 만든다. 파일 id 를 돌려준다. */
  write(id: string | undefined, data: unknown): Promise<string>;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export function makeDrive(token: () => string, fetchFn: Fetch = (u, i) => fetch(u, i)): DriveApi {
  const call = async (url: string, init: RequestInit = {}): Promise<Response> => {
    const res = await fetchFn(url, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), Authorization: `Bearer ${token()}` } });
    if (!res.ok) {
      let detail = '';
      try {
        detail = ((await res.json()) as { error?: { message?: string } }).error?.message ?? '';
      } catch {
        /* 본문이 JSON 이 아닌 경우 */
      }
      throw new DriveError(res.status, detail || `Google 드라이브 요청이 실패했습니다 (${res.status}).`);
    }
    return res;
  };
  return {
    async me() {
      const r = (await (await call(`${API}/about?fields=${encodeURIComponent('user(displayName,emailAddress)')}`)).json()) as { user?: { displayName?: string; emailAddress?: string } };
      return { name: r.user?.displayName ?? '', email: r.user?.emailAddress ?? '' };
    },
    async find() {
      const q = encodeURIComponent(`name = '${FILE_NAME}' and trashed = false`);
      const r = (await (await call(`${API}/files?spaces=appDataFolder&q=${q}&orderBy=modifiedTime%20desc&pageSize=1&fields=${encodeURIComponent('files(id)')}`)).json()) as { files?: { id: string }[] };
      return r.files?.[0]?.id;
    },
    async read(id) {
      return (await call(`${API}/files/${encodeURIComponent(id)}?alt=media`)).json();
    },
    async write(id, data) {
      const body = JSON.stringify(data);
      if (id) {
        await call(`${UPLOAD}/files/${encodeURIComponent(id)}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
        return id;
      }
      const boundary = `chzbom${Date.now().toString(36)}`;
      const meta = JSON.stringify({ name: FILE_NAME, parents: ['appDataFolder'], mimeType: 'application/json' });
      const multipart = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
      const r = (await (await call(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body: multipart })).json()) as { id: string };
      return r.id;
    },
  };
}

export interface SyncResult extends MergeResult {
  fileId: string;
  /** 드라이브의 내용을 바꿨는지 */
  uploaded: boolean;
  /** 드라이브에서 이 기기로 내려온 것이 있는지 */
  downloaded: boolean;
}

/**
 * 한 번 맞추기: 드라이브의 보관함을 읽어 이 기기 것과 합치고, 달라진 것이 있으면 올린다.
 * 돌려주는 보관함은 "드라이브와 같음" 표시가 된 상태다.
 */
export async function syncLibrary(drive: DriveApi, local: Library, knownFileId?: string, now = Date.now()): Promise<SyncResult> {
  let fileId = knownFileId ?? (await drive.find());
  let remote: Library = { version: 1, boms: [] };
  if (fileId) {
    try {
      remote = normalizeLibrary(await drive.read(fileId));
    } catch (e) {
      // 기억해 둔 파일이 지워졌으면 다시 찾고, 없으면 새로 만든다
      if (!(e instanceof DriveError) || e.status !== 404) throw e;
      fileId = await drive.find();
      remote = fileId ? normalizeLibrary(await drive.read(fileId)) : remote;
    }
  }
  const merged = mergeLibraries(local, remote, now);
  const uploaded = !fileId || signature(merged.library) !== signature(remote);
  if (uploaded) fileId = await drive.write(fileId, toRemote(merged.library));
  return {
    library: markSynced(merged.library),
    conflicts: merged.conflicts,
    fileId: fileId!,
    uploaded,
    downloaded: signature(merged.library) !== signature(local),
  };
}
