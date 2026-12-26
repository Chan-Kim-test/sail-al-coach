import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Lightbulb,
  PenLine,
  Repeat,
  Sparkles,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import SpeechRecorderPanel from './SpeechRecorderPanel';
import { generateCustomKeywordsWithGemini } from '../utils/geminiService';
import { parseMaterialCardsMarkdown } from '../utils/materialCardParser';
import {
  REVIEW_CAP,
  SAIL_CAUSES,
  SAIL_CAUSE_MAP,
  getDueReviewIds,
} from '../utils/storage';
import { speakEnglish } from '../utils/tts';

const TENSE_LABEL = {
  present: '현재 시제 중심',
  past: '과거 시제 필수 (-ed 주의!)',
  mixed: '과거 ↔ 현재 시제 전환 핵심',
};

function MyKeywordMemo({ questionId, savedValue, onSave }) {
  const initial = savedValue || '';
  const [isDirty, setIsDirty] = useState(false);

  const textareaRef = useRef(null);
  const latestTextRef = useRef(initial);
  const lastSavedRef = useRef(initial);
  const dirtyRef = useRef(false);
  const timerRef = useRef(null);
  const composingRef = useRef(false);
  const onSaveRef = useRef(onSave);

  useEffect(() => {
    onSaveRef.current = onSave;
  }, [onSave]);

  useEffect(() => {
    const incoming = savedValue || '';
    const el = textareaRef.current;
    if (el && document.activeElement !== el && !dirtyRef.current) {
      el.value = incoming;
      latestTextRef.current = incoming;
      lastSavedRef.current = incoming;
    }
  }, [savedValue]);

  const flush = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const val = textareaRef.current ? textareaRef.current.value : latestTextRef.current;
    latestTextRef.current = val;
    if (val !== lastSavedRef.current) {
      lastSavedRef.current = val;
      onSaveRef.current?.(questionId, val);
    }
    if (dirtyRef.current) {
      dirtyRef.current = false;
      setIsDirty(false);
    }
  };

  const scheduleFlush = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const val = textareaRef.current ? textareaRef.current.value : latestTextRef.current;
      latestTextRef.current = val;
      if (val !== lastSavedRef.current) {
        lastSavedRef.current = val;
        onSaveRef.current?.(questionId, val);
      }
      if (dirtyRef.current) {
        dirtyRef.current = false;
        setIsDirty(false);
      }
    }, 600);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (latestTextRef.current !== lastSavedRef.current) {
        lastSavedRef.current = latestTextRef.current;
        onSaveRef.current?.(questionId, latestTextRef.current);
      }
    };
  }, [questionId]);

  const handleInput = (e) => {
    latestTextRef.current = e.target.value;
    if (!dirtyRef.current) {
      dirtyRef.current = true;
      setIsDirty(true);
    }
    if (!composingRef.current) {
      scheduleFlush();
    }
  };

  const handleCompositionStart = () => {
    composingRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleCompositionEnd = (e) => {
    composingRef.current = false;
    latestTextRef.current = e.target.value;
    scheduleFlush();
  };

  const handleBlur = () => {
    composingRef.current = false;
    flush();
  };

  return (
    <div className="field-group">
      <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
        <label htmlFor="my-keywords-input" className="field-label" style={{ marginBottom: 0 }}>
          내 실제 경험 키워드 3개만 메모 (통암기 X)
        </label>
        <span
          style={{
            fontSize: 11.5,
            color: isDirty ? 'var(--accent, #2563eb)' : 'var(--text-muted)',
          }}
        >
          {isDirty ? '입력 중…' : '저장됨 ✓ · AI 교정·모의고사 반영'}
        </span>
      </div>
      <textarea
        ref={textareaRef}
        id="my-keywords-input"
        className="transcript-area"
        style={{ minHeight: 120, fontFamily: 'var(--font-sans)', lineHeight: 1.5 }}
        placeholder="예: 1) 분당 탄천 산책로  2) 작년 겨울 보일러 고장  3) 관리소 전화해서 해결"
        defaultValue={initial}
        onInput={handleInput}
        onCompositionStart={handleCompositionStart}
        onCompositionEnd={handleCompositionEnd}
        onBlur={handleBlur}
      />
    </div>
  );
}

