import React, { useRef, useState } from 'react';
import {
  Cloud,
  CloudDownload,
  CloudUpload,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Key,
  PlusCircle,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { generateSailQuestionWithGemini, testGeminiConnection } from '../utils/geminiService';
import { GIST_TOKEN_CREATE_URL } from '../utils/cloudSync';
import { getTTSDiagnostics, speakEnglish, TTS_HELP_MESSAGE } from '../utils/tts';
import {
  GEMINI_MODEL_OPTIONS,
  buildBackupPayload,
  downloadJsonFile,
  getTodayKey,
  hasAnyUserRecords,
  isStoragePersistent,
  validateBackupPayload,
} from '../utils/storage';

const GEN_CATEGORIES = [
  'SAIL 시사·업무',
  '일상 콤보',
  '업무 / 직장',
  '롤플레이',
  '돌발 주제',
];

function formatBackupTimestamp(isoOrDate) {
  if (!isoOrDate) return '';
  const t = Date.parse(isoOrDate);
  if (!Number.isFinite(t)) return String(isoOrDate);
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function formatKeyFingerprint(val) {
  const clean = (val || '').trim();
  if (!clean) return '';
  return `${clean.slice(0, 4)}… (${clean.length}자)`;
}

export default function UpdateAiView({
  feed,
  profile,
  routine,
  history,
  customKeywords,
  settings,
  aiQuestions,
  reviewQueue,
  weaknessCauses,
  officialReports = [],
  cloudStatus = 'idle',
  cloudError = '',
  cloudNotice = null,
  storageGuard = { supported: false, persisted: false },
  onRequestPersistentStorage,
  onUpdateProfile,
  onUpdateSettings,
  onSyncNow,
  isSyncing,
  onAddAiQuestion,
  onDeleteAiQuestion,
  onJumpToPractice,
  onCloudBackupNow,
  onCloudFetchForRestore,
  onApplyRestore,
  onToast,
}) {
  const [genCategory, setGenCategory] = useState('SAIL 시사·업무');
  const [genTopic, setGenTopic] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [ttsDiag, setTtsDiag] = useState(null);
  const [ttsTesting, setTtsTesting] = useState(false);

  const handleTtsTest = () => {
    setTtsTesting(true);
    setTtsDiag(null);
    // speak inside the tap gesture; diagnostics load in parallel
    speakEnglish('Hello! This is your SAIL AL coach. If you can hear me, listening works.', {
      rate: settings?.ttsRate || 0.95,
      onStart: () => setTtsDiag((d) => ({ ...(d || {}), heard: true })),
      onEnd: () => setTtsTesting(false),
      onError: () => setTtsDiag((d) => ({ ...(d || {}), failed: true })),
    });
    getTTSDiagnostics().then((info) => setTtsDiag((d) => ({ ...(d || {}), ...info })));
  };
  const [genError, setGenError] = useState('');
  const [isTestingGemini, setIsTestingGemini] = useState(false);
  const [geminiTestStatus, setGeminiTestStatus] = useState(null);
  const [pendingRestore, setPendingRestore] = useState(null);
  const [isCloudBusy, setIsCloudBusy] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showGithubToken, setShowGithubToken] = useState(false);
  const fileInputRef = useRef(null);

  const storagePersistent = isStoragePersistent();

  const handleTestGemini = async () => {
    if (!settings.geminiApiKey?.trim()) {
      setGeminiTestStatus({
        ok: false,
        message: '먼저 위에 무료 Gemini API 키를 입력해 주세요.',
      });
      return;
    }
    setIsTestingGemini(true);
    setGeminiTestStatus(null);
    try {
      const res = await testGeminiConnection({
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      setGeminiTestStatus({
        ok: true,
        message: `✓ ${res.model} 연결 성공! (${(res.latencyMs / 1000).toFixed(1)}초)`,
      });
    } catch (err) {
      setGeminiTestStatus({
        ok: false,
        message: err?.message || '모델 연결 테스트에 실패했습니다.',
      });
    } finally {
      setIsTestingGemini(false);
    }
  };

  const handleGenerate = async () => {
    if (!settings.geminiApiKey?.trim()) {
      const msg = '먼저 위에 무료 Gemini API 키를 입력하고 저장해 주세요.';
      setGenError(msg);
      onToast?.(msg);
      return;
    }
    setIsGenerating(true);
    setGenError('');
    try {
      const q = await generateSailQuestionWithGemini({
        category: genCategory,
        customTopic: genTopic,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      onAddAiQuestion(q);
      setGenTopic('');
      onToast?.(
        q._fallbackFrom
          ? `${q._fallbackFrom} 한도/지연으로 ${q._usedModel}로 자동 전환해 새 문제(${q.topic})를 추가했습니다!`
          : `새 SAIL 문제(${q.topic})가 연습 문제은행에 추가되었습니다! (${q._usedModel})`
      );
    } catch (err) {
      const msg = err?.message || 'AI 문제 생성에 실패했습니다.';
      setGenError(msg);
      onToast?.(msg);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleExportBackup = () => {
    const stateSnap = {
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
    if (!hasAnyUserRecords(stateSnap)) {
      onToast?.('아직 저장된 학습 기록이 없어요. 연습이나 키워드 메모 후 백업해 주세요.');
      return;
    }
    const payload = buildBackupPayload(stateSnap);
    const filename = `sail-al-backup-${getTodayKey()}.json`;
    const ok = downloadJsonFile(filename, payload);
    if (ok) {
      onToast?.(
        `전체 기록 백업 저장! (녹음 ${payload.counts.history}회 · 키워드 ${payload.counts.customKeywords}개 · 공식 리포트 ${payload.counts.officialReports}건)`
      );
    } else {
      onToast?.('현재 화면에서 파일 다운로드를 시작하지 못했습니다. 클라우드 백업을 이용해 주세요.');
    }
  };

  const handlePickRestoreFile = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch {
        onToast?.('JSON 형식을 읽을 수 없습니다. 올바른 백업 파일을 선택해 주세요.');
        return;
      }
      const res = validateBackupPayload(parsed);
      if (!res.valid) {
        onToast?.(res.error);
        return;
      }
      setPendingRestore({
        sourceLabel: file.name,
        isCloud: false,
        exportedAt: res.meta.exportedAt,
        counts: res.meta.counts,
        data: res.data,
      });
    } catch {
      onToast?.('백업 파일을 읽는 중 오류가 발생했습니다.');
    }
  };

  const handleFetchCloudRestore = async () => {
    if (!onCloudFetchForRestore) return;
    setIsCloudBusy(true);
    try {
      const res = await onCloudFetchForRestore();
      const v = res.validated;
      setPendingRestore({
        sourceLabel: 'GitHub 비공개 Gist 클라우드 백업',
        isCloud: true,
        exportedAt: res.updatedAt || v.meta.exportedAt,
        counts: v.meta.counts,
        data: v.data,
      });
    } catch {
      // Error toast is already handled by App
    } finally {
      setIsCloudBusy(false);
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore?.data) return;
    onApplyRestore?.(pendingRestore.data, { createSafetyBackup: true });
    setPendingRestore(null);
  };

  const cloudBadge = (() => {
    if (!settings.githubToken?.trim()) return { text: '미연결', cls: 'tag-warning' };
    if (cloudStatus === 'syncing' || isCloudBusy) return { text: '동기화 중...', cls: 'tag-navy' };
    if (cloudStatus === 'error') return { text: '오류', cls: 'tag-danger' };
    if (settings.lastCloudBackupAt || cloudStatus === 'synced') {
      return { text: `백업됨 ${settings.lastCloudBackupAt || ''}`.trim(), cls: 'tag-success' };
    }
    return { text: '연결됨', cls: 'tag-success' };
  })();

  return (
    <div className="stack-md">
      <div>
        <h1 className="page-title">AI 코치 & 주기적 업데이트</h1>
        <p className="page-subtitle">
          앱을 다시 설치하지 않고도 최신 SAIL 문제·공략을 받아오고, Gemini AI 교정 및 클라우드 백업을 설정할 수 있습니다.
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
            <div className="input-with-action">
              <input
                id="gemini-api-key"
                name="sail-gemini-api-key-field"
                type={showGeminiKey ? 'text' : 'password'}
                className="text-input mono-num"
                placeholder="AIzaSy..."
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                value={settings.geminiApiKey}
                onChange={(e) => {
                  onUpdateSettings({ geminiApiKey: e.target.value });
                  setGeminiTestStatus(null);
                }}
                onBlur={(e) => {
                  const trimmed = e.target.value.trim();
                  if (trimmed !== settings.geminiApiKey) {
                    onUpdateSettings({ geminiApiKey: trimmed });
                  }
                }}
              />
              <button
                type="button"
                className="icon-chip-btn"
                aria-label="Gemini API 키 표시 전환"
                onClick={() => setShowGeminiKey((v) => !v)}
              >
                {showGeminiKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            {settings.geminiApiKey?.trim() && (
              <div className="saved-key-hint">
                ✓ 기기 로컬 + IndexedDB 자동 저장됨 ({formatKeyFingerprint(settings.geminiApiKey)})
              </div>
            )}
          </div>

          <div className="field-group">
            <label htmlFor="gemini-model" className="field-label">
              Gemini 모델
            </label>
            <select
              id="gemini-model"
              className="select-input"
              value={settings.geminiModel}
              onChange={(e) => {
                onUpdateSettings({ geminiModel: e.target.value });
                setGeminiTestStatus(null);
              }}
            >
              {GEMINI_MODEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              id="btn-test-gemini"
              type="button"
              className="btn btn-outline btn-sm"
              style={{ marginTop: 6, width: '100%' }}
              onClick={handleTestGemini}
              disabled={isTestingGemini}
            >
              <RefreshCw size={14} />
              {isTestingGemini ? '선택 모델 연결 확인 중...' : '선택 모델 연결 테스트'}
            </button>
            {geminiTestStatus && (
              <div
                className={`alert-box ${geminiTestStatus.ok ? 'alert-success' : 'alert-danger'}`}
                style={{ fontSize: 12, marginTop: 6 }}
              >
                <div>{geminiTestStatus.message}</div>
                {!geminiTestStatus.ok && settings.geminiModel !== 'gemini-3.5-flash-lite' && (
                  <button
                    id="btn-switch-fast-model"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ marginTop: 8, width: '100%' }}
                    onClick={() => {
                      onUpdateSettings({ geminiModel: 'gemini-3.5-flash-lite' });
                      setGeminiTestStatus(null);
                      onToast?.(
                        '가장 빠른 모델(gemini-3.5-flash-lite)로 전환했습니다. 다시 연결 테스트를 눌러 보세요!'
                      );
                    }}
                  >
                    가장 빠른 모델(gemini-3.5-flash-lite)로 바로 전환
                  </button>
                )}
              </div>
            )}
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
          {genError && (
            <div className="alert-box alert-danger" style={{ fontSize: 12 }}>
              <strong>문제 생성 오류:</strong> {genError}
            </div>
          )}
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

      {/* 3. Cloud Auto-Backup (GitHub Secret Gist) & Full JSON Backup/Restore */}
      <section className="card">
        <div className="section-header">
          <h2 className="section-title">
            <Cloud size={17} color="#0F2942" />
            클라우드 자동 백업 & 전체 기록 복원
          </h2>
          <span className={`tag ${cloudBadge.cls}`}>{cloudBadge.text}</span>
        </div>

        <div className="storage-guard-bar">
          <div className="row" style={{ gap: 6, minWidth: 0 }}>
            <ShieldCheck
              size={14}
              color={storageGuard?.persisted ? '#0F766E' : '#B45309'}
              style={{ flexShrink: 0 }}
            />
            <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              {storageGuard?.persisted ? (
                <strong style={{ color: 'var(--success)' }}>
                  영구 저장소 보호됨 · 로컬 + IndexedDB 이중 보관 중
                </strong>
              ) : (
                '로컬 + IndexedDB 이중 보관 중'
              )}
            </span>
          </div>
          {!storageGuard?.persisted && storageGuard?.supported && onRequestPersistentStorage && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              style={{ fontSize: 11.5, padding: '4px 9px', flexShrink: 0 }}
              onClick={onRequestPersistentStorage}
            >
              영구 보호 요청
            </button>
          )}
        </div>

        {!storagePersistent && (
          <div className="alert-box alert-warning" style={{ marginBottom: 10 }}>
            현재 브라우저/웹뷰에서 로컬 저장소 영구 보관이 제한되어 있습니다. 학습 후 JSON 백업 또는 GitHub 클라우드 백업을 이용해 기록을 보존하세요.
          </div>
        )}

        {cloudNotice && (
          <div className="alert-box alert-info" style={{ marginBottom: 10 }}>
            <div className="row-between" style={{ gap: 8 }}>
              <div style={{ fontSize: 12.5 }}>
                <strong>클라우드에 더 최신 기록이 있습니다</strong>
                <div style={{ color: 'var(--text-secondary)' }}>
                  {formatBackupTimestamp(cloudNotice.updatedAt)} · 녹음 {cloudNotice.counts?.history || 0}회 · 키워드 {cloudNotice.counts?.customKeywords || 0}개 · 공식 리포트 {cloudNotice.counts?.officialReports || 0}건
                </div>
              </div>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleFetchCloudRestore}
                disabled={isCloudBusy}
              >
                미리보기
              </button>
            </div>
          </div>
        )}

        <div className="stack-sm">
          <div className="field-group">
            <div className="row-between">
              <label htmlFor="github-gist-token" className="field-label">
                GitHub 비공개 Gist 토큰 (내 기기 전용 · 백업 JSON에서 제외)
              </label>
              <a
                href={GIST_TOKEN_CREATE_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="helper-link"
              >
                토큰 30초 발급
                <ExternalLink size={11} />
              </a>
            </div>
            <div className="input-with-action">
              <input
                id="github-gist-token"
                name="sail-github-gist-token-field"
                type={showGithubToken ? 'text' : 'password'}
                className="text-input mono-num"
                placeholder="ghp_... 또는 github_pat_..."
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                data-lpignore="true"
                data-1p-ignore="true"
                value={settings.githubToken || ''}
                onChange={(e) => onUpdateSettings({ githubToken: e.target.value })}
                onBlur={(e) => {
                  const trimmed = e.target.value.trim();
                  if (trimmed !== (settings.githubToken || '')) {
                    onUpdateSettings({ githubToken: trimmed });
                  }
                }}
              />
              <button
                type="button"
                className="icon-chip-btn"
                aria-label="GitHub Gist 토큰 표시 전환"
                onClick={() => setShowGithubToken((v) => !v)}
              >
                {showGithubToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            {settings.githubToken?.trim() && (
              <div className="saved-key-hint">
                ✓ 기기 로컬 + IndexedDB 자동 저장됨 ({formatKeyFingerprint(settings.githubToken)})
              </div>
            )}
          </div>

          <div className="row-between" style={{ fontSize: 12.5 }}>
            <label className="row" style={{ cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={settings.cloudAutoBackup !== false}
                onChange={(e) => onUpdateSettings({ cloudAutoBackup: e.target.checked })}
              />
              기록 변경 시 비공개 Gist에 자동 백업
            </label>
            {settings.githubGistId && (
              <span className="row" style={{ gap: 6 }}>
                <span className="mono-num" style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Gist: {settings.githubGistId.slice(0, 8)}…
                </span>
                <button
                  type="button"
                  className="helper-link"
                  style={{ fontSize: 11 }}
                  onClick={() => {
                    onUpdateSettings({ githubGistId: '' });
                    onToast?.('저장된 Gist 연결을 초기화했습니다. 다음 백업 시 자동으로 다시 연결됩니다.');
                  }}
                >
                  연결 초기화
                </button>
              </span>
            )}
          </div>

          {cloudError && (
            <div className="alert-box alert-danger" style={{ fontSize: 12 }}>
              {cloudError}
            </div>
          )}

          <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              id="btn-cloud-backup-now"
              type="button"
              className="btn btn-primary btn-sm"
              onClick={onCloudBackupNow}
              disabled={cloudStatus === 'syncing' || isCloudBusy}
            >
              <CloudUpload size={14} />
              지금 클라우드 백업
            </button>
            <button
              id="btn-cloud-restore"
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleFetchCloudRestore}
              disabled={cloudStatus === 'syncing' || isCloudBusy}
            >
              <CloudDownload size={14} />
              {isCloudBusy ? '불러오는 중...' : '클라우드에서 복원'}
            </button>
          </div>

          <div className="alert-box alert-info" style={{ fontSize: 12 }}>
            <strong>연동 방법:</strong> 위 <em>토큰 30초 발급</em> 링크에서 <strong>gist</strong> 권한만 체크해 토큰을 만들고 붙여넣으면 APK ↔ Chrome PWA 간 비공개 Gist(<code>sail-al-coach-backup.json</code>)로 자동 동기화됩니다.
          </div>

          <div className="divider" style={{ margin: '6px 0' }} />

          <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
            로컬 JSON 파일 백업 & 안전 복원
          </div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            발화 기록·내 키워드 메모·AI 생성 문제·24시간 복습 큐·약점 원인 태그·목표일을 한 번에 저장합니다. (API 키·토큰 제외)
          </p>

          <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              id="btn-json-backup"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleExportBackup}
            >
              <Download size={14} />
              전체 기록 JSON 백업
            </button>
            <button
              id="btn-json-restore"
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handlePickRestoreFile}
            >
              <Upload size={14} />
              JSON 백업 파일 복원
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            style={{ display: 'none' }}
            onChange={handleFileSelected}
          />

          {/* Safe Restore Confirmation Panel */}
          {pendingRestore && (
            <div className="restore-panel" id="safe-restore-panel">
              <div className="row" style={{ gap: 6, marginBottom: 6 }}>
                <ShieldCheck size={16} color="#0F766E" />
                <strong style={{ fontSize: 14, color: 'var(--bg-navy)' }}>
                  이 백업으로 복원할까요?
                </strong>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>
                <strong>{pendingRestore.sourceLabel}</strong>
                {pendingRestore.exportedAt && (
                  <span style={{ color: 'var(--text-muted)' }}>
                    {' '}· {formatBackupTimestamp(pendingRestore.exportedAt)}
                  </span>
                )}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                발화 기록 {pendingRestore.counts.history}회 · 키워드 메모 {pendingRestore.counts.customKeywords}개 · 공식 리포트 {pendingRestore.counts.officialReports || 0}건 · AI 문제 {pendingRestore.counts.aiQuestions}개 · 복습 큐 {pendingRestore.counts.reviewQueue}개 · 원인 태그 {pendingRestore.counts.weaknessCauses}개
              </div>
              <p style={{ fontSize: 12, color: 'var(--warning)', marginTop: 8, lineHeight: 1.45 }}>
                현재 기록 위에 덮어씁니다. <strong>복원 직전에 현재 기기의 기록을 안전 백업 파일로 자동 내려받아</strong> 두니 언제든 되돌릴 수 있습니다.
              </p>
              <div className="row" style={{ marginTop: 10 }}>
                <button
                  id="btn-confirm-restore"
                  type="button"
                  className="btn btn-accent btn-sm"
                  style={{ flex: 1 }}
                  onClick={handleConfirmRestore}
                >
                  이 백업으로 복원
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setPendingRestore(null)}
                >
                  취소
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. Personal Exam Settings & Android Tip */}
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
            <div className="field-group">
              <span className="field-label">듣기(TTS) 음성 테스트</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={handleTtsTest} disabled={ttsTesting}>
                {ttsTesting ? '재생 중…' : '🔊 음성 테스트'}
              </button>
              {ttsDiag && (
                <div style={{ marginTop: 6, fontSize: 12, lineHeight: 1.5, color: "var(--text-muted, #64748b)" }}>
                  {ttsDiag.supported === false
                    ? '이 브라우저는 TTS를 지원하지 않습니다.'
                    : ttsDiag.voiceCount !== undefined &&
                      `음성 ${ttsDiag.voiceCount}개 (영어 ${ttsDiag.englishCount}개)${ttsDiag.native ? ' (Android 네이티브)' : ''} · 사용 음성: ${ttsDiag.voiceName || '기본 엔진(en-US)'}`}
                  {ttsDiag.heard && <div>✅ 재생 시작됨 — 소리가 안 들리면 미디어 볼륨을 확인하세요.</div>}
                  {ttsDiag.failed && <div>⚠️ {TTS_HELP_MESSAGE}</div>}
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="alert-box alert-info" style={{ marginTop: 12 }}>
          <div className="row" style={{ gap: 6, marginBottom: 4 }}>
            <Smartphone size={15} />
            <strong>안드로이드 설치 2가지 방법</strong>
          </div>
          1) <strong>APK 직접 설치:</strong> GitHub Releases의 <code className="mono-num">sail-al-coach-v*.apk</code>를 설치합니다.
          <br />
          2) <strong>PWA 홈 화면 추가:</strong> Chrome에서 웹 주소 접속 후 메뉴(⋮) → <em>홈 화면에 추가</em>를 누르면 앱처럼 바로 실행됩니다.
        </div>
      </section>
    </div>
  );
}
