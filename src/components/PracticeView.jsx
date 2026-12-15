import React, { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Lightbulb,
  PenLine,
  Volume2,
} from 'lucide-react';
import SpeechRecorderPanel from './SpeechRecorderPanel';
import { speakEnglish } from '../utils/tts';

const TENSE_LABEL = {
  present: '현재 시제 중심',
  past: '과거 시제 필수 (-ed 주의!)',
  mixed: '과거 ↔ 현재 시제 전환 핵심',
};

export default function PracticeView({
  feed,
  settings,
  customKeywords,
  onSaveCustomKeyword,
  onSaveResult,
  onToast,
}) {
  const questions = feed?.questions || [];
  const categories = useMemo(() => {
    const base = Array.from(new Set(questions.map((q) => q.category)));
    return ['전체', ...base];
  }, [questions]);

  const [category, setCategory] = useState('전체');
  const [index, setIndex] = useState(0);
  const [hintMode, setHintMode] = useState('keywords'); // 'keywords' | 'skeleton' | 'mykeys' | 'sample'
  const [hidePrompt, setHidePrompt] = useState(false);
  const [speed, setSpeed] = useState(settings?.ttsRate || 0.95);

  const filtered = useMemo(() => {
    if (category === '전체') return questions;
    return questions.filter((q) => q.category === category);
  }, [questions, category]);

  const safeIndex = filtered.length ? Math.min(index, filtered.length - 1) : 0;
  const current = filtered[safeIndex];

  const handleCategoryChange = (cat) => {
    setCategory(cat);
    setIndex(0);
  };

  const myKwText = current ? customKeywords[current.id] || '' : '';

  if (!current) {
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
            <div className="row" style={{ justifyContent: 'center', gap: 6 }}>
              <span className="tag tag-navy">{current.topic}</span>
              <span className="tag tag-accent">{current.difficulty}</span>
              {current.isAiGenerated && <span className="tag tag-success">AI 생성</span>}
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
        <div className="row-between" style={{ marginBottom: 10 }}>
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
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setHidePrompt((v) => !v)}
          >
            {hidePrompt ? <Eye size={14} /> : <EyeOff size={14} />}
            {hidePrompt ? '지문 보기' : '리스닝 모드'}
          </button>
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
          <div className="field-group">
            <label htmlFor="my-keywords-input" className="field-label">
              내 실제 경험 키워드 3개만 메모 (자동 저장 · 통암기 X)
            </label>
            <textarea
              id="my-keywords-input"
              className="transcript-area"
              style={{ minHeight: 84, fontFamily: 'var(--font-sans)' }}
              placeholder="예: 1) 분당 탄천 산책로  2) 작년 겨울 보일러 고장  3) 관리소 전화해서 해결"
              value={myKwText}
              onChange={(e) => onSaveCustomKeyword(current.id, e.target.value)}
            />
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
      </section>

      {/* Live Recorder & STT Diagnostics */}
      <SpeechRecorderPanel
        question={current}
        settings={settings}
        onSaveResult={onSaveResult}
        onToast={onToast}
      />
    </div>
  );
}
