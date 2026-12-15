import React from 'react';
import {
  Check,
  ChevronRight,
  Flame,
  Mic,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import { DAILY_TASKS, calcDaysLeft } from '../utils/storage';

export default function HomeView({
  profile,
  routine,
  history,
  feed,
  onToggleTask,
  onNavigate,
  onSyncNow,
  isSyncing,
}) {
  const daysLeft = calcDaysLeft(profile.examDate);
  const completedCount = routine.completed.length;
  const totalTasks = DAILY_TASKS.length;
  const routinePct = Math.round((completedCount / totalTasks) * 100);

  // Aggregate weakness metrics from practice history
  const recent = history.slice(0, 12);
  const avg = (fn) =>
    recent.length ? Math.round(recent.reduce((sum, item) => sum + fn(item), 0) / recent.length) : 0;

  const avgWpm = avg((h) => h.wpm || 0);
  const avgFluency = avg((h) => h.scores?.fluency || 0);
  const avgParagraph = avg((h) => h.scores?.paragraph || 0);
  const avgConnectors = avg((h) => h.scores?.connectors || 0);
  const avgTense = avg((h) => h.scores?.tense || 0);

  const pillars = [
    { key: 'tense', label: '시제·수 일치', score: avgTense, hint: '과거형(-ed) 끝음 강조 연습' },
    { key: 'fluency', label: '속도·침묵 방어', score: avgFluency, hint: '75~110 WPM + 필러 연결' },
    { key: 'connectors', label: '연결어·필러', score: avgConnectors, hint: 'However / On top of that 활용' },
    { key: 'paragraph', label: '문단 길이·완결성', score: avgParagraph, hint: '4단 뼈대로 95단어 이상 채우기' },
  ];

  const weakest = recent.length
    ? [...pillars].sort((a, b) => a.score - b.score)[0]
    : null;

  return (
    <div className="stack-md">
      {/* Hero Banner */}
      <section className="card hero-card">
        <div className="row-between">
          <span className="hero-kicker">비암기 · 느린 화자 전용 로드맵</span>
          <span className="tag" style={{ background: 'rgba(217,104,49,0.22)', color: '#FFD6C2' }}>
            {profile.currentGrade} → {profile.targetGrade}
          </span>
        </div>
        <h1 className="hero-title" style={{ color: '#FFFFFF' }}>
          스크립트 외우지 말고,
          <br />
          키워드 3개로 SAIL AL 정복
        </h1>
        <p className="hero-desc">
          말이 느려도 괜찮습니다. 침묵만 필러로 막고 또박또박 4단 문단을 완성하면 AI 채점은 AL을 줍니다.
        </p>

        <div className="hero-stats-row">
          <div className="hero-stat">
            <div className="hero-stat-label">목표 시험일</div>
            <div className="hero-stat-value">
              {daysLeft === null ? '미설정' : daysLeft >= 0 ? `D-${daysLeft}` : '완료'}
            </div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-label">평균 속도</div>
            <div className="hero-stat-value">{avgWpm ? `${avgWpm}` : '--'}<span style={{ fontSize: 11, fontWeight: 500 }}> WPM</span></div>
          </div>
          <div className="hero-stat">
            <div className="hero-stat-label">누적 녹음</div>
            <div className="hero-stat-value">{history.length}<span style={{ fontSize: 11, fontWeight: 500 }}> 회</span></div>
          </div>
        </div>
      </section>

      {/* Quick Action Row */}
      <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
        <button
          id="home-quick-practice"
          className="btn btn-accent"
          onClick={() => onNavigate('practice')}
        >
          <Mic size={17} />
          바로 뼈대 연습
        </button>
        <button
          id="home-quick-guide"
          className="btn btn-outline"
          onClick={() => onNavigate('guide')}
        >
          <ShieldAlert size={17} />
          SAIL 첫 가이드
        </button>
      </div>

      {/* Daily 10-Min Commute Routine */}
      <section className="card">
        <div className="section-header">
          <h2 className="section-title">
            <Flame size={17} color="#D96831" />
            오늘의 10분 출퇴근 루틴
          </h2>
          <span className="tag tag-accent mono-num">
            {completedCount}/{totalTasks} ({routinePct}%)
          </span>
        </div>

        <div className="progress-track" style={{ marginBottom: 12 }}>
          <div
            className={`progress-fill ${routinePct === 100 ? 'success' : ''}`}
            style={{ width: `${routinePct}%` }}
          />
        </div>

        <div className="routine-list">
          {DAILY_TASKS.map((task) => {
            const done = routine.completed.includes(task.id);
            return (
              <div key={task.id} className={`routine-item ${done ? 'done' : ''}`}>
                <button
                  type="button"
                  aria-label={`${task.title} 완료 체크`}
                  className="routine-check"
                  onClick={() => onToggleTask(task.id)}
                >
                  <Check size={14} strokeWidth={3} />
                </button>
                <div className="routine-body" onClick={() => onToggleTask(task.id)} style={{ cursor: 'pointer' }}>
                  <div className="routine-title">{task.title}</div>
                  <div className="routine-meta">{task.meta}</div>
                </div>
                <button
                  type="button"
                  className="icon-chip-btn"
                  title="해당 훈련으로 이동"
                  onClick={() => onNavigate(task.targetTab)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      {/* Weakness Focus Tracker */}
      <section className="card">
        <div className="section-header">
          <h2 className="section-title">
            <Target size={17} color="#0F2942" />
            IH → AL 약점 집중 트래커
          </h2>
          <span className="tag tag-navy">최근 {recent.length}회 기준</span>
        </div>

        {recent.length === 0 ? (
          <div className="alert-box alert-info">
            아직 발화 진단 기록이 없습니다. <strong>뼈대 연습</strong> 탭에서 1문항만 녹음(또는 텍스트 테스트)해 보시면 내 약점(시제·침묵·속도·연결어)이 자동으로 분석됩니다.
          </div>
        ) : (
          <div className="stack-sm">
            {pillars.map((p) => (
              <div key={p.key} className="stack-sm" style={{ gap: 4 }}>
                <div className="row-between" style={{ fontSize: 13 }}>
                  <span style={{ fontWeight: 700, color: 'var(--bg-navy)' }}>{p.label}</span>
                  <span className="mono-num" style={{ fontWeight: 700, color: p.score >= 82 ? 'var(--success)' : 'var(--warning)' }}>
                    {p.score}점
                  </span>
                </div>
                <div className="progress-track">
                  <div
                    className={`progress-fill ${p.score >= 82 ? 'success' : ''}`}
                    style={{ width: `${p.score}%` }}
                  />
                </div>
              </div>
            ))}

            {weakest && (
              <div className="alert-box alert-warning" style={{ marginTop: 6 }}>
                <strong>오늘 집중 약점: {weakest.label}</strong> ({weakest.score}점)
                <br />
                {weakest.hint}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Recent History */}
      {history.length > 0 && (
        <section className="card">
          <div className="section-header">
            <h2 className="section-title">
              <TrendingUp size={17} color="#0F766E" />
              최근 연습 기록
            </h2>
            <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>최근 3건</span>
          </div>
          <div className="stack-sm">
            {history.slice(0, 3).map((item) => (
              <div
                key={item.id}
                className="row-between"
                style={{
                  padding: '10px 12px',
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--bg-subtle)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--bg-navy)' }}>
                    {item.topic || '연습 문항'}
                  </div>
                  <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    {item.date} · {item.wpm} WPM · {item.wordCount}단어 · 침묵 {item.longestSilenceSec}s
                  </div>
                </div>
                <span className={`tag ${item.estimatedGrade === 'AL' ? 'tag-success' : 'tag-accent'}`}>
                  {item.estimatedGrade}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* OTA Feed Status Card */}
      <section className="card card-compact">
        <div className="row-between">
          <div>
            <div className="row" style={{ gap: 6 }}>
              <Sparkles size={15} color="#D96831" />
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--bg-navy)' }}>
                콘텐츠 피드 v{feed?.version || '1.0'}
              </span>
            </div>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
              문제 {feed?.questions?.length || 0}문항 · 필러 {feed?.fillers?.length || 0}개 · 재설치 없이 업데이트
            </p>
          </div>
          <button
            id="home-sync-btn"
            className="btn btn-secondary btn-sm"
            onClick={onSyncNow}
            disabled={isSyncing}
          >
            <RefreshCw size={14} />
            {isSyncing ? '동기화...' : '업데이트'}
          </button>
        </div>
      </section>
    </div>
  );
}
