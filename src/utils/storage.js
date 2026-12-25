import { idbGetAll, idbPut } from './durableStore.js';

const KEYS = {
  PROFILE: 'sail_coach_profile_v1',
  ROUTINE: 'sail_coach_routine_v1',
  HISTORY: 'sail_coach_history_v1',
  CUSTOM_KEYWORDS: 'sail_coach_custom_kw_v1',
  FEED_CACHE: 'sail_coach_feed_cache_v1',
  AI_QUESTIONS: 'sail_coach_ai_questions_v1',
  SETTINGS: 'sail_coach_settings_v1',
  REVIEW_QUEUE: 'sail_coach_review_queue_v1',
  WEAKNESS_CAUSES: 'sail_coach_weakness_causes_v1',
  OFFICIAL_REPORTS: 'sail_coach_official_reports_v1',
};

const DURABLE_KEYS = [
  KEYS.PROFILE,
  KEYS.ROUTINE,
  KEYS.HISTORY,
  KEYS.CUSTOM_KEYWORDS,
  KEYS.AI_QUESTIONS,
  KEYS.SETTINGS,
  KEYS.REVIEW_QUEUE,
  KEYS.WEAKNESS_CAUSES,
  KEYS.OFFICIAL_REPORTS,
];
const DURABLE_KEY_SET = new Set(DURABLE_KEYS);

const memoryStore = new Map();

function getLocalStorageSafe() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.window && globalThis.window.localStorage) {
      return globalThis.window.localStorage;
    }
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function hasRawLocalStorageKey(key) {
  try {
    const ls = getLocalStorageSafe();
    return Boolean(ls && ls.getItem(key) !== null);
  } catch {
    return false;
  }
}

function rawGet(key) {
  try {
    const ls = getLocalStorageSafe();
    if (ls) {
      const val = ls.getItem(key);
      if (val !== null) {
        memoryStore.set(key, val);
        return val;
      }
    }
  } catch {
    // Fallback to in-memory store when WebView blocks localStorage
  }
  return memoryStore.has(key) ? memoryStore.get(key) : null;
}

function rawSet(key, value) {
  const str = String(value);
  memoryStore.set(key, str);
  try {
    const ls = getLocalStorageSafe();
    if (ls) {
      ls.setItem(key, str);
    }
  } catch {
    // Keep value in memoryStore so the app remains usable
  }
  if (DURABLE_KEY_SET.has(key)) {
    void idbPut(key, str);
  }
}

function rawRemove(key) {
  memoryStore.delete(key);
  try {
    const ls = getLocalStorageSafe();
    if (ls) {
      ls.removeItem(key);
    }
  } catch {
    // Ignore storage errors cleanly
  }
}

export function isStoragePersistent() {
  try {
    const ls = getLocalStorageSafe();
    if (!ls) return false;
    const probeKey = '__sail_storage_probe__';
    ls.setItem(probeKey, '1');
    ls.removeItem(probeKey);
    return true;
  } catch {
    return false;
  }
}

