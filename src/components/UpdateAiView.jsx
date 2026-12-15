import React, { useState } from 'react';
import {
  CloudDownload,
  Download,
  Key,
  PlusCircle,
  RefreshCw,
  Settings,
  Smartphone,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { generateSailQuestionWithGemini } from '../utils/geminiService';

const GEN_CATEGORIES = [
  'SAIL 시사·업무',
  '일상 콤보',
  '업무 / 직장',
  '롤플레이',
  '돌발 주제',
];

export default function UpdateAiView({
  feed,
  profile,
  settings,
  aiQuestions,
  onUpdateProfile,
  onUpdateSettings,
  onSyncNow,
  isSyncing,
  onAddAiQuestion,
  onDeleteAiQuestion,
  onJumpToPractice,
  onToast,
}) {
  const [genCategory, setGenCategory] = useState('SAIL 시사·업무');
  const [genTopic, setGenTopic] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  const handleGenerate = async () => {
    if (!settings.geminiApiKey) {
      onToast?.('먼저 아래에 무료 Gemini API 키를 입력하고 저장해 주세요.');
      return;
    }
    setIsGenerating(true);
    try {
      const q = await generateSailQuestionWithGemini({
        category: genCategory,
        customTopic: genTopic,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      onAddAiQuestion(q);
      setGenTopic('');
      onToast?.(`새 SAIL 문제(${q.topic})가 연습 문제은행에 추가되었습니다!`);
    } catch (err) {
      onToast?.(err.message || 'AI 문제 생성에 실패했습니다.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      profile,
      aiQuestions,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sail-al-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onToast?.('학습 백업 파일을 저장했습니다.');
  };

  return (
    <div className="stack-md">
      <div>
        <h1 className="page-title">AI 코치 & 주기적 업데이트</h1>
        <p className="page-subtitle">
          앱을 다시 설치하지 않고도 최신 SAIL 문제·공략을 받아오고, Gemini AI로 새 문제와 AL 교정을 받을 수 있습니다.
        </p>
      </div>

      {/* 1. OTA Remote Feed Sync */}
      <section className="card">
        <div className="section-header">
          <h2 className="section-title">
            <CloudDownload size={17} color="#0F2942" />
            주기적 콘텐츠 자동 업데이트 (OTA 피드)
          </h2>
          <span className="tag tag-success">v{feed?.version || '1.0'}</span>
        </div>

        <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.55 }}>
          GitHub 저장소의 <code className="mono-num">feed.json</code> 주소만 연결해 두면, 매주 새 기출문제·공략법이 추가될 때 앱 실행 시 자동으로 반영됩니다.
        </p>

        <div className="stack-sm" style={{ marginTop: 12 }}>
          <div className="field-group">
            <label htmlFor="remote-feed-url" className="field-label">
              원격 피드 JSON URL (GitHub Raw 주소 등)
            </label>
            <input
              id="remote-feed-url"
              type="url"
              className="text-input"
              placeholder="https://raw.githubusercontent.com/아이디/저장소/main/public/content/feed.json"
              value={settings.remoteFeedUrl}
              onChange={(e) => onUpdateSettings({ remoteFeedUrl: e.target.value })}
            />
          </div>

          <div className="row-between" style={{ fontSize: 12.5 }}>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.autoSyncOnLaunch}
                onChange={(e) => onUpdateSettings({ autoSyncOnLaunch: e.target.checked })}
              />
              앱 실행 시 최신 공략 자동 확인
            </label>
            <span style={{ color: 'var(--text-muted)' }}>
              {settings.lastSyncedAt ? `최근 동기화: ${settings.lastSyncedAt}` : '기본 내장 피드 사용 중'}
            </span>
          </div>

          <button
            id="btn-sync-remote-feed"
            className="btn btn-primary btn-block"
            onClick={onSyncNow}
            disabled={isSyncing}
          >
            <RefreshCw size={15} />
            {isSyncing ? '최신 문제·공략 확인 중...' : '지금 최신 문제·공략 업데이트 확인'}
          </button>
        </div>

        {/* Changelog */}
        {Array.isArray(feed?.changelog) && feed.changelog.length > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--bg-navy)', marginBottom: 6 }}>
              최근 업데이트 내역 ({feed.changelog[0].date})
            </div>
            <div className="stack-sm" style={{ gap: 4 }}>
              {feed.changelog[0].highlights.map((h, i) => (
                <div key={i} style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  • {h}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 2. Gemini AI Key & Question Generator */}
      <section className="card">
        <div className="section-header">
          <h2 className="section-title">
            <Sparkles size={17} color="#D96831" />
            Gemini AI 연동 (AL 교정 & 신규 문제 생성)
          </h2>
          <span className={`tag ${settings.geminiApiKey ? 'tag-success' : 'tag-warning'}`}>
            {settings.geminiApiKey ? '연결됨' : '키 미입력'}
          </span>
        </div>

        <div className="stack-sm">
          <div className="field-group">
            <label htmlFor="gemini-api-key" className="field-label">
              <Key size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
              Google AI Studio Gemini API 키 (내 폰에만 저장됨)
            </label>
            <input
              id="gemini-api-key"
              type="password"
              className="text-input mono-num"
              placeholder="AIzaSy..."
              value={settings.geminiApiKey}
              onChange={(e) => onUpdateSettings({ geminiApiKey: e.target.value })}
            />
          </div>

          <div className="field-group">
            <label htmlFor="gemini-model" className="field-label">
              Gemini 모델
            </label>
            <select
              id="gemini-model"
              className="select-input"
              value={settings.geminiModel}
              onChange={(e) => onUpdateSettings({ geminiModel: e.target.value })}
            >
              <option value="gemini-2.5-flash">gemini-2.5-flash (빠르고 무료 티어 최적)</option>
              <option value="gemini-2.5-pro">gemini-2.5-pro (정밀 문법·표현 교정)</option>
            </select>
          </div>
        </div>

        <div className="divider" style={{ margin: '14px 0' }} />

        <div className="stack-sm">
          <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--bg-navy)' }}>
            새 SAIL 실전 문제 자동 생성
          </div>
          <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr', gap: 8 }}>
            <select
              aria-label="생성할 문제 카테고리"
              className="select-input"
              value={genCategory}
              onChange={(e) => setGenCategory(e.target.value)}
            >
              {GEN_CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <input
              type="text"
              className="text-input"
              placeholder="주제(선택: 반도체 출장 등)"
              value={genTopic}
              onChange={(e) => setGenTopic(e.target.value)}
            />
          </div>
          <button
            id="btn-generate-ai-q"
            className="btn btn-accent btn-block"
            onClick={handleGenerate}
            disabled={isGenerating}
          >
            <PlusCircle size={16} />
            {isGenerating ? '최신 SAIL 문제 생성 중...' : 'AI 신규 문제 + 키워드 3개 생성'}
          </button>
        </div>

        {aiQuestions.length > 0 && (
          <div style={{ marginTop: 14 }} className="stack-sm">
            <div className="row-between">
              <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--bg-navy)' }}>
                내가 생성한 AI 문제 ({aiQuestions.length}개)
              </span>
              <button className="btn btn-secondary btn-sm" onClick={onJumpToPractice}>
                연습하러 가기
              </button>
            </div>
            {aiQuestions.map((q) => (
              <div
                key={q.id}
                className="row-between"
                style={{
                  padding: '9px 11px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-subtle)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--bg-navy)' }}>
                    [{q.category}] {q.topic}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>{q.createdAt}</div>
                </div>
                <button
                  type="button"
                  className="icon-chip-btn"
                  aria-label="AI 문제 삭제"
                  onClick={() => onDeleteAiQuestion(q.id)}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Personal Exam Settings & Android Tip */}
      <section className="card">
        <div className="section-header">
          <h2 className="section-title">
            <Settings size={17} color="#0F2942" />
            시험 목표 & 음성 설정
          </h2>
        </div>
        <div className="stack-sm">
          <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div className="field-group">
              <label htmlFor="exam-date-input" className="field-label">목표 SAIL 시험일</label>
              <input
                id="exam-date-input"
                type="date"
                className="text-input"
                value={profile.examDate}
                onChange={(e) => onUpdateProfile({ examDate: e.target.value })}
              />
            </div>
            <div className="field-group">
              <label htmlFor="tts-rate-select" className="field-label">질문 읽기 속도</label>
              <select
                id="tts-rate-select"
                className="select-input"
                value={settings.ttsRate}
                onChange={(e) => onUpdateSettings({ ttsRate: Number(e.target.value) })}
              >
                <option value={0.85}>0.85x (천천히 또박또박)</option>
                <option value={0.95}>0.95x (실전 표준)</option>
                <option value={1.1}>1.10x (빠르게 도전)</option>
              </select>
            </div>
          </div>

          <button className="btn btn-outline btn-block" onClick={handleExportBackup}>
            <Download size={15} />
            내 학습 기록 · AI 문제 JSON 백업
          </button>
        </div>

        <div className="alert-box alert-info" style={{ marginTop: 12 }}>
          <div className="row" style={{ gap: 6, marginBottom: 4 }}>
            <Smartphone size={15} />
            <strong>안드로이드 설치 2가지 방법</strong>
          </div>
          1) <strong>APK 직접 설치:</strong> 빌드된 <code className="mono-num">app-debug.apk</code>를 안드로이드 폰에 복사해 설치합니다.
          <br />
          2) <strong>PWA 홈 화면 추가:</strong> Chrome에서 웹 주소 접속 후 메뉴(⋮) → <em>홈 화면에 추가</em>를 누르면 앱처럼 바로 실행됩니다.
        </div>
      </section>
    </div>
  );
}
