const KEYS = {
  PROFILE: 'sail_coach_profile_v1',
  ROUTINE: 'sail_coach_routine_v1',
  HISTORY: 'sail_coach_history_v1',
  CUSTOM_KEYWORDS: 'sail_coach_custom_kw_v1',
  FEED_CACHE: 'sail_coach_feed_cache_v1',
  AI_QUESTIONS: 'sail_coach_ai_questions_v1',
  SETTINGS: 'sail_coach_settings_v1',
};

export function getTodayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors cleanly
  }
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
  geminiModel: 'gemini-2.5-flash',
  ttsRate: 0.95,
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

export function loadProfile() {
  return { ...defaultProfile, ...loadJSON(KEYS.PROFILE, {}) };
}

export function saveProfile(profile) {
  saveJSON(KEYS.PROFILE, profile);
}

export function loadRoutineState() {
  const today = getTodayKey();
  const saved = loadJSON(KEYS.ROUTINE, { date: today, completed: [] });
  if (saved.date !== today) {
    return { date: today, completed: [] };
  }
  return saved;
}

export function saveRoutineState(state) {
  saveJSON(KEYS.ROUTINE, state);
}

export function loadHistory() {
  return loadJSON(KEYS.HISTORY, []);
}

export function appendHistory(entry) {
  const list = loadHistory();
  const next = [entry, ...list].slice(0, 60);
  saveJSON(KEYS.HISTORY, next);
  return next;
}

export function loadCustomKeywords() {
  return loadJSON(KEYS.CUSTOM_KEYWORDS, {});
}

export function saveCustomKeywords(map) {
  saveJSON(KEYS.CUSTOM_KEYWORDS, map);
}

export function loadSettings() {
  const saved = loadJSON(KEYS.SETTINGS, {});
  const merged = { ...defaultSettings, ...saved };
  if (!merged.remoteFeedUrl) {
    merged.remoteFeedUrl = defaultSettings.remoteFeedUrl;
  }
  return merged;
}

export function saveSettings(settings) {
  saveJSON(KEYS.SETTINGS, settings);
}

export function loadCachedFeed() {
  return loadJSON(KEYS.FEED_CACHE, null);
}

export function saveCachedFeed(feed) {
  saveJSON(KEYS.FEED_CACHE, feed);
}

export function loadAiQuestions() {
  return loadJSON(KEYS.AI_QUESTIONS, []);
}

export function saveAiQuestions(questions) {
  saveJSON(KEYS.AI_QUESTIONS, questions);
}

export function calcDaysLeft(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.ceil((target - today) / (1000 * 60 * 60 * 24));
}
