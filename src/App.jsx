import React, { useEffect, useMemo, useState } from 'react';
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
  calcDaysLeft,
  loadAiQuestions,
  loadCachedFeed,
  loadCustomKeywords,
  loadHistory,
  loadProfile,
  loadRoutineState,
  loadSettings,
  saveAiQuestions,
  saveCachedFeed,
  saveCustomKeywords,
  saveProfile,
  saveRoutineState,
  saveSettings,
} from './utils/storage';
import {
  fetchLocalFeed,
  fetchRemoteFeed,
  mergeFeedWithAiQuestions,
} from './utils/geminiService';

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
  const [baseFeed, setBaseFeed] = useState(() => loadCachedFeed());
  const [isSyncing, setIsSyncing] = useState(false);
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  // Initial load of local bundled feed + optional remote OTA auto-sync
  useEffect(() => {
    let mounted = true;
    (async () => {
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

      if (settings.autoSyncOnLaunch && settings.remoteFeedUrl) {
        try {
          const remote = await fetchRemoteFeed(settings.remoteFeedUrl);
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
    })();
    return () => {
      mounted = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
  };

  const handleUpdateProfile = (patch) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      saveProfile(next);
      return next;
    });
  };

  const handleUpdateSettings = (patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  };

  const handleSaveCustomKeyword = (questionId, text) => {
    setCustomKeywords((prev) => {
      const next = { ...prev, [questionId]: text };
      saveCustomKeywords(next);
      return next;
    });
  };

  const handleSaveResult = (entry) => {
    const next = appendHistory(entry);
    setHistory(next);
  };

  const handleAddAiQuestion = (q) => {
    setAiQuestions((prev) => {
      const next = [q, ...prev];
      saveAiQuestions(next);
      return next;
    });
  };

  const handleDeleteAiQuestion = (id) => {
    setAiQuestions((prev) => {
      const next = prev.filter((q) => q.id !== id);
      saveAiQuestions(next);
      return next;
    });
    showToast('AI 생성 문제를 삭제했습니다.');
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
            onToggleTask={handleToggleTask}
            onNavigate={setActiveTab}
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
            onSaveCustomKeyword={handleSaveCustomKeyword}
            onSaveResult={handleSaveResult}
            onToast={showToast}
          />
        )}

        {activeTab === 'mock' && (
          <MockExamView
            feed={feed}
            settings={settings}
            onSaveResult={handleSaveResult}
            onToast={showToast}
          />
        )}

        {activeTab === 'updates' && (
          <UpdateAiView
            feed={feed}
            profile={profile}
            settings={settings}
            aiQuestions={aiQuestions}
            onUpdateProfile={handleUpdateProfile}
            onUpdateSettings={handleUpdateSettings}
            onSyncNow={handleSyncNow}
            isSyncing={isSyncing}
            onAddAiQuestion={handleAddAiQuestion}
            onDeleteAiQuestion={handleDeleteAiQuestion}
            onJumpToPractice={() => setActiveTab('practice')}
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