export function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadJSON(key, fallback) {
  try {
    const raw = rawGet(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key, value) {
  try {
    rawSet(key, JSON.stringify(value));
  } catch {
    // Ignore serialization or quota errors cleanly
  }
}

export const GEMINI_MODEL_OPTIONS = [
  {
    value: 'gemini-3.5-flash-lite',
    label: 'gemini-3.5-flash-lite (추천 · 가장 빠르고 안정적 · 무료 한도 넉넉)',
  },
  {
    value: 'gemini-3.6-flash',
    label: 'gemini-3.6-flash (정교한 문법·표현 교정 · 안정적)',
  },
  {
    value: 'gemini-4-hydrogen',
    label: 'gemini-4-hydrogen (최신 Gemini 4 · 정밀 리라이팅)',
  },
  {
    value: 'gemini-3.8-flash',
    label: 'gemini-3.8-flash (고성능 · 최근 응답 지연 가능)',
  },
];

export function normalizeGeminiModel(model) {
  const raw = typeof model === 'string' ? model.trim() : '';
  if (!raw) return 'gemini-3.5-flash-lite';
  if (raw === 'gemini-2.5-pro') return 'gemini-3.6-flash';
  if (/^gemini-(1|2)\./i.test(raw)) return 'gemini-3.5-flash-lite';
  if (GEMINI_MODEL_OPTIONS.some((opt) => opt.value === raw)) return raw;
  if (/^gemini-(3|4)/i.test(raw)) return raw;
  return 'gemini-3.5-flash-lite';
}

export const defaultProfile = {
  currentGrade: 'IH',
  targetGrade: 'AL',
  examDate: (() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  })(),
  streakDays: 1,
  lastActiveDate: getTodayKey(),
};

export const defaultSettings = {
  remoteFeedUrl:
    'https://raw.githubusercontent.com/Chan-Kim-test/sail-al-coach/main/public/content/feed.json',
  autoSyncOnLaunch: true,
  lastSyncedAt: null,
  geminiApiKey: '',
  geminiModel: 'gemini-3.5-flash-lite',
  ttsRate: 0.95,
  githubToken: '',
  githubGistId: '',
  cloudAutoBackup: true,
  lastCloudBackupAt: null,
  localDataUpdatedAt: 0,
};

export const DAILY_TASKS = [
  {
    id: 'warmup-filler',
    title: '시간 벌기 필러 3개 소리 내어 읽기',
    meta: '2분 · 침묵 방어 근육 깨우기',
    targetTab: 'guide',
  },
  {
    id: 'skeleton-drill',
    title: '비암기 4단 뼈대 연습 1문항 (STT 진단)',
    meta: '3분 · 키워드 3개만 보고 75 WPM 이상 말하기',
    targetTab: 'practice',
  },
  {
    id: 'tense-check',
    title: '과거 경험 / 비교 문제 1문항 시제 점검',
    meta: '3분 · 과거형(-ed) 끝음 또박또박 발음하기',
    targetTab: 'practice',
  },
  {
    id: 'mini-mock',
    title: '롤플레이 또는 실전 모의고사 1세트 도전',
    meta: '2분+ · 2분 타이머 실전 감각 유지',
    targetTab: 'mock',
  },
];

export const REVIEW_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const REVIEW_CAP = 5;

export const SAIL_CAUSES = [
  {
    key: 'tense',
    label: '시제·끝음(-ed)',
    tip: '과거 경험 문항은 went·saw·worked의 끝음을 평소보다 1.2배 또박또박 발음하고, 마지막 소감 문장만 현재 시제로 돌아오세요.',
  },
  {
    key: 'silence',
    label: '3초+ 침묵·막힘',
    tip: '단어가 안 떠올라도 입을 닫지 마세요. "Let me think for a second...", "Actually, what stands out to me is..." 필러로 침묵을 즉시 막으세요.',
  },
  {
    key: 'ideas',
    label: '키워드·소재 고갈',
    tip: '말하기 전 내 경험 키워드 3개(언제·무엇·느낌)만 메모하고, 어려운 단어 대신 쉬운 표현으로 풀어서 설명하세요.',
  },
  {
    key: 'structure',
    label: '연결어·문단 부족',
    tip: '결론 → 이유(First of all) → 내 경험(For instance) → 마무리(Overall) 4단 뼈대와 연결어 2개만 넣어도 AL 문단 구조가 완성됩니다.',
  },
  {
    key: 'intent',
    label: '질문 의도 놓침',
    tip: '질문 듣기 직후 "현재 묘사 / 과거 경험 / 비교·롤플레이" 중 무엇인지 1초만 확인하고 첫 문장에서 질문 키워드를 되받아 시작하세요.',
  },
];

export const SAIL_CAUSE_MAP = Object.fromEntries(SAIL_CAUSES.map((c) => [c.key, c]));

export function sanitizeHistoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return entry;
  const copy = { ...entry };
  delete copy.audioUrl;
  return copy;
}

export function loadProfile() {
  return { ...defaultProfile, ...loadJSON(KEYS.PROFILE, {}) };
}

export function saveProfile(profile) {
  saveJSON(KEYS.PROFILE, profile);
}

export function loadRoutineState() {
  const today = getTodayKey();
  const saved = loadJSON(KEYS.ROUTINE, { date: today, completed: [] });
  if (!saved || saved.date !== today || !Array.isArray(saved.completed)) {
    return { date: today, completed: [] };
  }
  return saved;
}

