import { validateBackupPayload } from './storage.js';

export const GIST_BACKUP_FILENAME = 'sail-al-coach-backup.json';
export const GIST_TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=SAIL+AL+Coach+Backup';

const GISTS_API = 'https://api.github.com/gists';

let uploadQueue = Promise.resolve();

function enqueueUpload(task) {
  const run = uploadQueue.then(task, task);
  uploadQueue = run.catch(() => {});
  return run;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function buildHeaders(token, withJsonBody = false) {
  const headers = {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (withJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

function parseGitHubMessage(bodyText = '') {
  if (!bodyText) return '';
  try {
    const parsed = JSON.parse(bodyText);
    if (parsed && typeof parsed.message === 'string') {
      return parsed.message.trim();
    }
  } catch {
    // Plain text response body
  }
  return '';
}

function mapGitHubError(status, bodyText = '') {
  const detail = parseGitHubMessage(bodyText);
  if (status === 401) {
    return 'GitHub 토큰이 유효하지 않거나 만료되었습니다. 토큰을 다시 확인해 주세요.';
  }
  if (status === 403) {
    if (/rate limit/i.test(bodyText)) {
      return 'GitHub API 요청 한도를 잠시 초과했습니다. 잠시 후 다시 시도해 주세요.';
    }
    return 'GitHub 토큰에 gist 권한이 없습니다. gist 스코프를 체크해 새 토큰을 발급해 주세요.';
  }
  if (status === 404) {
    return '연결된 비공개 Gist를 찾을 수 없습니다.';
  }
  if (status === 409) {
    return `GitHub Gist 충돌 오류 (409): ${detail || '동시 저장 또는 기존 Gist 잠금 충돌이 발생했습니다.'}`;
  }
  if (status === 422) {
    return `백업 데이터 형식을 GitHub Gist에 저장할 수 없습니다.${detail ? ` (${detail})` : ''}`;
  }
  return `GitHub 클라우드 백업 오류 (${status})${detail ? `: ${detail}` : ''}`;
}

export async function findExistingBackupGist(token) {
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new Error('GitHub Gist 토큰을 먼저 입력해 주세요.');
  }

  const res = await fetch(`${GISTS_API}?per_page=100`, {
    method: 'GET',
    cache: 'no-store',
    headers: buildHeaders(cleanToken, false),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(mapGitHubError(res.status, errText));
  }

  const list = await res.json();
  if (!Array.isArray(list)) return null;

  const matched = list.find(
    (g) => g && g.files && Object.prototype.hasOwnProperty.call(g.files, GIST_BACKUP_FILENAME)
  );
  if (!matched) return null;

  return {
    id: matched.id,
    htmlUrl: matched.html_url,
    updatedAt: matched.updated_at || '',
  };
}

async function patchGistWithRetry({ token, gistId, content, maxRetries = 2, retryDelayMs = 900 }) {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const patchRes = await fetch(`${GISTS_API}/${encodeURIComponent(gistId)}`, {
      method: 'PATCH',
      headers: buildHeaders(token, true),
      body: JSON.stringify({
        description: 'SAIL AL 코치 학습 기록 자동 백업 (Private)',
        files: {
          [GIST_BACKUP_FILENAME]: { content },
        },
      }),
    });

    if (patchRes.ok) {
      return { ok: true, data: await patchRes.json() };
    }

    const errText = await patchRes.text().catch(() => '');
    if (patchRes.status === 409 && attempt < maxRetries) {
      await sleep(retryDelayMs * (attempt + 1));
      continue;
    }

    return { ok: false, status: patchRes.status, errText };
  }

  return { ok: false, status: 409, errText: '' };
}

export function uploadBackupToGist({ token, gistId, payload, retryDelayMs = 900 }) {
  return enqueueUpload(async () => {
    const cleanToken = (token || '').trim();
    if (!cleanToken) {
      throw new Error('GitHub Gist 토큰을 먼저 입력해 주세요.');
    }

    const content = JSON.stringify(payload, null, 2);
    const targetId = (gistId || '').trim();
    const failedIds = new Set();

    if (targetId) {
      const patched = await patchGistWithRetry({
        token: cleanToken,
        gistId: targetId,
        content,
        retryDelayMs,
      });

      if (patched.ok) {
        return {
          gistId: patched.data.id,
          htmlUrl: patched.data.html_url,
          updatedAt: patched.data.updated_at || new Date().toISOString(),
        };
      }

      if (patched.status !== 404 && patched.status !== 409) {
        throw new Error(mapGitHubError(patched.status, patched.errText));
      }
      failedIds.add(targetId);
    }

    const existing = await findExistingBackupGist(cleanToken);
    if (existing?.id && !failedIds.has(existing.id)) {
      const patchedExisting = await patchGistWithRetry({
        token: cleanToken,
        gistId: existing.id,
        content,
        retryDelayMs,
      });

      if (patchedExisting.ok) {
        return {
          gistId: patchedExisting.data.id,
          htmlUrl: patchedExisting.data.html_url,
          updatedAt: patchedExisting.data.updated_at || new Date().toISOString(),
        };
      }

      if (patchedExisting.status !== 404 && patchedExisting.status !== 409) {
        throw new Error(mapGitHubError(patchedExisting.status, patchedExisting.errText));
      }
      failedIds.add(existing.id);
    }

    let lastStatus = 0;
    let lastErrText = '';
    for (let attempt = 0; attempt <= 1; attempt += 1) {
      const createRes = await fetch(GISTS_API, {
        method: 'POST',
        headers: buildHeaders(cleanToken, true),
        body: JSON.stringify({
          public: false,
          description: 'SAIL AL 코치 학습 기록 자동 백업 (Private)',
          files: {
            [GIST_BACKUP_FILENAME]: { content },
          },
        }),
      });

      if (createRes.ok) {
        const created = await createRes.json();
        return {
          gistId: created.id,
          htmlUrl: created.html_url,
          updatedAt: created.updated_at || new Date().toISOString(),
        };
      }

      lastStatus = createRes.status;
      lastErrText = await createRes.text().catch(() => '');
      if (createRes.status === 409 && attempt === 0) {
        await sleep(retryDelayMs);
        continue;
      }
      break;
    }

    throw new Error(mapGitHubError(lastStatus, lastErrText));
  });
}

export async function downloadBackupFromGist({ token, gistId }) {
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new Error('GitHub Gist 토큰을 먼저 입력해 주세요.');
  }

  let targetId = (gistId || '').trim();
  if (!targetId) {
    const found = await findExistingBackupGist(cleanToken);
    if (!found?.id) {
      throw new Error(
        'GitHub 계정에 저장된 SAIL AL 코치 백업 Gist가 아직 없습니다. 먼저 클라우드 백업을 한 번 실행해 주세요.'
      );
    }
    targetId = found.id;
  }

  let res = await fetch(`${GISTS_API}/${encodeURIComponent(targetId)}`, {
    method: 'GET',
    cache: 'no-store',
    headers: buildHeaders(cleanToken, false),
  });

  if (res.status === 404 && gistId) {
    const fallback = await findExistingBackupGist(cleanToken);
    if (!fallback?.id) {
      throw new Error(
        'GitHub 계정에 저장된 SAIL AL 코치 백업 Gist가 아직 없습니다. 먼저 클라우드 백업을 한 번 실행해 주세요.'
      );
    }
    res = await fetch(`${GISTS_API}/${encodeURIComponent(fallback.id)}`, {
      method: 'GET',
      cache: 'no-store',
      headers: buildHeaders(cleanToken, false),
    });
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(mapGitHubError(res.status, errText));
  }

  const data = await res.json();
  const fileObj = data?.files?.[GIST_BACKUP_FILENAME];
  if (!fileObj) {
    throw new Error(`Gist 안에 ${GIST_BACKUP_FILENAME} 파일이 없습니다.`);
  }

  let rawText = fileObj.content || '';
  if (fileObj.truncated && fileObj.raw_url) {
    const rawRes = await fetch(fileObj.raw_url, { cache: 'no-store' });
    if (!rawRes.ok) {
      throw new Error('대용량 클라우드 백업 본문을 내려받지 못했습니다.');
    }
    rawText = await rawRes.text();
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('클라우드 백업 JSON 형식이 손상되어 있습니다.');
  }

  const validated = validateBackupPayload(parsed);
  if (!validated.valid) {
    throw new Error(validated.error);
  }

  return {
    gistId: data.id,
    htmlUrl: data.html_url,
    updatedAt: data.updated_at || '',
    validated,
  };
}
