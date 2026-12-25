import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  ClipboardCheck,
  Home,
  Mic,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import HomeView from './components/HomeView';
import GuideView from './components/GuideView';
import PracticeView from './components/PracticeView';
import MockExamView from './components/MockExamView';
import UpdateAiView from './components/UpdateAiView';
import {
  appendHistory,
  applyBackupData,
  buildBackupPayload,
  calcDaysLeft,
  deleteOfficialReport,
  downloadJsonFile,
  getTodayKey,
  hasAnyUserRecords,
  hydrateMissingFromDurableStore,
  loadAiQuestions,
  loadCachedFeed,
  loadCustomKeywords,
  loadHistory,
  loadOfficialReports,
  loadProfile,
  loadReviewQueue,
  loadRoutineState,
  loadSettings,
  loadWeaknessCauses,
  saveAiQuestions,
  saveCachedFeed,
  saveCustomKeywords,
  saveProfile,
  saveReviewQueue,
  saveRoutineState,
  saveSettings,
  saveWeaknessCauses,
  summarizeOfficialReportTrends,
  upsertOfficialReport,
} from './utils/storage';
import { requestPersistentStorage } from './utils/durableStore';
import { installTTSUnlock, setTTSErrorHandler } from './utils/tts';
import {
  fetchLocalFeed,
  fetchRemoteFeed,
  mergeFeedWithAiQuestions,
} from './utils/geminiService';
import {
  downloadBackupFromGist,
  uploadBackupToGist,
} from './utils/cloudSync';