export function saveRoutineState(state) {
  saveJSON(KEYS.ROUTINE, state);
}

export function loadHistory() {
  const list = loadJSON(KEYS.HISTORY, []);
  return Array.isArray(list) ? list.map(sanitizeHistoryEntry) : [];
}

export function saveHistory(list) {
  const safe = Array.isArray(list) ? list.slice(0, 60).map(sanitizeHistoryEntry) : [];
  saveJSON(KEYS.HISTORY, safe);
  return safe;
}

export function appendHistory(entry) {
  const list = loadHistory();
  const next = [sanitizeHistoryEntry(entry), ...list].slice(0, 60);
  return saveHistory(next);
}

export function loadCustomKeywords() {
  const map = loadJSON(KEYS.CUSTOM_KEYWORDS, {});
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

export function saveCustomKeywords(map) {
  saveJSON(KEYS.CUSTOM_KEYWORDS, map || {});
}

export function loadSettings() {
  const saved = loadJSON(KEYS.SETTINGS, {});
  const merged = { ...defaultSettings, ...(saved && typeof saved === 'object' ? saved : {}) };
  if (!merged.remoteFeedUrl) {
    merged.remoteFeedUrl = defaultSettings.remoteFeedUrl;
  }
  merged.geminiModel = normalizeGeminiModel(merged.geminiModel);
  return merged;
}

export function saveSettings(settings) {
  const normalized = {
    ...defaultSettings,
    ...(settings || {}),
    geminiModel: normalizeGeminiModel(settings?.geminiModel),
  };
  saveJSON(KEYS.SETTINGS, normalized);
}

export function loadCachedFeed() {
  return loadJSON(KEYS.FEED_CACHE, null);
}

export function saveCachedFeed(feed) {
  saveJSON(KEYS.FEED_CACHE, feed);
}

export function loadAiQuestions() {
  const list = loadJSON(KEYS.AI_QUESTIONS, []);
  return Array.isArray(list) ? list : [];
}

export function saveAiQuestions(questions) {
  saveJSON(KEYS.AI_QUESTIONS, Array.isArray(questions) ? questions : []);
}

export function loadReviewQueue() {
  const map = loadJSON(KEYS.REVIEW_QUEUE, {});
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}

export function saveReviewQueue(map) {
  saveJSON(KEYS.REVIEW_QUEUE, map || {});
}

export function loadWeaknessCauses() {
  const map = loadJSON(KEYS.WEAKNESS_CAUSES, {});
  if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
  const clean = {};
  Object.entries(map).forEach(([qId, causeKey]) => {
    if (SAIL_CAUSE_MAP[causeKey]) {
      clean[qId] = causeKey;
    }
  });
  return clean;
}

export function saveWeaknessCauses(map) {
  saveJSON(KEYS.WEAKNESS_CAUSES, map || {});
}

export function getDueReviewIds(reviewQueue, now = Date.now()) {
  if (!reviewQueue || typeof reviewQueue !== 'object') return [];
  return Object.entries(reviewQueue)
    .filter(([, entry]) => {
      if (!entry || typeof entry !== 'object') return false;
      const addedAt = Number(entry.addedAt);
      if (!Number.isFinite(addedAt) || addedAt <= 0) return true;
      return now - addedAt >= REVIEW_INTERVAL_MS;
    })
    .sort(([, a], [, b]) => (Number(a?.addedAt) || 0) - (Number(b?.addedAt) || 0))
    .map(([id]) => id);
}

export function getUpcomingReviewCount(reviewQueue, now = Date.now()) {
  if (!reviewQueue || typeof reviewQueue !== 'object') return 0;
  return Object.values(reviewQueue).filter((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const addedAt = Number(entry.addedAt);
    return Number.isFinite(addedAt) && addedAt > 0 && now - addedAt < REVIEW_INTERVAL_MS;
  }).length;
}

export function suggestCauseFromAnalysis(analysis) {
  if (!analysis || typeof analysis !== 'object') return null;
  if ((analysis.longestSilenceSec || 0) >= 3.0 || (analysis.pauseCount || 0) >= 2) {
    return 'silence';
  }
  if ((analysis.scores?.tense ?? 100) < 75) {
    return 'tense';
  }
  if ((analysis.scores?.connectors ?? 100) < 75 || (analysis.scores?.paragraph ?? 100) < 75) {
    return 'structure';
  }
  if ((analysis.wordCount ?? 100) < 65) {
    return 'ideas';
  }
  return null;
}

export const OFFICIAL_ERROR_KEYS = [
  'tense',
  'svAgreement',
  'plurals',
  'prepositions',
  'articles',
];

export const OFFICIAL_ERROR_LABELS = {
  tense: 'Tense (시제)',
  svAgreement: 'S-V agreement (수 일치)',
  plurals: 'Plurals (복수형 -s)',
  prepositions: 'Prepositions (전치사)',
  articles: 'Articles (관사 a/the)',
};

function sortOfficialReports(list) {
  return [...list].sort((a, b) => {
    const dc = String(b.testDate || '').localeCompare(String(a.testDate || ''));
    if (dc !== 0) return dc;
    return (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0);
  });
}

export function sanitizeOfficialReport(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const today = getTodayKey();
  const rawDate = String(src.testDate || today).trim().slice(0, 10);
  const testDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : today;
  const toList = (arr) =>
    Array.isArray(arr)
      ? arr.filter(Boolean).map((s) => String(s).trim().slice(0, 240)).filter(Boolean).slice(0, 5)
      : [];

  return {
    id:
      typeof src.id === 'string' && src.id.trim()
        ? src.id.trim().slice(0, 64)
        : `rep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    testDate,
    testId: String(src.testId || '').trim().slice(0, 40),
    examType: src.examType === '실전시험' ? '실전시험' : '모의시험',
    grade: String(src.grade || 'IH').trim().toUpperCase().slice(0, 10) || 'IH',
    overallKo: String(src.overallKo || '').trim().slice(0, 600),
    strengths: toList(src.strengths),
    weaknesses: toList(src.weaknesses),
    competencies: {
      fluency: String(src.competencies?.fluency || '').trim().slice(0, 300),
      grammar: String(src.competencies?.grammar || '').trim().slice(0, 300),
      vocabulary: String(src.competencies?.vocabulary || '').trim().slice(0, 300),
      coherence: String(src.competencies?.coherence || '').trim().slice(0, 300),
    },
    errorFlags: {
      tense: Boolean(src.errorFlags?.tense),
      svAgreement: Boolean(src.errorFlags?.svAgreement),
      plurals: Boolean(src.errorFlags?.plurals),
      prepositions: Boolean(src.errorFlags?.prepositions),
      articles: Boolean(src.errorFlags?.articles),
    },
    errorDetails: {
      tense: String(src.errorDetails?.tense || '').trim().slice(0, 240),
      svAgreement: String(src.errorDetails?.svAgreement || '').trim().slice(0, 240),
      plurals: String(src.errorDetails?.plurals || '').trim().slice(0, 240),
      prepositions: String(src.errorDetails?.prepositions || '').trim().slice(0, 240),
      articles: String(src.errorDetails?.articles || '').trim().slice(0, 240),
    },
    memo: String(src.memo || '').trim().slice(0, 400),
    createdAt: Number.isFinite(Number(src.createdAt)) && Number(src.createdAt) > 0
      ? Number(src.createdAt)
      : Date.now(),
  };
}

export function loadOfficialReports() {
  const list = loadJSON(KEYS.OFFICIAL_REPORTS, []);
  if (!Array.isArray(list)) return [];
  return sortOfficialReports(
    list.filter((item) => item && typeof item === 'object').map(sanitizeOfficialReport)
  ).slice(0, 100);
}

export function saveOfficialReports(list) {
  const clean = sortOfficialReports(
    (Array.isArray(list) ? list : [])
      .filter((item) => item && typeof item === 'object')
      .map(sanitizeOfficialReport)
  ).slice(0, 100);
  saveJSON(KEYS.OFFICIAL_REPORTS, clean);
  return clean;
}

export function upsertOfficialReport(entry) {
  const cleanEntry = sanitizeOfficialReport(entry);
  const current = loadOfficialReports();
  const matchIdx = current.findIndex(
    (item) =>
      item.id === cleanEntry.id ||
      (cleanEntry.testId && item.testId && item.testId === cleanEntry.testId)
  );
  if (matchIdx >= 0) {
    const existing = current[matchIdx];
    const merged = {
      ...cleanEntry,
      id: existing.id,
      createdAt: existing.createdAt,
      memo: cleanEntry.memo || existing.memo || '',
    };
    const next = [...current];
    next[matchIdx] = merged;
    return saveOfficialReports(next);
  }
  return saveOfficialReports([cleanEntry, ...current]);
}

export function deleteOfficialReport(id) {
  const current = loadOfficialReports();
  const next = current.filter((item) => item.id !== id);
  return saveOfficialReports(next);
}

export function summarizeOfficialReportTrends(reports = []) {
  const sorted = sortOfficialReports(
    (Array.isArray(reports) ? reports : []).filter((r) => r && typeof r === 'object')
  );
  const total = sorted.length;
  const latest = total > 0 ? sorted[0] : null;
  const gradeHistory = [...sorted]
    .reverse()
    .slice(-10)
    .map((r) => ({
      id: r.id,
      testDate: r.testDate,
      grade: r.grade,
      examType: r.examType,
    }));

  const errorStats = OFFICIAL_ERROR_KEYS.map((key) => {
    const count = sorted.filter((r) => Boolean(r.errorFlags?.[key])).length;
    return {
      key,
      label: OFFICIAL_ERROR_LABELS[key],
      count,
      pct: total > 0 ? Math.round((count / total) * 100) : 0,
    };
  }).sort((a, b) => b.count - a.count);

  let coachingContext = '';
  if (latest) {
    const topErrors = errorStats
      .filter((e) => e.count > 0)
      .slice(0, 3)
      .map((e) => `${e.label} ${e.count}/${total}회`)
      .join(', ');
    const latestWeak = (latest.weaknesses || []).join(' / ').slice(0, 250);
    const parts = [
      `누적 공식 리포트 ${total}건 (최근 ${latest.testDate} · ${latest.examType} · 등급 ${latest.grade})`,
    ];
    if (topErrors) parts.push(`반복 지적 오류: ${topErrors}`);
    if (latestWeak) parts.push(`최근 약점: ${latestWeak}`);
    coachingContext = parts.join('\n');
  }

  return {
    total,
    latest,
    gradeHistory,
    errorStats,
    coachingContext,
  };
}

export const BACKUP_APP = 'sail-al-coach';
export const BACKUP_KIND = 'sail-record-backup';
export const BACKUP_FORMAT = 2;

export function buildBackupPayload(stateOverride = {}) {
  const profile = stateOverride.profile ?? loadProfile();
  const routine = stateOverride.routine ?? loadRoutineState();
  const history = (stateOverride.history ?? loadHistory()).slice(0, 60).map(sanitizeHistoryEntry);
  const customKeywords = stateOverride.customKeywords ?? loadCustomKeywords();
  const aiQuestions = stateOverride.aiQuestions ?? loadAiQuestions();
  const reviewQueue = stateOverride.reviewQueue ?? loadReviewQueue();
  const weaknessCauses = stateOverride.weaknessCauses ?? loadWeaknessCauses();
  const officialReports = (stateOverride.officialReports ?? loadOfficialReports())
    .slice(0, 100)
    .map(sanitizeOfficialReport);
  const settings = stateOverride.settings ?? loadSettings();

  const preferences = {
    remoteFeedUrl: settings.remoteFeedUrl || defaultSettings.remoteFeedUrl,
    autoSyncOnLaunch: settings.autoSyncOnLaunch !== false,
    geminiModel: normalizeGeminiModel(settings.geminiModel),
    ttsRate: Number(settings.ttsRate) || defaultSettings.ttsRate,
  };

  return {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    updatedAt: Number(settings.localDataUpdatedAt) || Date.now(),
    counts: {
      history: history.length,
      customKeywords: Object.keys(customKeywords || {}).length,
      aiQuestions: Array.isArray(aiQuestions) ? aiQuestions.length : 0,
      reviewQueue: Object.keys(reviewQueue || {}).length,
      weaknessCauses: Object.keys(weaknessCauses || {}).length,
      officialReports: officialReports.length,
      routineCompleted: Array.isArray(routine?.completed) ? routine.completed.length : 0,
    },
    data: {
      profile,
      routine,
      history,
      customKeywords,
      aiQuestions,
      reviewQueue,
      weaknessCauses,
      officialReports,
      preferences,
    },
  };
}

export function hasAnyUserRecords(stateOverride = {}) {
  const routine = stateOverride.routine ?? loadRoutineState();
  const history = stateOverride.history ?? loadHistory();
  const customKeywords = stateOverride.customKeywords ?? loadCustomKeywords();
  const aiQuestions = stateOverride.aiQuestions ?? loadAiQuestions();
  const reviewQueue = stateOverride.reviewQueue ?? loadReviewQueue();
  const weaknessCauses = stateOverride.weaknessCauses ?? loadWeaknessCauses();
  const officialReports = stateOverride.officialReports ?? loadOfficialReports();

  return (
    history.length > 0 ||
    Object.keys(customKeywords || {}).length > 0 ||
    (Array.isArray(aiQuestions) ? aiQuestions.length : 0) > 0 ||
    Object.keys(reviewQueue || {}).length > 0 ||
    Object.keys(weaknessCauses || {}).length > 0 ||
    (Array.isArray(officialReports) ? officialReports.length : 0) > 0 ||
    (Array.isArray(routine?.completed) ? routine.completed.length : 0) > 0
  );
}

export function validateBackupPayload(rawObj) {
  if (!rawObj || typeof rawObj !== 'object' || Array.isArray(rawObj)) {
    return { valid: false, error: '올바른 JSON 객체 형식의 백업 파일이 아닙니다.' };
  }

  if (rawObj.app && rawObj.app !== BACKUP_APP) {
    return {
      valid: false,
      error: '이 파일은 SAIL AL 코치 백업 파일이 아닙니다. sail-al-backup-날짜.json 파일을 선택해 주세요.',
    };
  }

  let src = null;
  let format = Number(rawObj.format) || 1;
  if (rawObj.data && typeof rawObj.data === 'object' && !Array.isArray(rawObj.data)) {
    src = rawObj.data;
    format = Number(rawObj.format) || 2;
  } else if (rawObj.profile || rawObj.aiQuestions || rawObj.history || rawObj.customKeywords) {
    // Support legacy v1 backup exported by v1.0.0
    src = {
      profile: rawObj.profile,
      aiQuestions: rawObj.aiQuestions,
      history: rawObj.history,
      customKeywords: rawObj.customKeywords,
      routine: rawObj.routine,
      reviewQueue: rawObj.reviewQueue,
      weaknessCauses: rawObj.weaknessCauses,
      preferences: rawObj.preferences,
    };
    format = 1;
  }

  if (!src) {
    return { valid: false, error: 'SAIL AL 코치 백업 데이터를 찾을 수 없습니다.' };
  }

  const rawProfile = src.profile && typeof src.profile === 'object' && !Array.isArray(src.profile)
    ? src.profile
    : {};
  const cleanProfile = {
    ...defaultProfile,
    currentGrade: typeof rawProfile.currentGrade === 'string' ? rawProfile.currentGrade : defaultProfile.currentGrade,
    targetGrade: typeof rawProfile.targetGrade === 'string' ? rawProfile.targetGrade : defaultProfile.targetGrade,
    examDate: typeof rawProfile.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawProfile.examDate)
      ? rawProfile.examDate
      : defaultProfile.examDate,
    streakDays: Number.isFinite(Number(rawProfile.streakDays)) ? Number(rawProfile.streakDays) : defaultProfile.streakDays,
    lastActiveDate: typeof rawProfile.lastActiveDate === 'string' ? rawProfile.lastActiveDate : defaultProfile.lastActiveDate,
  };

  const today = getTodayKey();
  const rawRoutine = src.routine && typeof src.routine === 'object' && !Array.isArray(src.routine)
    ? src.routine
    : null;
  const cleanRoutine = rawRoutine && rawRoutine.date === today && Array.isArray(rawRoutine.completed)
    ? {
        date: today,
        completed: rawRoutine.completed.filter((id) => typeof id === 'string'),
      }
    : { date: today, completed: [] };

  const cleanHistory = Array.isArray(src.history)
    ? src.history
        .filter((item) => item && typeof item === 'object' && !Array.isArray(item))
        .slice(0, 60)
        .map(sanitizeHistoryEntry)
    : [];

  const cleanKeywords = {};
  if (src.customKeywords && typeof src.customKeywords === 'object' && !Array.isArray(src.customKeywords)) {
    Object.entries(src.customKeywords).forEach(([k, v]) => {
      if (typeof k === 'string' && typeof v === 'string') {
        cleanKeywords[k] = v;
      }
    });
  }

  const cleanAiQuestions = Array.isArray(src.aiQuestions)
    ? src.aiQuestions.filter((q) => q && typeof q === 'object' && typeof q.id === 'string' && typeof q.prompt === 'string')
    : [];

  const cleanReviewQueue = {};
  if (src.reviewQueue && typeof src.reviewQueue === 'object' && !Array.isArray(src.reviewQueue)) {
    Object.entries(src.reviewQueue).forEach(([qId, entry]) => {
      if (typeof qId === 'string' && entry && typeof entry === 'object' && !Array.isArray(entry)) {
        cleanReviewQueue[qId] = {
          addedAt: Number.isFinite(Number(entry.addedAt)) ? Number(entry.addedAt) : Date.now(),
          lastGrade: typeof entry.lastGrade === 'string' ? entry.lastGrade : '',
          reason: typeof entry.reason === 'string' ? entry.reason : 'manual',
          attempts: Number.isFinite(Number(entry.attempts)) ? Number(entry.attempts) : 1,
        };
      }
    });
  }

  const cleanWeaknessCauses = {};
  if (src.weaknessCauses && typeof src.weaknessCauses === 'object' && !Array.isArray(src.weaknessCauses)) {
    Object.entries(src.weaknessCauses).forEach(([qId, causeKey]) => {
      if (typeof qId === 'string' && SAIL_CAUSE_MAP[causeKey]) {
        cleanWeaknessCauses[qId] = causeKey;
      }
    });
  }

  const rawPrefs = src.preferences && typeof src.preferences === 'object' && !Array.isArray(src.preferences)
    ? src.preferences
    : {};
  const cleanPreferences = {
    remoteFeedUrl:
      typeof rawPrefs.remoteFeedUrl === 'string' && rawPrefs.remoteFeedUrl.trim()
        ? rawPrefs.remoteFeedUrl.trim()
        : defaultSettings.remoteFeedUrl,
    autoSyncOnLaunch: rawPrefs.autoSyncOnLaunch !== false,
    geminiModel: normalizeGeminiModel(rawPrefs.geminiModel),
    ttsRate: [0.85, 0.95, 1.1].includes(Number(rawPrefs.ttsRate))
      ? Number(rawPrefs.ttsRate)
      : defaultSettings.ttsRate,
  };

  const cleanOfficialReports = Array.isArray(src.officialReports)
    ? sortOfficialReports(
        src.officialReports
          .filter((item) => item && typeof item === 'object')
          .map(sanitizeOfficialReport)
      ).slice(0, 100)
    : [];

  const data = {
    profile: cleanProfile,
    routine: cleanRoutine,
    history: cleanHistory,
    customKeywords: cleanKeywords,
    aiQuestions: cleanAiQuestions,
    reviewQueue: cleanReviewQueue,
    weaknessCauses: cleanWeaknessCauses,
    officialReports: cleanOfficialReports,
    preferences: cleanPreferences,
  };

  return {
    valid: true,
    data,
    meta: {
      format,
      exportedAt: typeof rawObj.exportedAt === 'string' ? rawObj.exportedAt : '',
      updatedAt: Number.isFinite(Number(rawObj.updatedAt)) ? Number(rawObj.updatedAt) : 0,
      counts: {
        history: cleanHistory.length,
        customKeywords: Object.keys(cleanKeywords).length,
        aiQuestions: cleanAiQuestions.length,
        reviewQueue: Object.keys(cleanReviewQueue).length,
        weaknessCauses: Object.keys(cleanWeaknessCauses).length,
        officialReports: cleanOfficialReports.length,
        routineCompleted: cleanRoutine.completed.length,
      },
    },
  };
}

export function applyBackupData(cleanData) {
  const currentSettings = loadSettings();
  const nextSettings = {
    ...currentSettings,
    remoteFeedUrl: cleanData.preferences?.remoteFeedUrl || currentSettings.remoteFeedUrl,
    autoSyncOnLaunch:
      cleanData.preferences?.autoSyncOnLaunch !== undefined
        ? cleanData.preferences.autoSyncOnLaunch
        : currentSettings.autoSyncOnLaunch,
    geminiModel: normalizeGeminiModel(cleanData.preferences?.geminiModel || currentSettings.geminiModel),
    ttsRate: cleanData.preferences?.ttsRate || currentSettings.ttsRate,
    // Strictly preserve local-only secrets & sync metadata
    geminiApiKey: currentSettings.geminiApiKey,
    githubToken: currentSettings.githubToken,
    githubGistId: currentSettings.githubGistId,
    cloudAutoBackup: currentSettings.cloudAutoBackup,
    lastCloudBackupAt: currentSettings.lastCloudBackupAt,
    lastSyncedAt: currentSettings.lastSyncedAt,
    localDataUpdatedAt: Date.now(),
  };

  saveProfile(cleanData.profile);
  saveRoutineState(cleanData.routine);
  const savedHistory = saveHistory(cleanData.history);
  saveCustomKeywords(cleanData.customKeywords);
  saveAiQuestions(cleanData.aiQuestions);
  saveReviewQueue(cleanData.reviewQueue);
  saveWeaknessCauses(cleanData.weaknessCauses);
  const savedOfficialReports = saveOfficialReports(cleanData.officialReports || []);
  saveSettings(nextSettings);

  return {
    profile: cleanData.profile,
    routine: cleanData.routine,
    history: savedHistory,
    customKeywords: cleanData.customKeywords,
    aiQuestions: cleanData.aiQuestions,
    reviewQueue: cleanData.reviewQueue,
    weaknessCauses: cleanData.weaknessCauses,
    officialReports: savedOfficialReports,
    settings: nextSettings,
  };
}

export function downloadJsonFile(filename, obj) {
  try {
    if (typeof Blob !== 'function' || typeof URL === 'undefined' || !URL.createObjectURL) {
      return false;
    }
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup error
      }
      if (a.parentNode) a.parentNode.removeChild(a);
    }, 5000);
    return true;
  } catch {
    return false;
  }
}

export async function hydrateMissingFromDurableStore(idbOverrides = {}) {
  const getAll = idbOverrides.getAll || idbGetAll;
  const put = idbOverrides.put || idbPut;

  let backed = {};
  try {
    backed = (await getAll(DURABLE_KEYS)) || {};
  } catch {
    return { restored: false };
  }

  const ls = getLocalStorageSafe();
  let restoredAny = false;

  for (const key of DURABLE_KEYS) {
    const existsLocally = hasRawLocalStorageKey(key);
    const idbVal = backed[key];

    if (!existsLocally && typeof idbVal === 'string' && idbVal.length > 0) {
      memoryStore.set(key, idbVal);
      if (ls) {
        try {
          ls.setItem(key, idbVal);
        } catch {
          // Keep in memoryStore
        }
      }
      restoredAny = true;
    } else if (existsLocally && idbVal === undefined && ls) {
      try {
        const cur = ls.getItem(key);
        if (typeof cur === 'string' && cur.length > 0) {
          await put(key, cur);
        }
      } catch {
        // Ignore seed error cleanly
      }
    }
  }

  if (!restoredAny) {
    return { restored: false };
  }

  return {
    restored: true,
    state: {
      profile: loadProfile(),
      routine: loadRoutineState(),
      history: loadHistory(),
      customKeywords: loadCustomKeywords(),
      aiQuestions: loadAiQuestions(),
      reviewQueue: loadReviewQueue(),
      weaknessCauses: loadWeaknessCauses(),
      officialReports: loadOfficialReports(),
      settings: loadSettings(),
    },
  };
}

export function calcDaysLeft(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
}

export { rawRemove, DURABLE_KEYS, KEYS };