export default function PracticeView({
  feed,
  settings,
  customKeywords,
  reviewQueue = {},
  weaknessCauses = {},
  officialWeaknessContext = '',
  practiceFilter = { reviewMode: false, causeFilter: 'all', focusQuestionId: null },
  onChangePracticeFilter,
  onToggleReviewItem,
  onSetWeaknessCause,
  onSaveCustomKeyword,
  onSaveCustomKeywordsBatch,
  onSaveResult,
  onToast,
}) {
  const questions = useMemo(() => feed?.questions || [], [feed]);
  const questionMap = useMemo(() => {
    const map = {};
    questions.forEach((q) => {
      map[q.id] = q;
    });
    return map;
  }, [questions]);

  const categories = useMemo(() => {
    const base = Array.from(new Set(questions.map((q) => q.category)));
    return ['전체', ...base];
  }, [questions]);

  const [category, setCategory] = useState('전체');
  const reviewMode = Boolean(practiceFilter?.reviewMode);
  const causeFilter = practiceFilter?.causeFilter || 'all';
  const activeFilterKey = `${reviewMode ? 'rev' : category}:${causeFilter}`;
  const [navState, setNavState] = useState({ key: activeFilterKey, index: 0 });
  const [hintMode, setHintMode] = useState('keywords'); // 'keywords' | 'skeleton' | 'mykeys' | 'sample'
  const [hidePrompt, setHidePrompt] = useState(false);
  const [speed, setSpeed] = useState(settings?.ttsRate || 0.95);
  const [isFillingKeywords, setIsFillingKeywords] = useState(false);
  const [fillProgress, setFillProgress] = useState('');
  const [fillError, setFillError] = useState('');

  const emptyQuestions = useMemo(
    () => questions.filter((q) => !(customKeywords?.[q.id] || '').trim()),
    [questions, customKeywords]
  );

  const mdFileInputRef = useRef(null);

  const handleImportMaterialMd = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFillError('');
    try {
      const text =
        typeof file.text === 'function'
          ? await file.text()
          : await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('파일을 읽지 못했습니다.'));
              reader.readAsText(file, 'utf-8');
            });
      const res = parseMaterialCardsMarkdown(text, Object.keys(questionMap));
      if (res.matchedCount === 0) {
        setFillError('파일에서 매칭되는 문항 ID(예: q-park-1, q-concert-3)를 찾지 못했습니다.');
        return;
      }
      if (onSaveCustomKeywordsBatch) {
        onSaveCustomKeywordsBatch(res.cardsById);
      } else {
        Object.entries(res.cardsById).forEach(([qId, txt]) => {
          onSaveCustomKeyword(qId, txt);
        });
      }
      onToast?.(
        `소재 카드(.md) ${res.matchedCount}개 문항 일괄 반영 완료! (기기·비공개 Gist 자동 저장)`
      );
    } catch (err) {
      const msg = err?.message || '소재 카드 파일을 불러오지 못했습니다.';
      setFillError(msg);
      onToast?.(msg);
    }
  };

  const index = navState.key === activeFilterKey ? navState.index : 0;
  const setIndex = (updater) => {
    setNavState((prev) => {
      const base = prev.key === activeFilterKey ? prev.index : 0;
      const nextIdx = typeof updater === 'function' ? updater(base) : updater;
      return { key: activeFilterKey, index: nextIdx };
    });
  };

  const dueIds = useMemo(
    () => getDueReviewIds(reviewQueue).slice(0, REVIEW_CAP),
    [reviewQueue]
  );

  const causeCounts = useMemo(() => {
    const counts = {};
    SAIL_CAUSES.forEach((c) => {
      counts[c.key] = 0;
    });
    questions.forEach((q) => {
      const k = weaknessCauses?.[q.id];
      if (k && Object.prototype.hasOwnProperty.call(counts, k)) {
        counts[k] += 1;
      }
    });
    return counts;
  }, [questions, weaknessCauses]);

  const totalTagged = useMemo(
    () => Object.values(causeCounts).reduce((a, b) => a + b, 0),
    [causeCounts]
  );

  const filtered = useMemo(() => {
    if (reviewMode) {
      return dueIds.map((id) => questionMap[id]).filter(Boolean);
    }
    return questions.filter((q) => {
      const catOk = category === '전체' || q.category === category;
      const causeOk = causeFilter === 'all' || weaknessCauses?.[q.id] === causeFilter;
      return catOk && causeOk;
    });
  }, [reviewMode, dueIds, questionMap, questions, category, causeFilter, weaknessCauses]);

  const safeIndex = filtered.length ? Math.min(index, filtered.length - 1) : 0;
  const current = filtered[safeIndex];

  const handleCategoryChange = (cat) => {
    setCategory(cat);
    setNavState({ key: `${cat}:${causeFilter}`, index: 0 });
  };

  const handleCauseFilterChange = (nextCause) => {
    setNavState({ key: `${category}:${nextCause}`, index: 0 });
    onChangePracticeFilter?.({
      ...practiceFilter,
      reviewMode: false,
      causeFilter: nextCause,
    });
  };

  const exitReviewMode = () => {
    setNavState({ key: `${category}:all`, index: 0 });
    onChangePracticeFilter?.({
      reviewMode: false,
      causeFilter: 'all',
      focusQuestionId: null,
    });
  };

  const myKwText = current ? customKeywords[current.id] || '' : '';
  const isQueuedForReview = current ? Boolean(reviewQueue?.[current.id]) : false;
  const currentCause = current && weaknessCauses?.[current.id]
    ? SAIL_CAUSE_MAP[weaknessCauses[current.id]]
    : null;

  if (!questions.length) {
    return (
      <div className="card">
        <p>연습할 문제를 불러오는 중입니다...</p>
      </div>
    );
  }

  return (
    <div className="stack-md">
      <div>
        <h1 className="page-title">비암기 뼈대 & STT 연습</h1>
        <p className="page-subtitle">
          문장을 외우지 말고, 키워드 3개만 힐끗 보며 4단 구조로 천천히 말해 보세요.
        </p>
      </div>

      {/* 24h Review Mode Header Bar OR Category & Cause Filters */}
      {reviewMode ? (
        <div className="review-bar">
          <div className="row" style={{ gap: 6 }}>
            <Repeat size={15} color="#D96831" />
            <span>
              <strong>24시간 복습 모드</strong> · 남은 {filtered.length}문항
            </span>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={exitReviewMode}
          >
            <X size={13} />
            복습 나가기
          </button>
        </div>
      ) : (
        <>
          {/* Category Filter */}
          <div className="segment-row">
            {categories.map((cat) => (
              <button
                key={cat}
                className={`segment-btn ${category === cat ? 'active' : ''}`}
                onClick={() => handleCategoryChange(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          {/* Weakness Cause Filter (when any cause tags exist or active filter) */}
          {(totalTagged > 0 || causeFilter !== 'all') && (
            <div className="segment-row">
              <button
                type="button"
                className={`segment-btn ${causeFilter === 'all' ? 'active' : ''}`}
                onClick={() => handleCauseFilterChange('all')}
              >
                약점 전체
              </button>
              {SAIL_CAUSES.filter((c) => causeCounts[c.key] > 0 || causeFilter === c.key).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  className={`segment-btn ${causeFilter === c.key ? 'active' : ''}`}
                  onClick={() => handleCauseFilterChange(c.key)}
                >
                  {c.label} ({causeCounts[c.key] || 0})
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {/* Empty state for Review Mode or Cause Filter */}
      {!current ? (
        <section className="card" style={{ textAlign: 'center', padding: '26px 18px' }}>
          {reviewMode ? (
            <>
              <div style={{ fontSize: 16, fontWeight: 800, color: 'var(--bg-navy)' }}>
                🎉 오늘의 24시간 복습을 모두 마쳤어요!
              </div>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 6 }}>
                AL을 달성한 문항은 큐에서 졸업했고, 24시간 뒤 복습할 문항만 남아 있습니다.
              </p>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                style={{ marginTop: 14 }}
                onClick={exitReviewMode}
              >
                일반 연습으로 돌아가기
              </button>
            </>
          ) : (
            <>
              <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--bg-navy)' }}>
                선택한 조건에 맞는 문항이 없습니다.
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ marginTop: 12 }}
                onClick={() => {
                  setCategory('전체');
                  handleCauseFilterChange('all');
                }}
              >
                필터 초기화
              </button>
            </>
          )}
        </section>
      ) : (
        <>
          {/* Question Navigator */}
          <div className="card card-compact">
            <div className="row-between">
              <button
                type="button"
                className="icon-chip-btn"
                aria-label="이전 문제"
                disabled={safeIndex <= 0}
                onClick={() => setIndex((i) => Math.max(0, i - 1))}
              >
                <ChevronLeft size={18} />
              </button>

              <div style={{ textAlign: 'center', flex: 1, minWidth: 0 }}>
                <div className="row wrap" style={{ justifyContent: 'center', gap: 6 }}>
                  <span className="tag tag-navy">{current.topic}</span>
                  <span className="tag tag-accent">{current.difficulty}</span>
                  {current.isAiGenerated && <span className="tag tag-success">AI 생성</span>}
                  {currentCause && <span className="tag tag-warning">{currentCause.label}</span>}
                </div>
                <div className="mono-num" style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                  문제 {safeIndex + 1} / {filtered.length}
                </div>
              </div>

              <button
                type="button"
                className="icon-chip-btn"
                aria-label="다음 문제"
                disabled={safeIndex >= filtered.length - 1}
                onClick={() => setIndex((i) => Math.min(filtered.length - 1, i + 1))}
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          {/* Prompt Card with TTS */}
          <section className="prompt-box">
            <div className="row-between wrap" style={{ marginBottom: 10 }}>
              <div className="row">
                <button
                  id="btn-play-prompt"
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => speakEnglish(current.prompt, { rate: speed })}
                >
                  <Volume2 size={15} />
                  질문 듣기
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm mono-num"
                  onClick={() => setSpeed((s) => (s === 0.85 ? 0.95 : s === 0.95 ? 1.1 : 0.85))}
                  title="재생 속도 변경"
                >
                  {speed}x
                </button>
              </div>
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${isQueuedForReview ? 'btn-accent' : 'btn-outline'}`}
                  onClick={() => onToggleReviewItem?.(current.id, current.topic)}
                  title="24시간 복습 큐 예약 토글"
                >
                  <Repeat size={13} />
                  {isQueuedForReview ? '복습 예정' : '복습 예약'}
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setHidePrompt((v) => !v)}
                >
                  {hidePrompt ? <Eye size={14} /> : <EyeOff size={14} />}
                  {hidePrompt ? '지문 보기' : '리스닝 모드'}
                </button>
              </div>
            </div>

            {hidePrompt ? (
              <div className="alert-box alert-info" style={{ textAlign: 'center', padding: '18px 12px' }}>
                실전 리스닝 모드입니다. 상단 <strong>질문 듣기</strong> 버튼을 눌러 귀로만 듣고 답해 보세요!
              </div>
            ) : (
              <>
                <p className="prompt-en">{current.prompt}</p>
                <div className="prompt-ko">
                  <strong>의도:</strong> {current.koreanIntent}
                  <div style={{ marginTop: 5 }}>
                    <span className="tag tag-warning">{TENSE_LABEL[current.targetTense] || '시제 주의'}</span>
                  </div>
                </div>
              </>
            )}
          </section>

          {/* Non-Memorization Hint Card */}
          <section className="card">
            <div className="segment-row" style={{ marginBottom: 12 }}>
              <button
                id="hint-tab-keywords"
                className={`segment-btn ${hintMode === 'keywords' ? 'active' : ''}`}
                onClick={() => setHintMode('keywords')}
              >
                <KeyRound size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                키워드 3개
              </button>
              <button
                id="hint-tab-skeleton"
                className={`segment-btn ${hintMode === 'skeleton' ? 'active' : ''}`}
                onClick={() => setHintMode('skeleton')}
              >
                4단 뼈대
              </button>
              <button
                id="hint-tab-mykeys"
                className={`segment-btn ${hintMode === 'mykeys' ? 'active' : ''}`}
                onClick={() => setHintMode('mykeys')}
              >
                <PenLine size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                내 경험 키워드
              </button>
              <button
                id="hint-tab-sample"
                className={`segment-btn ${hintMode === 'sample' ? 'active' : ''}`}
                onClick={() => setHintMode('sample')}
              >
                <Lightbulb size={13} style={{ verticalAlign: -2, marginRight: 4 }} />
                AL 예시
              </button>
            </div>

            {hintMode === 'keywords' && (
              <div>
                <p style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                  문장을 외우지 말고 아래 <strong>핵심 키워드 3개</strong>만 눈으로 찍고 내 말로 연결해 보세요.
                </p>
                <div className="keyword-grid">
                  {(current.keywords || []).map((kw) => (
                    <span key={kw} className="keyword-chip">
                      {kw}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {hintMode === 'skeleton' && (
              <div className="stack-sm">
                {(current.skeleton || []).map((line, idx) => (
                  <div key={idx} className="step-card" style={{ padding: '10px 12px' }}>
                    <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--bg-navy)' }}>{line}</div>
                  </div>
                ))}
              </div>
            )}

            {hintMode === 'mykeys' && (
              <div className="stack-sm">
                <MyKeywordMemo
                  key={current.id}
                  questionId={current.id}
                  savedValue={myKwText}
                  onSave={onSaveCustomKeyword}
                />

                <input
                  ref={mdFileInputRef}
                  type="file"
                  accept=".md,.txt,text/markdown,text/plain,application/octet-stream"
                  style={{ display: 'none' }}
                  onChange={handleImportMaterialMd}
                />
                <button
                  id="btn-import-material-md"
                  type="button"
                  className="btn btn-primary btn-block btn-sm"
                  disabled={isFillingKeywords}
                  onClick={() => mdFileInputRef.current?.click()}
                >
                  <Upload size={14} />
                  📂 소재 카드(.md) 불러오기 (일괄 자동 반영)
                </button>

                <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                  <button
                    id="btn-autofill-current-kw"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    style={{ flex: 1, minWidth: 160 }}
                    disabled={isFillingKeywords}
                    onClick={async () => {
                      setFillError('');
                      if (!settings?.geminiApiKey?.trim()) {
                        setFillError('AI·업데이트 탭에서 Gemini API 키를 먼저 입력해 주세요.');
                        return;
                      }
                      setIsFillingKeywords(true);
                      setFillProgress('현재 문제 3키워드 초안 생성 중...');
                      try {
                        const res = await generateCustomKeywordsWithGemini({
                          questions: [current],
                          existingKeywords: customKeywords,
                          apiKey: settings.geminiApiKey,
                          model: settings.geminiModel,
                        });
                        const text = res.keywordsById[current.id];
                        if (text) {
                          onSaveCustomKeyword(current.id, text);
                          onToast?.('내 경험 3키워드 초안 생성 완료! (원하는 부분만 살짝 수정하세요)');
                        }
                      } catch (err) {
                        const msg = err?.message || '키워드 자동 생성에 실패했습니다.';
                        setFillError(msg);
                        onToast?.(msg);
                      } finally {
                        setIsFillingKeywords(false);
                        setFillProgress('');
                      }
                    }}
                  >
                    <Sparkles size={13} />
                    이 문제 3키워드 자동 채우기
                  </button>

                  {emptyQuestions.length > 0 && (
                    <button
                      id="btn-autofill-all-kw"
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ flex: 1, minWidth: 170 }}
                      disabled={isFillingKeywords}
                      onClick={async () => {
                        setFillError('');
                        if (!settings?.geminiApiKey?.trim()) {
                          setFillError('AI·업데이트 탭에서 Gemini API 키를 먼저 입력해 주세요.');
                          return;
                        }
                        const targets = [...emptyQuestions];
                        const total = targets.length;
                        const BATCH_SIZE = 10;
                        let filledCount = 0;
                        let rollingAnchors = { ...(customKeywords || {}) };
                        setIsFillingKeywords(true);
                        try {
                          for (let i = 0; i < total; i += BATCH_SIZE) {
                            const slice = targets.slice(i, i + BATCH_SIZE);
                            setFillProgress(
                              `빈 문제 채우는 중 (${Math.min(i, total)}/${total})...`
                            );
                            const res = await generateCustomKeywordsWithGemini({
                              questions: slice,
                              existingKeywords: rollingAnchors,
                              apiKey: settings.geminiApiKey,
                              model: settings.geminiModel,
                            });
                            const count = Object.keys(res.keywordsById).length;
                            if (count > 0) {
                              filledCount += count;
                              rollingAnchors = { ...rollingAnchors, ...res.keywordsById };
                              if (onSaveCustomKeywordsBatch) {
                                onSaveCustomKeywordsBatch(res.keywordsById);
                              } else {
                                Object.entries(res.keywordsById).forEach(([qId, txt]) => {
                                  onSaveCustomKeyword(qId, txt);
                                });
                              }
                            }
                          }
                          onToast?.(
                            `총 ${filledCount}개 문제에 내 경험 3키워드 초안을 채웠습니다! (기존 메모는 유지됨)`
                          );
                        } catch (err) {
                          const msg = err?.message || '일괄 키워드 생성 중 오류가 발생했습니다.';
                          setFillError(
                            filledCount > 0
                              ? `${filledCount}개 저장 후 중단됨: ${msg}`
                              : msg
                          );
                          onToast?.(msg);
                        } finally {
                          setIsFillingKeywords(false);
                          setFillProgress('');
                        }
                      }}
                    >
                      <Sparkles size={13} />
                      빈 문제 한꺼번에 채우기 ({emptyQuestions.length}개)
                    </button>
                  )}
                </div>

                {isFillingKeywords && fillProgress && (
                  <div style={{ fontSize: 12, color: 'var(--accent, #2563eb)' }}>
                    {fillProgress} (이미 직접 적은 메모는 덮어쓰지 않고 참고만 합니다)
                  </div>
                )}

                {fillError && (
                  <div className="alert-box alert-danger" style={{ fontSize: 12 }}>
                    {fillError}
                  </div>
                )}
              </div>
            )}

            {hintMode === 'sample' && (
              <div className="stack-sm">
                <div className="row-between">
                  <span style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                    그대로 외우지 말고 연결어와 시제 흐름만 참고하세요.
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => speakEnglish(current.sampleAL, { rate: speed })}
                  >
                    <Volume2 size={14} />
                    예시 듣기
                  </button>
                </div>
                <div className="step-card-example" style={{ marginTop: 0, lineHeight: 1.65 }}>
                  {current.sampleAL}
                </div>
              </div>
            )}

            {hintMode !== 'mykeys' && myKwText.trim() && (
              <div
                className="alert-box alert-info"
                style={{
                  marginTop: 10,
                  padding: '8px 10px',
                  fontSize: 12.5,
                  whiteSpace: 'pre-line',
                  lineHeight: 1.5,
                }}
              >
                <strong>📝 내 경험 메모</strong>
                {'\n'}
                {myKwText.trim()}
              </div>
            )}
          </section>

          {/* Live Recorder & STT Diagnostics */}
          <SpeechRecorderPanel
            key={current.id}
            question={current}
            settings={settings}
            customKeyword={myKwText}
            officialWeaknessContext={officialWeaknessContext}
            selectedCause={weaknessCauses?.[current.id] || ''}
            onSelectCause={(causeKey) => onSetWeaknessCause?.(current.id, causeKey)}
            onSaveResult={onSaveResult}
            onToast={onToast}
          />
        </>
      )}
    </div>
  );
}
