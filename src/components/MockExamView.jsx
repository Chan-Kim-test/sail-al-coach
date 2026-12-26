import React, { useMemo, useState } from 'react';
import {
  Award,
  Clock,
  Eye,
  Play,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import SpeechRecorderPanel from './SpeechRecorderPanel';
import OfficialReportsPanel from './OfficialReportsPanel';
import { speakEnglish } from '../utils/tts';

export default function MockExamView({
  feed,
  settings,
  customKeywords = {},
  weaknessCauses = {},
  officialReports = [],
  officialWeaknessContext = '',
  onUpsertOfficialReport,
  onDeleteOfficialReport,
  onSetWeaknessCause,
  onSaveResult,
  onToast,
}) {
  const mockSets = feed?.mockSets || [];
  const questionMap = useMemo(() => {
    const map = {};
    (feed?.questions || []).forEach((q) => {
      map[q.id] = q;
    });
    return map;
  }, [feed]);

  const [viewTab, setViewTab] = useState('sets'); // 'sets' | 'reports'
  const [activeSet, setActiveSet] = useState(null);
  const [stepIdx, setStepIdx] = useState(0);
  const [listensUsed, setListensUsed] = useState(0);
  const [peekHint, setPeekHint] = useState(false);
  const [setResults, setSetResults] = useState({});
  const [finished, setFinished] = useState(false);

  const activeQuestions = useMemo(() => {
    if (!activeSet) return [];
    return activeSet.questionIds.map((id) => questionMap[id]).filter(Boolean);
  }, [activeSet, questionMap]);

  const currentQ = activeQuestions[stepIdx];
  const myKwText = currentQ ? customKeywords[currentQ.id] || '' : '';

  const startMockSet = (setObj) => {
    setActiveSet(setObj);
    setStepIdx(0);
    setListensUsed(0);
    setPeekHint(false);
    setSetResults({});
    setFinished(false);
    const firstQ = questionMap[setObj.questionIds[0]];
    if (firstQ) {
      // Call within the tap gesture so Android Chrome doesn't block auto-play.
      speakEnglish(firstQ.prompt, { rate: settings?.ttsRate || 0.95 });
      setListensUsed(1);
    }
  };

  const handlePlayLimited = () => {
    if (!currentQ) return;
    if (listensUsed >= 2) {
      onToast?.('실전 규정상 질문은 최대 2회까지만 들을 수 있습니다.');
      return;
    }
    speakEnglish(currentQ.prompt, { rate: settings?.ttsRate || 0.95 });
    setListensUsed((c) => c + 1);
  };

  const handleQuestionResult = (res) => {
    setSetResults((prev) => ({ ...prev, [currentQ.id]: res }));
    onSaveResult?.(res);
  };

  const goNext = () => {
    if (stepIdx + 1 < activeQuestions.length) {
      const nextIdx = stepIdx + 1;
      setStepIdx(nextIdx);
      setListensUsed(0);
      setPeekHint(false);
      const nextQ = activeQuestions[nextIdx];
      if (nextQ) {
        speakEnglish(nextQ.prompt, { rate: settings?.ttsRate || 0.95 });
        setListensUsed(1);
      }
    } else {
      setFinished(true);
    }
  };

  // Summary Report View
  if (activeSet && finished) {
    const entries = Object.values(setResults);
    const avgWpm = entries.length
      ? Math.round(entries.reduce((s, e) => s + (e.wpm || 0), 0) / entries.length)
      : 0;
    const avgScore = entries.length
      ? Math.round(entries.reduce((s, e) => s + (e.scores?.total || 0), 0) / entries.length)
      : 0;
    const maxSilence = entries.length
      ? Math.max(...entries.map((e) => e.longestSilenceSec || 0))
      : 0;

    let overallGrade = '미응시';
    if (entries.length) {
      if (avgScore >= 85 && maxSilence < 4.5) overallGrade = 'AL';
      else if (avgScore >= 75) overallGrade = 'IH+ (AL 직전)';
      else if (avgScore >= 64) overallGrade = 'IH';
      else overallGrade = 'IM3';
    }

    return (
      <div className="stack-md">
        <section className="card hero-card">
          <div className="hero-kicker">실전 모의고사 완료</div>
          <h1 className="hero-title" style={{ color: '#FFFFFF' }}>
            {activeSet.title}
          </h1>
          <div className="hero-stats-row">
            <div className="hero-stat">
              <div className="hero-stat-label">종합 예상 등급</div>
              <div className="hero-stat-value">{overallGrade}</div>
            </div>
            <div className="hero-stat">
              <div className="hero-stat-label">평균 속도</div>
              <div className="hero-stat-value">{avgWpm} WPM</div>
            </div>
            <div className="hero-stat">
              <div className="hero-stat-label">최장 침묵</div>
              <div className="hero-stat-value">{maxSilence}s</div>
            </div>
          </div>
        </section>

        <section className="card">
          <h2 className="section-title" style={{ marginBottom: 10 }}>
            <Award size={17} color="#D96831" />
            문항별 진단 결과 ({entries.length}/{activeQuestions.length}문항 완료)
          </h2>
          <div className="stack-sm">
            {activeQuestions.map((q, i) => {
              const r = setResults[q.id];
              return (
                <div
                  key={q.id}
                  style={{
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--bg-subtle)',
                  }}
                >
                  <div className="row-between">
                    <strong style={{ fontSize: 13.5, color: 'var(--bg-navy)' }}>
                      Q{i + 1}. {q.topic}
                    </strong>
                    <span className={`tag ${r?.estimatedGrade === 'AL' ? 'tag-success' : 'tag-accent'}`}>
                      {r ? r.estimatedGrade : '건너뜀'}
                    </span>
                  </div>
                  {r && (
                    <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                      {r.wpm} WPM · {r.wordCount}단어 · 침묵 {r.longestSilenceSec}s · NH위험 {r.nhRisk}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        <button
          className="btn btn-primary btn-block"
          onClick={() => {
            setActiveSet(null);
            setFinished(false);
          }}
        >
          <RotateCcw size={16} />
          모의고사 목록으로 돌아가기
        </button>
      </div>
    );
  }

  // Active Exam Runner View
  if (activeSet && currentQ) {
    const pct = Math.round(((stepIdx + 1) / activeQuestions.length) * 100);
    return (
      <div className="stack-md">
        <div className="row-between">
          <div>
            <span className="tag tag-navy">{activeSet.difficulty}</span>
            <h1 className="page-title" style={{ fontSize: 18, marginTop: 4 }}>
              Q{stepIdx + 1} / {activeQuestions.length} · {currentQ.topic}
            </h1>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setActiveSet(null)}
          >
            나가기
          </button>
        </div>

        <div className="progress-track">
          <div className="progress-fill navy" style={{ width: `${pct}%` }} />
        </div>

        <section className="prompt-box">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handlePlayLimited}
              disabled={listensUsed >= 2}
            >
              <Volume2 size={15} />
              질문 듣기 ({listensUsed}/2회)
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setPeekHint((v) => !v)}
            >
              <Eye size={14} />
              {peekHint ? '힌트 숨기기' : '비상 키워드 보기'}
            </button>
          </div>
          <p className="prompt-en">{currentQ.prompt}</p>

          {peekHint && (
            <>
              {myKwText.trim() && (
                <div
                  className="alert-box alert-info"
                  style={{
                    marginBottom: 8,
                    padding: '8px 10px',
                    fontSize: 12.5,
                    whiteSpace: 'pre-line',
                    lineHeight: 1.5,
                  }}
                >
                  <strong>📝 내 경험 키워드</strong>
                  {'\n'}
                  {myKwText.trim()}
                </div>
              )}
              <div className="keyword-grid">
                {(currentQ.keywords || []).map((kw) => (
                  <span key={kw} className="keyword-chip">
                    {kw}
                  </span>
                ))}
              </div>
            </>
          )}
        </section>

        <SpeechRecorderPanel
          key={currentQ.id}
          question={currentQ}
          settings={settings}
          customKeyword={myKwText}
          officialWeaknessContext={officialWeaknessContext}
          maxSeconds={90}
          compact
          selectedCause={weaknessCauses?.[currentQ.id] || ''}
          onSelectCause={
            onSetWeaknessCause
              ? (causeKey) => onSetWeaknessCause(currentQ.id, causeKey)
              : undefined
          }
          onSaveResult={handleQuestionResult}
          onToast={onToast}
        />

        <button id="mock-next-btn" className="btn btn-primary btn-block" onClick={goNext}>
          {stepIdx + 1 < activeQuestions.length ? '다음 문항으로 이동' : '모의고사 종료 & 성적표 보기'}
        </button>
      </div>
    );
  }

  // Mock Set Selection View
  return (
    <div className="stack-md">
      <div>
        <h1 className="page-title">SAIL 실전 모의고사</h1>
        <p className="page-subtitle">
          실제 시험처럼 질문 2회 청취 제한 + 실전 타이머(기본 1분 30초 · 조절 가능) + 문항별 STT 성적표를 경험하고, 회사 공식 리포트도 누적 DB화하세요.
        </p>
      </div>

      <div className="segment-group" role="tablist" aria-label="모의고사 메뉴">
        <button
          id="mock-tab-sets"
          type="button"
          className={`segment-btn ${viewTab === 'sets' ? 'active' : ''}`}
          onClick={() => setViewTab('sets')}
        >
          실전 모의고사
        </button>
        <button
          id="mock-tab-reports"
          type="button"
          className={`segment-btn ${viewTab === 'reports' ? 'active' : ''}`}
          onClick={() => setViewTab('reports')}
        >
          공식 리포트 DB ({officialReports.length})
        </button>
      </div>

      {viewTab === 'reports' ? (
        <OfficialReportsPanel
          reports={officialReports}
          settings={settings}
          onUpsertReport={onUpsertOfficialReport}
          onDeleteReport={onDeleteOfficialReport}
          onToast={onToast}
        />
      ) : (
        <>
          <div className="alert-box alert-info">
            <strong>추천 순서:</strong> 먼저 <strong>AL 핵심 미니 모의고사(6분)</strong>로 침묵 없이 1분 30초 완주 리듬을 익힌 뒤, <strong>롤플레이 세트</strong>와 <strong>SAIL 시사·업무 세트</strong>로 넘어가세요.
          </div>

          <div className="stack-md">
            {mockSets.map((setObj) => (
              <section key={setObj.id} className="card">
                <div className="row-between" style={{ marginBottom: 6 }}>
                  <span className="tag tag-accent">{setObj.difficulty}</span>
                  <span className="row" style={{ fontSize: 12, color: 'var(--text-muted)', gap: 4 }}>
                    <Clock size={13} />약 {setObj.durationMin}분 · {setObj.questionIds.length}문항
                  </span>
                </div>
                <h2 style={{ fontSize: 16, fontWeight: 800, color: 'var(--bg-navy)' }}>
                  {setObj.title}
                </h2>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>
                  {setObj.subtitle}
                </p>
                <button
                  id={`start-${setObj.id}`}
                  className="btn btn-primary btn-block"
                  style={{ marginTop: 12 }}
                  onClick={() => startMockSet(setObj)}
                >
                  <Play size={15} />
                  실전 모의고사 시작
                </button>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