const NAV_ITEMS = [
  { id: 'home', label: '홈', Icon: Home },
  { id: 'guide', label: '가이드', Icon: BookOpen },
  { id: 'practice', label: '뼈대연습', Icon: Mic },
  { id: 'mock', label: '모의고사', Icon: ClipboardCheck },
  { id: 'updates', label: 'AI·업데이트', Icon: Sparkles },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('home');
  const [profile, setProfile] = useState(() => loadProfile());
  const [routine, setRoutine] = useState(() => loadRoutineState());
  const [history, setHistory] = useState(() => loadHistory());
  const [customKeywords, setCustomKeywords] = useState(() => loadCustomKeywords());
  const [settings, setSettings] = useState(() => loadSettings());
  const [aiQuestions, setAiQuestions] = useState(() => loadAiQuestions());
  const [reviewQueue, setReviewQueue] = useState(() => loadReviewQueue());
  const [weaknessCauses, setWeaknessCauses] = useState(() => loadWeaknessCauses());
  const [officialReports, setOfficialReports] = useState(() => loadOfficialReports());
  const [baseFeed, setBaseFeed] = useState(() => loadCachedFeed());
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState('');

  const officialWeaknessContext = useMemo(
    () => summarizeOfficialReportTrends(officialReports).coachingContext,
    [officialReports]
  );

  const [practiceFilter, setPracticeFilter] = useState({
    reviewMode: false,
    causeFilter: 'all',
    focusQuestionId: null,
  });

  const [cloudStatus, setCloudStatus] = useState('idle'); // 'idle' | 'syncing' | 'synced' | 'error'
  const [cloudError, setCloudError] = useState('');
  const [cloudNotice, setCloudNotice] = useState(null);
  const [recordMutationTick, setRecordMutationTick] = useState(0);
  const [storageGuard, setStorageGuard] = useState({ supported: false, persisted: false });

  const cloudTimerRef = useRef(null);
  const latestStateRef = useRef(null);

  useEffect(() => {
    latestStateRef.current = {
      profile,
      routine,
      history,
      customKeywords,
      aiQuestions,
      reviewQueue,
      weaknessCauses,
      officialReports,
      settings,
    };
  });

  const showToast = useCallback((msg) => {
    setToast(msg);
  }, []);

  // TTS: unlock speech on first tap (Android Chrome autoplay) and surface failures as toasts.
  useEffect(() => {
    setTTSErrorHandler(showToast);
    const handler = installTTSUnlock();
    return () => {
      setTTSErrorHandler(null);
      window.removeEventListener('pointerdown', handler, true);
      window.removeEventListener('keydown', handler, true);
    };
  }, [showToast]);

  useEffect(() => {
    if (!toast) return undefined;
    // Longer messages (e.g. TTS troubleshooting) stay visible longer.
    const t = setTimeout(() => setToast(''), Math.min(10000, 3400 + toast.length * 35));
    return () => clearTimeout(t);
  }, [toast]);

  const markLocalRecordMutated = useCallback(() => {
    const now = Date.now();
    setSettings((prev) => {
      const next = { ...prev, localDataUpdatedAt: now };
      saveSettings(next);
      return next;
    });
    setRecordMutationTick((t) => t + 1);
  }, []);

  const handleRequestPersistentStorage = useCallback(async () => {
    const res = await requestPersistentStorage();
    setStorageGuard(res);
    showToast(
      res.persisted
        ? '영구 저장소 보호가 활성화되었습니다! PWA 업데이트 시에도 키와 기록이 유지됩니다.'
        : '브라우저 정책상 자동 영구 보호가 보류되었습니다. Chrome 메뉴 → 홈 화면에 추가(PWA 설치) 후 사용하면 보호가 강화됩니다.'
    );
  }, [showToast]);

  // Initial load: persistent storage protection + self-healing IDB hydration + OTA/cloud check
  useEffect(() => {
    let mounted = true;
    (async () => {
      requestPersistentStorage().then((res) => {
        if (mounted) setStorageGuard(res);
      });

      let activeSettings = settings;
      try {
        const hydrated = await hydrateMissingFromDurableStore();
        if (hydrated?.restored && mounted && hydrated.state) {
          setProfile(hydrated.state.profile);
          setRoutine(hydrated.state.routine);
          setHistory(hydrated.state.history);
          setCustomKeywords(hydrated.state.customKeywords);
          setAiQuestions(hydrated.state.aiQuestions);
          setReviewQueue(hydrated.state.reviewQueue);
          setWeaknessCauses(hydrated.state.weaknessCauses);
          setOfficialReports(hydrated.state.officialReports || []);
          setSettings(hydrated.state.settings);
          activeSettings = hydrated.state.settings;
          showToast('기기 영구 백업(IndexedDB)에서 설정과 기록을 자동 복구했습니다.');
        }
      } catch {
        // Ignore hydration errors cleanly
      }

      try {
        const local = await fetchLocalFeed();
        if (mounted) {
          setBaseFeed((prev) => {
            if (!prev || (local.version && local.version >= (prev.version || ''))) {
              saveCachedFeed(local);
              return local;
            }
            return prev;
          });
        }
      } catch {
        // Fallback to cached feed
      }

      if (activeSettings.autoSyncOnLaunch && activeSettings.remoteFeedUrl) {
        try {
          const remote = await fetchRemoteFeed(activeSettings.remoteFeedUrl);
          if (mounted) {
            setBaseFeed(remote);
            saveCachedFeed(remote);
            const nowStr = new Date().toLocaleDateString('ko-KR');
            setSettings((prev) => {
              const next = { ...prev, lastSyncedAt: nowStr };
              saveSettings(next);
              return next;
            });
          }
        } catch {
          // Silently keep local/cached feed when offline
        }
      }

      if (activeSettings.githubToken && activeSettings.githubToken.trim()) {
        try {
          const remoteBackup = await downloadBackupFromGist({
            token: activeSettings.githubToken,
            gistId: activeSettings.githubGistId,
          });
          if (!mounted) return;
          if (remoteBackup.gistId && remoteBackup.gistId !== activeSettings.githubGistId) {
            setSettings((prev) => {
              const next = { ...prev, githubGistId: remoteBackup.gistId };
              saveSettings(next);
              return next;
            });
          }
          const cloudUpdatedMs =
            remoteBackup.validated?.meta?.updatedAt ||
            Date.parse(remoteBackup.updatedAt || '') ||
            0;
          const localUpdatedMs = Number(activeSettings.localDataUpdatedAt) || 0;
          const counts = remoteBackup.validated?.meta?.counts || {};
          const cloudHasData = Object.values(counts).some((n) => Number(n) > 0);
          if (cloudHasData && cloudUpdatedMs > localUpdatedMs + 5000) {
            setCloudNotice({
              updatedAt: remoteBackup.updatedAt || remoteBackup.validated?.meta?.exportedAt || '',
              counts,
              gistId: remoteBackup.gistId,
            });
          }
        } catch {
          // Ignore silent launch check errors (e.g. offline or no gist yet)
        }
      }
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Debounced GitHub Secret Gist auto-backup on record changes
  useEffect(() => {
    if (recordMutationTick <= 0) return undefined;
    const currentSettings = latestStateRef.current?.settings;
    if (!currentSettings?.githubToken?.trim() || !currentSettings?.cloudAutoBackup) {
      return undefined;
    }

    if (cloudTimerRef.current) {
      clearTimeout(cloudTimerRef.current);
    }

    cloudTimerRef.current = setTimeout(async () => {
      cloudTimerRef.current = null;
      const snap = latestStateRef.current;
      if (!snap?.settings?.githubToken?.trim() || !snap?.settings?.cloudAutoBackup) return;
      setCloudStatus('syncing');
      setCloudError('');
      try {
        const payload = buildBackupPayload(snap);
        const res = await uploadBackupToGist({
          token: snap.settings.githubToken,
          gistId: snap.settings.githubGistId,
          payload,
        });
        const stamp = new Date().toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit',
        });
        setSettings((prev) => {
          const next = {
            ...prev,
            githubGistId: res.gistId || prev.githubGistId,
            lastCloudBackupAt: stamp,
          };
          saveSettings(next);
          return next;
        });
        setCloudStatus('synced');
        setCloudNotice(null);
      } catch (err) {
        setCloudStatus('error');
        setCloudError(err.message || '자동 클라우드 백업에 실패했습니다.');
      }
    }, 3500);

    return () => {
      if (cloudTimerRef.current) {
        clearTimeout(cloudTimerRef.current);
      }
    };
  }, [recordMutationTick]);

  const feed = useMemo(
    () => mergeFeedWithAiQuestions(baseFeed, aiQuestions),
    [baseFeed, aiQuestions]
  );

  const handleToggleTask = (taskId) => {
    setRoutine((prev) => {
      const exists = prev.completed.includes(taskId);
      const completed = exists
        ? prev.completed.filter((id) => id !== taskId)
        : [...prev.completed, taskId];
      const next = { ...prev, completed };
      saveRoutineState(next);
      return next;
    });
    markLocalRecordMutated();
  };

  const handleUpdateProfile = (patch) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      saveProfile(next);
      return next;
    });
    markLocalRecordMutated();
  };

  const handleUpdateSettings = (patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (
        patch.githubToken !== undefined &&
        patch.githubToken.trim() !== (prev.githubToken || '').trim() &&
        patch.githubGistId === undefined
      ) {
        next.githubGistId = '';
      }
      saveSettings(next);
      return next;
    });
  };

  const handleSaveCustomKeyword = (questionId, text) => {
    const prevText = latestStateRef.current?.customKeywords?.[questionId] || '';
    if (prevText === text) return;
    setCustomKeywords((prev) => {
      if ((prev[questionId] || '') === text) return prev;
      const next = { ...prev };
      if (text.trim()) {
        next[questionId] = text;
      } else {
        delete next[questionId];
      }
      saveCustomKeywords(next);
      return next;
    });
    markLocalRecordMutated();
  };

  const handleSaveCustomKeywordsBatch = (entriesMap) => {
    if (!entriesMap || typeof entriesMap !== 'object') return;
    const cleanEntries = {};
    Object.entries(entriesMap).forEach(([qId, text]) => {
      if (typeof qId === 'string' && typeof text === 'string' && text.trim()) {
        cleanEntries[qId] = text.trim();
      }
    });
    if (Object.keys(cleanEntries).length === 0) return;
    setCustomKeywords((prev) => {
      const next = { ...prev, ...cleanEntries };
      saveCustomKeywords(next);
      return next;
    });
    markLocalRecordMutated();
  };

  const handleUpsertOfficialReport = (entry) => {
    const next = upsertOfficialReport(entry);
    setOfficialReports(next);
    markLocalRecordMutated();
  };

  const handleDeleteOfficialReport = (id) => {
    const next = deleteOfficialReport(id);
    setOfficialReports(next);
    markLocalRecordMutated();
  };

  const handleSaveResult = (entry) => {
    const nextHistory = appendHistory(entry);
    setHistory(nextHistory);

    if (entry?.questionId) {
      setReviewQueue((prev) => {
        const nextQ = { ...prev };
        if (entry.estimatedGrade === 'AL') {
          if (nextQ[entry.questionId]) {
            delete nextQ[entry.questionId];
            saveReviewQueue(nextQ);
            showToast('AL 달성! 24시간 복습 큐에서 졸업했습니다.');
            return nextQ;
          }
          return prev;
        }
        nextQ[entry.questionId] = {
          addedAt: Date.now(),
          lastGrade: entry.estimatedGrade || '',
          reason: 'auto',
          attempts: (prev[entry.questionId]?.attempts || 0) + 1,
        };
        saveReviewQueue(nextQ);
        return nextQ;
      });
    }

    markLocalRecordMutated();
  };

  const handleToggleReviewItem = (questionId, topic) => {
    if (!questionId) return;
    setReviewQueue((prev) => {
      const nextQ = { ...prev };
      if (nextQ[questionId]) {
        delete nextQ[questionId];
        saveReviewQueue(nextQ);
        showToast(`"${topic || '문항'}"을(를) 24시간 복습 큐에서 제외했습니다.`);
      } else {
        nextQ[questionId] = {
          addedAt: Date.now(),
          lastGrade: '',
          reason: 'manual',
          attempts: 0,
        };
        saveReviewQueue(nextQ);
        showToast(`"${topic || '문항'}"을(를) 24시간 복습 큐에 추가했습니다.`);
      }
      return nextQ;
    });
    markLocalRecordMutated();
  };

  const handleSetWeaknessCause = (questionId, causeKey) => {
    if (!questionId) return;
    setWeaknessCauses((prev) => {
      const next = { ...prev };
      if (!causeKey || next[questionId] === causeKey) {
        delete next[questionId];
      } else {
        next[questionId] = causeKey;
      }
      saveWeaknessCauses(next);
      return next;
    });
    markLocalRecordMutated();
  };

  const handleAddAiQuestion = (q) => {
    setAiQuestions((prev) => {
      const next = [q, ...prev];
      saveAiQuestions(next);
      return next;
    });
    markLocalRecordMutated();
  };

  const handleDeleteAiQuestion = (id) => {
    setAiQuestions((prev) => {
      const next = prev.filter((q) => q.id !== id);
      saveAiQuestions(next);
      return next;
    });
    markLocalRecordMutated();
    showToast('AI 생성 문제를 삭제했습니다.');
  };

  const handleStartReviewMode = () => {
    setPracticeFilter({
      reviewMode: true,
      causeFilter: 'all',
      focusQuestionId: null,
    });
    setActiveTab('practice');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCauseFilter = (causeKey) => {
    setPracticeFilter({
      reviewMode: false,
      causeFilter: causeKey || 'all',
      focusQuestionId: null,
    });
    setActiveTab('practice');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleCloudBackupNow = async () => {
    if (cloudTimerRef.current) {
      clearTimeout(cloudTimerRef.current);
      cloudTimerRef.current = null;
    }
    const snap = latestStateRef.current;
    if (!snap?.settings?.githubToken?.trim()) {
      showToast('먼저 GitHub Gist 토큰을 입력해 주세요.');
      return;
    }
    setCloudStatus('syncing');
    setCloudError('');
    try {
      const payload = buildBackupPayload(snap);
      const res = await uploadBackupToGist({
        token: snap.settings.githubToken,
        gistId: snap.settings.githubGistId,
        payload,
      });
      const stamp = new Date().toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      setSettings((prev) => {
        const next = {
          ...prev,
          githubGistId: res.gistId || prev.githubGistId,
          lastCloudBackupAt: stamp,
          localDataUpdatedAt: payload.updatedAt,
        };
        saveSettings(next);
        return next;
      });
      setCloudStatus('synced');
      setCloudNotice(null);
      showToast('GitHub 비공개 Gist에 백업을 완료했습니다!');
    } catch (err) {
      const msg = err.message || '클라우드 백업에 실패했습니다.';
      setCloudStatus('error');
      setCloudError(msg);
      showToast(msg);
    }
  };

  const handleCloudFetchForRestore = async () => {
    const snap = latestStateRef.current;
    if (!snap?.settings?.githubToken?.trim()) {
      const msg = '먼저 GitHub Gist 토큰을 입력해 주세요.';
      showToast(msg);
      throw new Error(msg);
    }
    setCloudStatus('syncing');
    setCloudError('');
    try {
      const res = await downloadBackupFromGist({
        token: snap.settings.githubToken,
        gistId: snap.settings.githubGistId,
      });
      if (res.gistId && res.gistId !== snap.settings.githubGistId) {
        setSettings((prev) => {
          const next = { ...prev, githubGistId: res.gistId };
          saveSettings(next);
          return next;
        });
      }
      setCloudStatus('synced');
      return res;
    } catch (err) {
      const msg = err.message || '클라우드 백업 불러오기에 실패했습니다.';
      setCloudStatus('error');
      setCloudError(msg);
      showToast(msg);
      throw err;
    }
  };

  const handleApplyRestore = (cleanData, { createSafetyBackup = true } = {}) => {
    if (cloudTimerRef.current) {
      clearTimeout(cloudTimerRef.current);
      cloudTimerRef.current = null;
    }

    const snap = latestStateRef.current;
    let safetySaved = false;
    if (createSafetyBackup && hasAnyUserRecords(snap)) {
      const safetyPayload = buildBackupPayload(snap);
      safetySaved = downloadJsonFile(
        `sail-al-safety-backup-${getTodayKey()}.json`,
        safetyPayload
      );
    }

    const applied = applyBackupData(cleanData);
    setProfile(applied.profile);
    setRoutine(applied.routine);
    setHistory(applied.history);
    setCustomKeywords(applied.customKeywords);
    setAiQuestions(applied.aiQuestions);
    setReviewQueue(applied.reviewQueue);
    setWeaknessCauses(applied.weaknessCauses);
    setOfficialReports(applied.officialReports || []);
    setSettings(applied.settings);
    setCloudNotice(null);
    setCloudError('');

    showToast(
      safetySaved
        ? '기존 기록 안전 백업 후 복원을 완료했습니다!'
        : '백업 기록을 복원했습니다!'
    );
  };

  const handleSyncNow = async () => {
    setIsSyncing(true);
    try {
      const data = settings.remoteFeedUrl
        ? await fetchRemoteFeed(settings.remoteFeedUrl)
        : await fetchLocalFeed();
      setBaseFeed(data);
      saveCachedFeed(data);
      const nowStr = new Date().toLocaleTimeString('ko-KR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      handleUpdateSettings({ lastSyncedAt: nowStr });
      showToast(
        settings.remoteFeedUrl
          ? `원격 피드 v${data.version} 동기화 완료! (총 ${data.questions.length}문항)`
          : `최신 내장 피드 v${data.version} 확인 완료! 원격 URL을 설정하면 자동 업데이트됩니다.`
      );
    } catch (err) {
      showToast(err.message || '업데이트 확인에 실패했습니다.');
    } finally {
      setIsSyncing(false);
    }
  };

  const daysLeft = calcDaysLeft(profile.examDate);

  return (
    <div className="app-shell">
      {/* Top App Bar */}
      <header className="top-bar">
        <div className="brand-group" onClick={() => setActiveTab('home')} style={{ cursor: 'pointer' }}>
          <img src="./icons/icon-192.png" alt="SAIL AL 코치 로고" className="brand-logo" />
          <div>
            <div className="brand-title">SAIL AL 코치</div>
            <div className="brand-sub">비암기 · 느린 화자 전용</div>
          </div>
        </div>
        <div className="top-actions">
          <button
            type="button"
            className="dday-pill"
            onClick={() => setActiveTab('updates')}
            title="시험일 변경"
          >
            {daysLeft !== null && daysLeft >= 0 ? `D-${daysLeft}` : 'AL 목표'}
          </button>
          <button
            type="button"
            className="icon-chip-btn"
            aria-label="콘텐츠 업데이트 확인"
            onClick={handleSyncNow}
            disabled={isSyncing}
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </header>

      {/* Active View */}
      <main className="main-content">
        {activeTab === 'home' && (
          <HomeView
            profile={profile}
            routine={routine}
            history={history}
            feed={feed}
            reviewQueue={reviewQueue}
            weaknessCauses={weaknessCauses}
            cloudNotice={cloudNotice}
            onToggleTask={handleToggleTask}
            onNavigate={setActiveTab}
            onStartReviewMode={handleStartReviewMode}
            onOpenCauseFilter={handleOpenCauseFilter}
            onSyncNow={handleSyncNow}
            isSyncing={isSyncing}
          />
        )}

        {activeTab === 'guide' && (
          <GuideView
            feed={feed}
            ttsRate={settings.ttsRate}
            onStartPractice={() => setActiveTab('practice')}
          />
        )}

        {activeTab === 'practice' && (
          <PracticeView
            feed={feed}
            settings={settings}
            customKeywords={customKeywords}
            reviewQueue={reviewQueue}
            weaknessCauses={weaknessCauses}
            officialWeaknessContext={officialWeaknessContext}
            practiceFilter={practiceFilter}
            onChangePracticeFilter={setPracticeFilter}
            onToggleReviewItem={handleToggleReviewItem}
            onSetWeaknessCause={handleSetWeaknessCause}
            onSaveCustomKeyword={handleSaveCustomKeyword}
            onSaveCustomKeywordsBatch={handleSaveCustomKeywordsBatch}
            onSaveResult={handleSaveResult}
            onToast={showToast}
          />
        )}

        {activeTab === 'mock' && (
          <MockExamView
            feed={feed}
            settings={settings}
            customKeywords={customKeywords}
            weaknessCauses={weaknessCauses}
            officialReports={officialReports}
            officialWeaknessContext={officialWeaknessContext}
            onUpsertOfficialReport={handleUpsertOfficialReport}
            onDeleteOfficialReport={handleDeleteOfficialReport}
            onSetWeaknessCause={handleSetWeaknessCause}
            onSaveResult={handleSaveResult}
            onToast={showToast}
          />
        )}

        {activeTab === 'updates' && (
          <UpdateAiView
            feed={feed}
            profile={profile}
            routine={routine}
            history={history}
            customKeywords={customKeywords}
            settings={settings}
            aiQuestions={aiQuestions}
            reviewQueue={reviewQueue}
            weaknessCauses={weaknessCauses}
            officialReports={officialReports}
            cloudStatus={cloudStatus}
            cloudError={cloudError}
            cloudNotice={cloudNotice}
            storageGuard={storageGuard}
            onRequestPersistentStorage={handleRequestPersistentStorage}
            onUpdateProfile={handleUpdateProfile}
            onUpdateSettings={handleUpdateSettings}
            onSyncNow={handleSyncNow}
            isSyncing={isSyncing}
            onAddAiQuestion={handleAddAiQuestion}
            onDeleteAiQuestion={handleDeleteAiQuestion}
            onJumpToPractice={() => setActiveTab('practice')}
            onCloudBackupNow={handleCloudBackupNow}
            onCloudFetchForRestore={handleCloudFetchForRestore}
            onApplyRestore={handleApplyRestore}
            onToast={showToast}
          />
        )}
      </main>

      {/* Toast Notification */}
      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {/* Android Bottom Navigation */}
      <nav className="bottom-nav" aria-label="메인 내비게이션">
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              id={`nav-${id}`}
              type="button"
              className={`nav-item ${active ? 'active' : ''}`}
              aria-current={active ? 'page' : undefined}
              onClick={() => {
                setActiveTab(id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
            >
              <span className="nav-pill">
                <Icon size={19} strokeWidth={active ? 2.4 : 2} />
              </span>
              <span>{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
