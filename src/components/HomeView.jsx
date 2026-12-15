import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronRight,
  Cloud,
  Flame,
  Mic,
  RefreshCw,
  Repeat,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  DAILY_TASKS,
  REVIEW_CAP,
  SAIL_CAUSES,
  calcDaysLeft,
  getDueReviewIds,
  getUpcomingReviewCount,
} from '../utils/storage';

export default function HomeView({
  profile,
  routine,
  history,
  feed,
  reviewQueue = {},
  weaknessCauses = {},
  cloudNotice = null,
  onToggleTask,
  onNavigate,
  onStartReviewMode,
  onOpenCauseFilter,
  onSyncNow,
  isSyncing,
}) {
  const [rvDismissed, setRvDismissed] = useState(false);

  const daysLeft = calcDaysLeft(profile.examDate);
  const completedCount = routine.completed.length;
  const totalTasks = DAILY_TASKS.length;
  const routinePct = Math.round((completedCount / totalTasks) * 100);

  const questionIdSet = useMemo(() => {
    return new Set((feed?.questions || []).map((q) => q.id));
  }, [feed]);

  const dueIds = useMemo(() => {
    return getDueReviewIds(reviewQueue).filter((id) => questionIdSet.has(id));
  }, [reviewQueue, questionIdSet]);

  const upcomingCount = useMemo(() => {
    return getUpcomingReviewCount(reviewQueue);
  }, [reviewQueue]);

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

  // Aggregate SAIL speaking weakness cause tags
  const causeStats = useMemo(() => {
    const counts = {};
    SAIL_CAUSES.forEach((c) => {
      counts[c.key] = 0;
    });
    Object.values(weaknessCauses || {}).forEach((causeKey) => {
      if (Object.prototype.hasOwnProperty.call(counts, causeKey)) {
        counts[causeKey] += 1;
      }
    });
    const total = Object.values(counts).reduce((a, b) => a + b, 0);
    let topCause = null;
    let topCount = 0;
    SAIL_CAUSES.forEach((c) => {
      if (counts[c.key] > topCount) {
        topCount = counts[c.key];
        topCause = c;
      }
    });
    return { counts, total, topCause, topCount };
  }, [weaknessCauses]);

  return (
    <div className="stack-md">
      {/* Newer Cloud Backup Notice */}
      {cloudNotice && (
        <div className="alert-box alert-info row-between" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 8, minWidth: 0 }}>
            <Cloud size={16} color="#0F2942" style={{ flexShrink: 0 }} />
            <div style={{ fontSize: 12.5 }}>
              <strong>클라우드에 더 최신 학습 백업이 있습니다.</strong>
              <div style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                다른 기기에서 저장된 기록(녹음 {cloudNotice.counts?.history || 0}회)을 복원할 수 있어요.
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => onNavigate('updates')}
            style={{ flexShrink: 0 }}
          >
            확인
          </button>
        </div>
      )}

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

      {/* 24-Hour Spaced Review Queue Card */}
      {dueIds.length > 0 && !rvDismissed ? (
        <section className="card review-card">
          <div className="row-between">
            <div className="row" style={{ gap: 6 }}>
              <Repeat size={17} color="#D96831" />
              <span style={{ fontSize: 15, fontWeight: 800, color: 'var(--bg-navy)' }}>
                오늘의 24시간 복습
              </span>
              <span style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 600 }}>
                (최대 {REVIEW_CAP}문항)
              </span>
            </div>
            <span className="tag tag-accent mono-num">24h · {dueIds.length}문항</span>
          </div>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 6, lineHeight: 1.5 }}>
            24시간이 지난 AL 미달·복습 예약 문항 <strong>{dueIds.length}개</strong>가 기다리고 있어요. 다시 연습해 <strong>AL</strong>을 달성하면 복습 큐에서 자동 졸업합니다.
          </p>
          <div className="row" style={{ marginTop: 12 }}>
            <button
              id="btn-start-24h-review"
              type="button"
              className="btn btn-accent btn-sm"
              style={{ flex: 1 }}
              onClick={onStartReviewMode}
            >
              <Repeat size={14} />
              복습 {Math.min(dueIds.length, REVIEW_CAP)}문항 시작
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setRvDismissed(true)}
            >
              나중에
            </button>
          </div>
        </section>
      ) : upcomingCount > 0 ? (
        <section className="card card-compact">
          <div className="row-between">
            <div className="row" style={{ gap: 7, fontSize: 12.5, color: 'var(--text-secondary)' }}>
              <Repeat size={15} color="#0F766E" />
              <span>
                24시간 복습 대기 중 <strong>{upcomingCount}문항</strong> · 24시간 후 홈에 자동 표시됩니다
              </span>
            </div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onNavigate('practice')}
            >
              연습장
            </button>
          </div>
        </section>
      ) : null}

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

        {/* Tagged Weakness Cause Summary */}
        {causeStats.total > 0 && (
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div className="row-between" style={{ marginBottom: 6 }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                내 발화 약점 원인 요약 (누르면 해당 문항 연습)
              </span>
              <span className="mono-num" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {causeStats.total}문항 태그됨
              </span>
            </div>
            <div className="cause-chips">
              {SAIL_CAUSES.map((c) => {
                const cnt = causeStats.counts[c.key] || 0;
                const isTop = causeStats.topCause?.key === c.key && cnt > 0;
                return (
                  <button
                    key={c.key}
                    type="button"
                    className={`cause-chip ${isTop ? 'top' : ''}`}
                    disabled={cnt === 0}
                    onClick={() => onOpenCauseFilter?.(c.key)}
                  >
                    {c.label} <span className="mono-num" style={{ opacity: 0.8 }}>{cnt}</span>
                  </button>
                );
              })}
            </div>
            {causeStats.topCause && (
              <div className="cause-tip">
                가장 많은 원인: <strong>{causeStats.topCause.label}</strong> ({causeStats.topCount}문항) — {causeStats.topCause.tip}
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
