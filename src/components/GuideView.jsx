import React, { useState } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, Layers, Volume2 } from 'lucide-react';
import { speakEnglish } from '../utils/tts';

const SUBTABS = [
  { id: 'overview', label: 'SAIL 개요' },
  { id: 'nh', label: 'NH 급락 함정' },
  { id: 'blueprint', label: '4단 뼈대·프레임' },
  { id: 'fillers', label: '필러 트레이너' },
];

export default function GuideView({ feed, ttsRate, onStartPractice }) {
  const [subTab, setSubTab] = useState('overview');
  const [fillerCat, setFillerCat] = useState('전체');
  const [speakingId, setSpeakingId] = useState(null);

  const guide = feed?.guide;
  const fillers = feed?.fillers || [];
  const frames = feed?.frames || [];
  const fillerCategories = ['전체', ...Array.from(new Set(fillers.map((f) => f.category)))];
  const visibleFillers =
    fillerCat === '전체' ? fillers : fillers.filter((f) => f.category === fillerCat);

  const handlePlay = (id, text) => {
    setSpeakingId(id);
    speakEnglish(text, {
      rate: ttsRate,
      onEnd: () => setSpeakingId(null),
    });
  };

  if (!guide) return null;

  return (
    <div className="stack-md">
      <div>
        <h1 className="page-title">SAIL 완벽 가이드 & AL 전략</h1>
        <p className="page-subtitle">
          처음 보는 SAIL 시험 구조부터, 느린 말투로 통암기 없이 AL 받는 핵심 공식을 모았습니다.
        </p>
      </div>

      {/* Sub-navigation */}
      <div className="segment-row" role="tablist">
        {SUBTABS.map((t) => (
          <button
            key={t.id}
            id={`guide-tab-${t.id}`}
            role="tab"
            aria-selected={subTab === t.id}
            className={`segment-btn ${subTab === t.id ? 'active' : ''}`}
            onClick={() => setSubTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Overview */}
      {subTab === 'overview' && (
        <div className="stack-md">
          <section className="card">
            <div className="section-header">
              <h2 className="section-title">
                <BookOpen size={17} color="#0F2942" />
                {guide.overview.title}
              </h2>
            </div>
            <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.65 }}>
              {guide.overview.summary}
            </p>
            <div className="alert-box alert-info" style={{ marginTop: 12, fontSize: 12.5 }}>
              <strong>안내:</strong> {guide.overview.notice}
            </div>

            <table className="compare-table" aria-label="OPIc과 SAIL 시험 비교">
              <thead>
                <tr>
                  <th>항목</th>
                  <th>기존 OPIc</th>
                  <th>삼성 SAIL</th>
                </tr>
              </thead>
              <tbody>
                {guide.overview.comparison.map((row) => (
                  <tr key={row.item}>
                    <td>{row.item}</td>
                    <td>{row.opic}</td>
                    <td>{row.sail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          {Array.isArray(guide.surveyTable) && guide.surveyTable.length > 0 && (
            <section className="card" id="survey-12-table">
              <div className="section-header">
                <h2 className="section-title">
                  <CheckCircle2 size={17} color="#D96831" />
                  내 맞춤 SAIL 서베이 12개 선택 표
                </h2>
                <span className="tag tag-accent">4~7번 합계 딱 12개</span>
              </div>
              <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginBottom: 8 }}>
                콘서트 공연장 · 집 앞 공원 · 단골 카페를 중심으로 암기 없이 AL을 뽑는 확정 조합입니다. (난이도는 <strong>3단계</strong> 고정!)
              </p>
              <table className="compare-table" aria-label="SAIL 서베이 12개 선택 표">
                <thead>
                  <tr>
                    <th>파트</th>
                    <th>내 맞춤 선택</th>
                    <th>개수</th>
                  </tr>
                </thead>
                <tbody>
                  {guide.surveyTable.map((row) => (
                    <tr key={row.part}>
                      <td>
                        <div>{row.part}</div>
                        <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-muted)' }}>
                          {row.rule}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700, color: 'var(--bg-navy)' }}>{row.picks}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--text-secondary)', marginTop: 2 }}>
                          {row.why}
                        </div>
                      </td>
                      <td className="mono-num" style={{ textAlign: 'center', whiteSpace: 'nowrap' }}>
                        {row.count}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <section className="card">
            <div className="section-header">
              <h2 className="section-title">
                <CheckCircle2 size={17} color="#0F766E" />
                난이도 · 서베이 · IH→AL 체크포인트
              </h2>
            </div>
            <div className="step-stack">
              {guide.surveyTips.map((tip) => (
                <div key={tip.topic} className="step-card">
                  <div className="step-card-head">{tip.topic}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--accent)', marginTop: 4 }}>
                    {tip.recommendation}
                  </div>
                  <div className="step-card-tip">{tip.detail}</div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* 2. NH Traps */}
      {subTab === 'nh' && (
        <div className="stack-md">
          <div className="alert-box alert-danger">
            <strong>왜 오픽 IH 보유자가 SAIL에서 갑자기 NH를 받을까요?</strong>
            <br />
            AI 채점(STT + 패턴 탐지)은 사람 평가관과 달리 <strong>통암기 반복·오인식 발음·긴 침묵·질문 이탈</strong>에 매우 냉정합니다. 아래 4가지만 피해도 점수 급락을 막을 수 있습니다.
          </div>

          {guide.nhTraps.map((trap) => (
            <section key={trap.id} className="card">
              <div className="row-between" style={{ marginBottom: 6 }}>
                <h3 style={{ fontSize: 15, fontWeight: 800, color: 'var(--bg-navy)' }}>
                  <AlertTriangle size={15} color="#B91C1C" style={{ verticalAlign: -2, marginRight: 5 }} />
                  {trap.title}
                </h3>
                <span className="tag tag-danger">{trap.risk}</span>
              </div>
              <p style={{ fontSize: 13.5, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
                {trap.detail}
              </p>
              <div className="alert-box alert-success" style={{ marginTop: 10 }}>
                <strong>해결 전략:</strong> {trap.fix}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* 3. 4-Step Blueprint & Frames */}
      {subTab === 'blueprint' && (
        <div className="stack-md">
          <section className="card">
            <h2 className="section-title" style={{ marginBottom: 4 }}>
              <Layers size={17} color="#D96831" />
              {guide.slowSpeakerBlueprint.headline}
            </h2>
            <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 14 }}>
              {guide.slowSpeakerBlueprint.subline}
            </p>
            <div className="step-stack">
              {guide.slowSpeakerBlueprint.steps.map((s) => (
                <div key={s.step} className="step-card accent">
                  <div className="step-card-head">{s.step}</div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--success)', marginTop: 2 }}>
                    목적: {s.purpose}
                  </div>
                  <div className="step-card-tip">{s.tip}</div>
                  <div className="step-card-example">{s.example}</div>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="section-header">
              <h2 className="section-title">7대 유형별 만능 뼈대 (암기 X, 순서만 기억)</h2>
            </div>
            <div className="stack-md">
              {frames.map((fr) => (
                <div
                  key={fr.id}
                  style={{
                    padding: 14,
                    borderRadius: 'var(--radius-md)',
                    border: '1px solid var(--border)',
                    background: '#FAFBFD',
                  }}
                >
                  <div className="row-between">
                    <strong style={{ fontSize: 14, color: 'var(--bg-navy)' }}>{fr.title}</strong>
                    <span className="tag tag-navy en-text" style={{ fontSize: 11 }}>{fr.trigger}</span>
                  </div>
                  <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
                    {fr.structure.map((st, idx) => (
                      <span key={st} className="tag tag-accent">
                        {idx + 1}. {st}
                      </span>
                    ))}
                  </div>
                  <p style={{ fontSize: 12.5, color: 'var(--warning)', fontWeight: 700, marginTop: 8 }}>
                    시제 주의: {fr.tenseRule}
                  </p>
                  <div className="stack-sm" style={{ marginTop: 8, gap: 4 }}>
                    {fr.boosters.map((b) => (
                      <div key={b} className="en-text" style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                        • {b}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* 4. Filler Trainer */}
      {subTab === 'fillers' && (
        <div className="stack-md">
          <div className="alert-box alert-info">
            <strong>느린 화자의 최강 무기 = 시간 벌기 필러!</strong>
            <br />
            스피커 버튼을 눌러 천천히 3번씩 따라 읽어보세요. 시험장에서 머리가 하얘져도 3~4초를 자연스럽게 벌어줍니다.
          </div>

          <div className="segment-row">
            {fillerCategories.map((cat) => (
              <button
                key={cat}
                className={`segment-btn ${fillerCat === cat ? 'active' : ''}`}
                onClick={() => setFillerCat(cat)}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="stack-sm">
            {visibleFillers.map((f) => (
              <div key={f.id} className="card card-compact">
                <div className="row-between" style={{ alignItems: 'flex-start' }}>
                  <span className="tag tag-navy" style={{ fontSize: 11 }}>{f.category}</span>
                  <button
                    type="button"
                    className={`btn btn-sm ${speakingId === f.id ? 'btn-accent' : 'btn-secondary'}`}
                    onClick={() => handlePlay(f.id, f.english)}
                  >
                    <Volume2 size={14} />
                    {speakingId === f.id ? '재생 중' : '듣기'}
                  </button>
                </div>
                <p className="en-text" style={{ fontSize: 15, fontWeight: 700, color: 'var(--bg-navy)', marginTop: 8 }}>
                  "{f.english}"
                </p>
                <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginTop: 4 }}>{f.korean}</p>
                <div className="row-between" style={{ marginTop: 8, fontSize: 12, color: 'var(--text-muted)' }}>
                  <span>{f.usage}</span>
                  <span className="tag tag-success" style={{ fontSize: 11 }}>{f.pace}</span>
                </div>
              </div>
            ))}
          </div>

          <button className="btn btn-primary btn-block" onClick={onStartPractice}>
            방금 익힌 필러로 바로 뼈대 연습하기
          </button>
        </div>
      )}
    </div>
  );
}
