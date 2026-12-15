import { validateBackupPayload } from './storage';

export const GIST_BACKUP_FILENAME = 'sail-al-coach-backup.json';
export const GIST_TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?scopes=gist&description=SAIL+AL+Coach+Backup';

const GISTS_API = 'https://api.github.com/gists';

function buildHeaders(token) {
  return {
    Authorization: `Bearer ${token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

function mapGitHubError(status, bodyText = '') {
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
  if (status === 422) {
    return '백업 데이터 형식을 GitHub Gist에 저장할 수 없습니다.';
  }
  return `GitHub 클라우드 백업 오류 (${status})`;
}

export async function findExistingBackupGist(token) {
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new Error('GitHub Gist 토큰을 먼저 입력해 주세요.');
  }

  const res = await fetch(`${GISTS_API}?per_page=100`, {
    method: 'GET',
    headers: buildHeaders(cleanToken),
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

export async function uploadBackupToGist({ token, gistId, payload }) {
  const cleanToken = (token || '').trim();
  if (!cleanToken) {
    throw new Error('GitHub Gist 토큰을 먼저 입력해 주세요.');
  }

  const content = JSON.stringify(payload, null, 2);
  let targetId = (gistId || '').trim();

  if (targetId) {
    const patchRes = await fetch(`${GISTS_API}/${encodeURIComponent(targetId)}`, {
      method: 'PATCH',
      headers: buildHeaders(cleanToken),
      body: JSON.stringify({
        description: 'SAIL AL 코치 학습 기록 자동 백업 (Private)',
        files: {
          [GIST_BACKUP_FILENAME]: { content },
        },
      }),
    });

    if (patchRes.ok) {
      const data = await patchRes.json();
      return {
        gistId: data.id,
        htmlUrl: data.html_url,
        updatedAt: data.updated_at || new Date().toISOString(),
      };
    }

    if (patchRes.status !== 404) {
      const errText = await patchRes.text().catch(() => '');
      throw new Error(mapGitHubError(patchRes.status, errText));
    }
    targetId = '';
  }

  if (!targetId) {
    const existing = await findExistingBackupGist(cleanToken);
    if (existing?.id) {
      const patchRes = await fetch(`${GISTS_API}/${encodeURIComponent(existing.id)}`, {
        method: 'PATCH',
        headers: buildHeaders(cleanToken),
        body: JSON.stringify({
          description: 'SAIL AL 코치 학습 기록 자동 백업 (Private)',
          files: {
            [GIST_BACKUP_FILENAME]: { content },
          },
        }),
      });
      if (!patchRes.ok) {
        const errText = await patchRes.text().catch(() => '');
        throw new Error(mapGitHubError(patchRes.status, errText));
      }
      const data = await patchRes.json();
      return {
        gistId: data.id,
        htmlUrl: data.html_url,
        updatedAt: data.updated_at || new Date().toISOString(),
      };
    }
  }

  const createRes = await fetch(GISTS_API, {
    method: 'POST',
    headers: buildHeaders(cleanToken),
    body: JSON.stringify({
      public: false,
      description: 'SAIL AL 코치 학습 기록 자동 백업 (Private)',
      files: {
        [GIST_BACKUP_FILENAME]: { content },
      },
    }),
  });

  if (!createRes.ok) {
    const errText = await createRes.text().catch(() => '');
    throw new Error(mapGitHubError(createRes.status, errText));
  }

  const created = await createRes.json();
  return {
    gistId: created.id,
    htmlUrl: created.html_url,
    updatedAt: created.updated_at || new Date().toISOString(),
  };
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
    headers: buildHeaders(cleanToken),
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
      headers: buildHeaders(cleanToken),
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
    const rawRes = await fetch(fileObj.raw_url);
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
