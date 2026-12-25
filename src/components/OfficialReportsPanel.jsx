import React, { useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  PlusCircle,
  Trash2,
  Upload,
} from 'lucide-react';
import { parseOfficialReportWithGemini } from '../utils/geminiService';
import {
  OFFICIAL_ERROR_KEYS,
  OFFICIAL_ERROR_LABELS,
  downloadJsonFile,
  getTodayKey,
  summarizeOfficialReportTrends,
} from '../utils/storage';

const GRADE_OPTIONS = ['NL', 'NM', 'NH', 'IL', 'IM1', 'IM2', 'IM3', 'IH', 'AL', 'AM', 'AH', 'S'];

const COMPETENCY_ROWS = [
  { key: 'fluency', label: 'Fluency' },
  { key: 'grammar', label: 'Grammar' },
  { key: 'vocabulary', label: 'Vocabulary' },
  { key: 'coherence', label: 'Coherence' },
];

function getGradeTagClass(grade) {
  const g = String(grade || '').toUpperCase();
  if (['AL', 'AM', 'AH', 'S'].includes(g)) return 'tag tag-success';
  if (g === 'IH' || g === 'IH+') return 'tag tag-accent';
  return 'tag tag-navy';
}

function csvCell(v) {
  const s = String(v ?? '').replace(/\r?\n/g, ' ');
  if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function downloadCsvFile(filename, reports) {
  try {
    if (typeof Blob !== 'function' || typeof URL === 'undefined' || !URL.createObjectURL) {
      return false;
    }
    const headers = [
      'testDate',
      'examType',
      'grade',
      'testId',
      'tenseError',
      'svAgreementError',
      'pluralsError',
      'prepositionsError',
      'articlesError',
      'overallKo',
      'weaknesses',
      'memo',
    ];
    const lines = [headers.join(',')];
    reports.forEach((r) => {
      lines.push(
        [
          r.testDate,
          r.examType,
          r.grade,
          r.testId,
          r.errorFlags?.tense ? '1' : '0',
          r.errorFlags?.svAgreement ? '1' : '0',
          r.errorFlags?.plurals ? '1' : '0',
          r.errorFlags?.prepositions ? '1' : '0',
          r.errorFlags?.articles ? '1' : '0',
          r.overallKo,
          (r.weaknesses || []).join(' | '),
          r.memo,
        ]
          .map(csvCell)
          .join(',')
      );
    });
    const blob = new Blob([`\uFEFF${lines.join('\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}

function makeEmptyManualDraft() {
  return {
    testDate: getTodayKey(),
    examType: '모의시험',
    grade: 'IH',
    testId: '',
    errorFlags: {
      tense: false,
      svAgreement: false,
      plurals: false,
      prepositions: false,
      articles: false,
    },
    memo: '',
  };
}

export default function OfficialReportsPanel({
  reports = [],
  settings,
  onUpsertReport,
  onDeleteReport,
  onToast,
}) {
  const fileInputRef = useRef(null);
  const [isParsing, setIsParsing] = useState(false);
  const [parseError, setParseError] = useState('');
  const [showManual, setShowManual] = useState(false);
  const [draft, setDraft] = useState(makeEmptyManualDraft);
  const [expandedId, setExpandedId] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const trends = useMemo(() => summarizeOfficialReportTrends(reports), [reports]);

  const handlePickFile = () => {
    setParseError('');
    if (!settings?.geminiApiKey?.trim()) {
      setParseError('AI 자동 파싱을 쓰려면 AI·업데이트 탭에서 Gemini API 키를 먼저 입력해 주세요. (또는 아래 "직접 입력" 사용 가능)');
      return;
    }
    fileInputRef.current?.click();
  };

  const handleFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsParsing(true);
    setParseError('');
    try {
      const res = await parseOfficialReportWithGemini({
        file,
        apiKey: settings?.geminiApiKey,
        model: settings?.geminiModel,
      });
      onUpsertReport?.(res.report);
      const modelNote = res._usedModel ? ` (${res._usedModel})` : '';
      onToast?.(
        `공식 리포트 저장 완료! ${res.report.testDate} · ${res.report.grade}${modelNote}`
      );
    } catch (err) {
      const msg = err?.message || '리포트 분석에 실패했습니다.';
      setParseError(msg);
      onToast?.(msg);
    } finally {
      setIsParsing(false);
    }
  };

  const handleToggleFlag = (key) => {
    setDraft((prev) => ({
      ...prev,
      errorFlags: {
        ...prev.errorFlags,
        [key]: !prev.errorFlags[key],
      },
    }));
  };

  const handleSaveManual = (e) => {
    e.preventDefault();
    onUpsertReport?.({
      ...draft,
      overallKo: draft.memo || '',
      weaknesses: OFFICIAL_ERROR_KEYS.filter((k) => draft.errorFlags[k]).map(
        (k) => `${OFFICIAL_ERROR_LABELS[k]} 오류 지적`
      ),
    });
    setDraft(makeEmptyManualDraft());
    setShowManual(false);
    onToast?.('공식 리포트를 DB에 저장했습니다.');
  };

  const handleExportCsv = () => {
    if (!reports.length) return;
    const ok = downloadCsvFile(`sail-official-reports-${getTodayKey()}.csv`, reports);
    onToast?.(ok ? '공식 리포트 CSV 파일을 내려받았습니다.' : '파일 내보내기를 시작하지 못했습니다.');
  };

  const handleExportJson = () => {
    if (!reports.length) return;
    const ok = downloadJsonFile(`sail-official-reports-${getTodayKey()}.json`, {
      exportedAt: new Date().toISOString(),
      count: reports.length,
      reports,
    });
    onToast?.(ok ? '공식 리포트 JSON 파일을 내려받았습니다.' : '파일 내보내기를 시작하지 못했습니다.');
  };

  const handleDeleteClick = (id) => {
    if (confirmDeleteId === id) {
      onDeleteReport?.(id);
      setConfirmDeleteId(null);
      if (expandedId === id) setExpandedId(null);
      onToast?.('리포트를 삭제했습니다.');
      return;
    }
    setConfirmDeleteId(id);
  };

  return (
    <div className="stack-md">
      {/* Upload & Manual Entry Card */}
      <section className="card">
        <h2 className="section-title" style={{ marginBottom: 6 }}>
          <FileText size={17} color="#D96831" />
          회사 공식 SAIL 리포트 DB
        </h2>
        <p style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5, marginBottom: 12 }}>
          멀티캠퍼스 모의고사·실전 <strong>ProficiencyReport.pdf</strong>(또는 캡처 이미지)를 올리면 AI가 날짜·등급·4대 영역·5대 오류를 자동 저장합니다. 개인 정보는 공개 코드가 아닌 <strong>기기(IndexedDB) + 내 비공개 GitHub Gist</strong>에만 보관됩니다.
        </p>

        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,image/*"
          style={{ display: 'none' }}
          onChange={handleFileSelected}
        />

        <div className="stack-sm">
          <button
            type="button"
            className="btn btn-primary btn-block"
            onClick={handlePickFile}
            disabled={isParsing}
          >
            <Upload size={15} />
            {isParsing ? 'Gemini AI가 리포트 분석 중...' : '📄 공식 리포트 PDF / 이미지 올리기 (AI 자동 등록)'}
          </button>

          <button
            type="button"
            className="btn btn-outline btn-block btn-sm"
            onClick={() => setShowManual((v) => !v)}
          >
            <PlusCircle size={14} />
            {showManual ? '직접 입력 닫기' : '✏️ 직접 입력으로 추가 (오프라인·API 키 없이)'}
          </button>
        </div>

        {parseError && (
          <div className="alert-box alert-danger" style={{ marginTop: 10, fontSize: 12.5 }}>
            {parseError}
          </div>
        )}

        {showManual && (
          <form className="stack-sm" style={{ marginTop: 14 }} onSubmit={handleSaveManual}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <label htmlFor="rep-date" className="field-label">응시일</label>
                <input
                  id="rep-date"
                  type="date"
                  className="text-input"
                  value={draft.testDate}
                  onChange={(e) => setDraft((p) => ({ ...p, testDate: e.target.value }))}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="rep-type" className="field-label">구분</label>
                <select
                  id="rep-type"
                  className="select-input"
                  value={draft.examType}
                  onChange={(e) => setDraft((p) => ({ ...p, examType: e.target.value }))}
                >
                  <option value="모의시험">모의시험</option>
                  <option value="실전시험">실전시험</option>
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div className="field-group">
                <label htmlFor="rep-grade" className="field-label">예상/취득 등급</label>
                <select
                  id="rep-grade"
                  className="select-input"
                  value={draft.grade}
                  onChange={(e) => setDraft((p) => ({ ...p, grade: e.target.value }))}
                >
                  {GRADE_OPTIONS.map((g) => (
                    <option key={g} value={g}>{g}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="rep-tid" className="field-label">Test ID (중복 방지용, 선택)</label>
                <input
                  id="rep-tid"
                  type="text"
                  className="text-input"
                  placeholder="예: 2A0108..."
                  value={draft.testId}
                  onChange={(e) => setDraft((p) => ({ ...p, testId: e.target.value }))}
                />
              </div>
            </div>

            <div className="field-group">
              <span className="field-label">지적된 5대 오류 체크</span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {OFFICIAL_ERROR_KEYS.map((key) => {
                  const active = draft.errorFlags[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`btn btn-sm ${active ? 'btn-accent' : 'btn-outline'}`}
                      onClick={() => handleToggleFlag(key)}
                    >
                      {active ? '⚠️ ' : ''}{OFFICIAL_ERROR_LABELS[key]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="rep-memo" className="field-label">한 줄 메모 (선택)</label>
              <input
                id="rep-memo"
                type="text"
                className="text-input"
                placeholder="예: 긴 멈춤 줄이기 필요, 관사 누락 주의"
                value={draft.memo}
                onChange={(e) => setDraft((p) => ({ ...p, memo: e.target.value }))}
              />
            </div>

            <button type="submit" className="btn btn-primary btn-block btn-sm">
              리포트 저장
            </button>
          </form>
        )}
      </section>

      {/* Cumulative Trends Card */}
      {trends.total > 0 && (
        <section className="card">
          <div className="row-between" style={{ marginBottom: 10 }}>
            <h3 className="section-title">
              <BarChart3 size={17} color="#2563eb" />
              누적 추이 & 반복 약점 DB
            </h3>
            <span className={getGradeTagClass(trends.latest?.grade)}>
              총 {trends.total}건 · 최근 {trends.latest?.grade}
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
            {trends.gradeHistory.map((item, idx) => (
              <React.Fragment key={item.id}>
                <span
                  className={getGradeTagClass(item.grade)}
                  style={{ fontSize: 11.5 }}
                >
                  {item.testDate.slice(5).replace('-', '/')} {item.grade}
                </span>
                {idx < trends.gradeHistory.length - 1 && (
                  <span style={{ color: 'var(--text-muted)', alignSelf: 'center', fontSize: 12 }}>→</span>
                )}
              </React.Fragment>
            ))}
          </div>

          <div className="stack-sm" style={{ gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--bg-navy)' }}>
              반복 지적 오류 누적 (Error Analysis)
            </div>
            {trends.errorStats.map((stat) => (
              <div key={stat.key}>
                <div className="row-between" style={{ fontSize: 12, marginBottom: 3 }}>
                  <span style={{ color: 'var(--text-primary)', fontWeight: stat.count > 0 ? 700 : 500 }}>
                    {stat.label}
                  </span>
                  <span className="mono-num" style={{ color: stat.count > 0 ? '#b45309' : 'var(--text-muted)' }}>
                    {stat.count}/{trends.total}회 ({stat.pct}%)
                  </span>
                </div>
                <div className="progress-track" style={{ height: 7 }}>
                  <div
                    className="progress-fill"
                    style={{
                      width: `${stat.pct}%`,
                      background: stat.pct >= 60 ? '#d97706' : '#2563eb',
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="alert-box alert-info" style={{ marginTop: 12, fontSize: 12 }}>
            최근 리포트 누적 약점이 <strong>연습 탭 Gemini AI 교정</strong>에도 자동으로 전달됩니다.
          </div>

          <div className="row" style={{ gap: 8, marginTop: 10 }}>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ flex: 1 }}
              onClick={handleExportCsv}
            >
              <Download size={14} />
              CSV 내보내기
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              style={{ flex: 1 }}
              onClick={handleExportJson}
            >
              <Download size={14} />
              JSON 내보내기
            </button>
          </div>
        </section>
      )}

      {/* Saved Reports List */}
      <section className="stack-sm">
        <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--bg-navy)' }}>
          저장된 공식 리포트 ({reports.length}건)
        </div>
        {reports.length === 0 ? (
          <div className="card" style={{ fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>
            아직 등록된 공식 리포트가 없습니다. 위에서 PDF를 올리거나 직접 입력해 보세요.
          </div>
        ) : (
          reports.map((rep) => {
            const flagged = OFFICIAL_ERROR_KEYS.filter((k) => rep.errorFlags?.[k]);
            const isOpen = expandedId === rep.id;
            const isConfirming = confirmDeleteId === rep.id;

            return (
              <div key={rep.id} className="card" style={{ padding: 12 }}>
                <div className="row-between" style={{ gap: 8, alignItems: 'flex-start' }}>
                  <div>
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <strong className="mono-num" style={{ fontSize: 13.5, color: 'var(--bg-navy)' }}>
                        {rep.testDate}
                      </strong>
                      <span className="tag tag-navy" style={{ fontSize: 10.5 }}>{rep.examType}</span>
                      <span className={getGradeTagClass(rep.grade)} style={{ fontSize: 11 }}>
                        {rep.grade}
                      </span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                      {rep.testId ? `ID ${rep.testId} · ` : ''}
                      지적 오류 {flagged.length}건
                      {flagged.length > 0 && ` (${flagged.map((k) => OFFICIAL_ERROR_LABELS[k].split(' ')[0]).join(', ')})`}
                    </div>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setExpandedId(isOpen ? null : rep.id)}
                      aria-label={isOpen ? '접기' : '상세 보기'}
                    >
                      {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${isConfirming ? 'btn-accent' : 'btn-outline'}`}
                      onClick={() => handleDeleteClick(rep.id)}
                      title={isConfirming ? '한 번 더 누르면 삭제' : '삭제'}
                    >
                      <Trash2 size={14} />
                      {isConfirming ? '확인' : ''}
                    </button>
                  </div>
                </div>

                {!isOpen && rep.overallKo && (
                  <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 8, lineHeight: 1.45 }}>
                    {rep.overallKo}
                  </p>
                )}

                {isOpen && (
                  <div className="stack-sm" style={{ marginTop: 10 }}>
                    {rep.overallKo && (
                      <div className="alert-box alert-info" style={{ fontSize: 12.5 }}>
                        <strong>총평:</strong> {rep.overallKo}
                      </div>
                    )}

                    {rep.strengths?.length > 0 && (
                      <div className="stack-sm" style={{ gap: 4 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--success)' }}>강점</div>
                        {rep.strengths.map((s, i) => (
                          <div key={i} style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>• {s}</div>
                        ))}
                      </div>
                    )}

                    {rep.weaknesses?.length > 0 && (
                      <div className="stack-sm" style={{ gap: 4 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#b45309' }}>약점</div>
                        {rep.weaknesses.map((w, i) => (
                          <div key={i} style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>• {w}</div>
                        ))}
                      </div>
                    )}

                    {COMPETENCY_ROWS.some(({ key }) => rep.competencies?.[key]) && (
                      <div className="stack-sm" style={{ gap: 4 }}>
                        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--bg-navy)' }}>영역별 분석</div>
                        {COMPETENCY_ROWS.map(({ key, label }) =>
                          rep.competencies?.[key] ? (
                            <div key={key} className="step-card" style={{ padding: '6px 9px', marginTop: 0, fontSize: 12 }}>
                              <strong>{label}:</strong> {rep.competencies[key]}
                            </div>
                          ) : null
                        )}
                      </div>
                    )}

                    <div className="stack-sm" style={{ gap: 4 }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--bg-navy)' }}>5대 오류 분석</div>
                      {OFFICIAL_ERROR_KEYS.map((key) => {
                        const bad = Boolean(rep.errorFlags?.[key]);
                        const detail = rep.errorDetails?.[key];
                        return (
                          <div
                            key={key}
                            style={{
                              fontSize: 12,
                              padding: '5px 8px',
                              borderRadius: 7,
                              background: bad ? 'rgba(217, 119, 6, 0.1)' : 'var(--success-soft)',
                            }}
                          >
                            {bad ? '⚠️' : '✅'} <strong>{OFFICIAL_ERROR_LABELS[key]}</strong>
                            {detail ? `: ${detail}` : bad ? ': 지적됨' : ': 양호'}
                          </div>
                        );
                      })}
                    </div>

                    {rep.memo && (
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        <strong>메모:</strong> {rep.memo}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
