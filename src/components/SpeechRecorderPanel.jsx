import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  RotateCcw,
  Sparkles,
  Square,
  Volume2,
  Wand2,
} from 'lucide-react';
import { analyzeSpeech } from '../utils/speechAnalyzer';
import { evaluateWithGemini } from '../utils/geminiService';
import {
  SAIL_CAUSES,
  SAIL_CAUSE_MAP,
  suggestCauseFromAnalysis,
} from '../utils/storage';
import { speakEnglish } from '../utils/tts';

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function SpeechRecorderPanel({
  question,
  settings,
  maxSeconds = 120,
  compact = false,
  selectedCause = '',
  onSelectCause,
  onSaveResult,
  onToast,
}) {
  const [isRecording, setIsRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [audioUrl, setAudioUrl] = useState(null);
  const [volumePct, setVolumePct] = useState(0);
  const [longestSilence, setLongestSilence] = useState(0);
  const [pauseCount, setPauseCount] = useState(0);
  const [sttNotice, setSttNotice] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [aiResult, setAiResult] = useState(null);
  const [isAiLoading, setIsAiLoading] = useState(false);

  const recognitionRef = useRef(null);
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const isRecordingRef = useRef(false);

  // Silence tracking refs
  const silenceStartRef = useRef(null);
  const longestSilenceRef = useRef(0);
  const pauseCountRef = useRef(0);
  const inPauseRef = useRef(false);
  const finalTranscriptRef = useRef('');
  const elapsedRef = useRef(0);

  // Reset when question changes
  useEffect(() => {
    stopAll();
    setElapsed(0);
    elapsedRef.current = 0;
    setTranscript('');
    finalTranscriptRef.current = '';
    setInterimText('');
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setLongestSilence(0);
    longestSilenceRef.current = 0;
    setPauseCount(0);
    pauseCountRef.current = 0;
    setAnalysis(null);
    setAiResult(null);
    setSttNotice('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question?.id]);

  useEffect(() => {
    return () => {
      stopAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopAll = () => {
    isRecordingRef.current = false;
    setIsRecording(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setVolumePct(0);
  };

  const runLocalDiagnostics = (textOverride, durOverride) => {
    const text = (textOverride !== undefined ? textOverride : transcript).trim();
    if (!text) {
      onToast?.('먼저 영어로 녹음하거나 아래 입력창에 발화 텍스트를 입력해 주세요.');
      return null;
    }
    const res = analyzeSpeech({
      transcript: text,
      durationSeconds: durOverride !== undefined ? durOverride : elapsedRef.current,
      longestSilenceSec: longestSilenceRef.current,
      pauseCount: pauseCountRef.current,
      targetTense: question?.targetTense || 'present',
    });
    setAnalysis(res);
    onSaveResult?.({
      id: `rec-${Date.now()}`,
      questionId: question?.id,
      topic: question?.topic || question?.category,
      date: new Date().toISOString().slice(0, 10),
      transcript: text,
      audioUrl,
      ...res,
    });
    return res;
  };

  const startRecording = async () => {
    setSttNotice('');
    setAnalysis(null);
    setAiResult(null);
    setElapsed(0);
    elapsedRef.current = 0;
    setTranscript('');
    finalTranscriptRef.current = '';
    setInterimText('');
    longestSilenceRef.current = 0;
    pauseCountRef.current = 0;
    setLongestSilence(0);
    setPauseCount(0);
    silenceStartRef.current = Date.now();
    inPauseRef.current = false;

    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      setAudioUrl(null);
    }

    isRecordingRef.current = true;
    setIsRecording(true);

    // 1. Timer up to maxSeconds (default 2:00)
    timerRef.current = setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
      if (elapsedRef.current >= maxSeconds) {
        handleStopRecording();
      }
    }, 1000);

    // 2. Audio recording + RMS silence tracker
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;

        chunksRef.current = [];
        const mr = new MediaRecorder(stream);
        mr.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
        };
        mr.onstop = () => {
          if (chunksRef.current.length > 0) {
            const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
            const url = URL.createObjectURL(blob);
            setAudioUrl(url);
          }
        };
        mr.start();
        mediaRecorderRef.current = mr;

        // AudioContext for volume + silence detection
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 512;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          const tick = () => {
            if (!isRecordingRef.current) return;
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            const pct = Math.min(100, Math.round(rms * 420));
            setVolumePct(pct);

            const now = Date.now();
            if (rms < 0.018) {
              if (!silenceStartRef.current) silenceStartRef.current = now;
              const gapSec = (now - silenceStartRef.current) / 1000;
              if (gapSec > longestSilenceRef.current) {
                longestSilenceRef.current = gapSec;
                setLongestSilence(Number(gapSec.toFixed(1)));
              }
              if (gapSec >= 2.5 && !inPauseRef.current) {
                inPauseRef.current = true;
                pauseCountRef.current += 1;
                setPauseCount(pauseCountRef.current);
              }
            } else {
              silenceStartRef.current = null;
              inPauseRef.current = false;
            }
            rafRef.current = requestAnimationFrame(tick);
          };
          rafRef.current = requestAnimationFrame(tick);
        }
      }
    } catch {
      setSttNotice('마이크 권한을 얻을 수 없습니다. 아래 텍스트 창에 직접 입력하거나 샘플 채점으로 테스트할 수 있어요.');
    }

    // 3. Web Speech API STT (Chrome / Android WebView)
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'en-US';
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (event) => {
          let interim = '';
          let addedFinal = '';
          for (let i = event.resultIndex; i < event.results.length; i++) {
            const piece = event.results[i][0].transcript;
            if (event.results[i].isFinal) {
              addedFinal += `${piece.trim()} `;
            } else {
              interim += piece;
            }
          }
          if (addedFinal) {
            finalTranscriptRef.current = `${finalTranscriptRef.current}${addedFinal}`.trim() + ' ';
            setTranscript(finalTranscriptRef.current.trim());
          }
          setInterimText(interim);
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed') {
            setSttNotice('마이크 권한이 거부되었습니다. 안드로이드 설정에서 마이크를 허용해 주세요.');
          }
        };

        rec.onend = () => {
          // Auto-restart STT on Android Chrome if user is still recording
          if (isRecordingRef.current) {
            try {
              rec.start();
            } catch {}
          }
        };

        rec.start();
        recognitionRef.current = rec;
      } catch {
        setSttNotice('이 브라우저는 실시간 STT를 지원하지 않아 녹음/텍스트 입력 모드로 동작합니다.');
      }
    } else {
      setSttNotice('실시간 음성인식(STT)은 안드로이드 Chrome 또는 APK 환경에서 자동 활성화됩니다. 지금도 텍스트 입력으로 즉시 진단할 수 있어요.');
    }
  };

  const handleStopRecording = () => {
    const finalText = `${finalTranscriptRef.current} ${interimText}`.trim();
    const dur = elapsedRef.current;
    stopAll();
    setInterimText('');
    if (finalText) {
      setTranscript(finalText);
      runLocalDiagnostics(finalText, dur);
    }
  };

  const handleReset = () => {
    stopAll();
    setElapsed(0);
    elapsedRef.current = 0;
    setTranscript('');
    finalTranscriptRef.current = '';
    setInterimText('');
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl(null);
    setLongestSilence(0);
    longestSilenceRef.current = 0;
    setPauseCount(0);
    pauseCountRef.current = 0;
    setAnalysis(null);
    setAiResult(null);
  };

  const handleGeminiGrade = async () => {
    const currentAnalysis = analysis || runLocalDiagnostics();
    if (!currentAnalysis) return;
    if (!settings?.geminiApiKey) {
      onToast?.('AI·업데이트 탭에서 무료 Gemini API 키를 입력하면 정밀 AL 교정을 받을 수 있어요.');
      return;
    }
    setIsAiLoading(true);
    try {
      const res = await evaluateWithGemini({
        question,
        transcript: transcript.trim(),
        metrics: currentAnalysis,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      setAiResult(res);
      onToast?.('Gemini AI 정밀 AL 교정이 완료되었습니다!');
    } catch (err) {
      onToast?.(err.message || 'AI 교정 요청에 실패했습니다.');
    } finally {
      setIsAiLoading(false);
    }
  };

  const timePct = Math.min(100, Math.round((elapsed / maxSeconds) * 100));
  const liveText = `${transcript}${interimText ? ` ${interimText}` : ''}`.trim();

  return (
    <div className="stack-md">
      <div className={`recorder-box ${isRecording ? 'recording' : ''}`}>
        <div className="timer-row">
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>
              {isRecording ? (
                <span>
                  <span className="live-dot" />
                  녹음 & STT 인식 중 (2분 제한)
                </span>
              ) : (
                '답변 녹음 & AI STT 진단'
              )}
            </div>
            <div className={`timer-display ${isRecording ? 'recording' : ''}`}>
              {formatTime(elapsed)}
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', marginLeft: 6 }}>
                / {formatTime(maxSeconds)}
              </span>
            </div>
          </div>

          <div className="row">
            {!isRecording ? (
              <button
                id="btn-start-record"
                type="button"
                className="btn btn-accent"
                onClick={startRecording}
              >
                <Mic size={17} />
                녹음 시작
              </button>
            ) : (
              <button
                id="btn-stop-record"
                type="button"
                className="btn btn-danger"
                onClick={handleStopRecording}
              >
                <Square size={15} />
                종료·진단
              </button>
            )}
            {(transcript || audioUrl || elapsed > 0) && !isRecording && (
              <button
                type="button"
                className="icon-chip-btn"
                title="초기화"
                onClick={handleReset}
              >
                <RotateCcw size={16} />
              </button>
            )}
          </div>
        </div>

        {/* 2-minute progress + live volume/silence */}
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${timePct}%` }} />
        </div>

        {isRecording && (
          <div className="volume-bar-wrap">
            <span>입력 음량</span>
            <div className="volume-meter">
              <div className="volume-level" style={{ width: `${volumePct}%` }} />
            </div>
            <span className="mono-num">최장 침묵 {longestSilence}s</span>
          </div>
        )}

        {sttNotice && <div className="alert-box alert-warning" style={{ fontSize: 12 }}>{sttNotice}</div>}

        {/* Audio Playback */}
        {audioUrl && !isRecording && (
          <div className="stack-sm" style={{ gap: 4 }}>
            <span className="field-label">내 녹음 다시 듣기 (끝음·시제 확인)</span>
            <audio controls src={audioUrl} />
          </div>
        )}

        {/* STT Transcript Box (editable for offline/desktop testing too) */}
        <div className="field-group">
          <div className="row-between">
            <label htmlFor="stt-transcript-input" className="field-label">
              AI가 받아적은 내 영어 (STT 결과 · 직접 입력/수정 가능)
            </label>
            {!compact && !isRecording && !transcript && question?.sampleAL && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                style={{ fontSize: 11.5, padding: '4px 9px' }}
                onClick={() => {
                  setTranscript(question.sampleAL);
                  elapsedRef.current = 72;
                  setElapsed(72);
                  longestSilenceRef.current = 1.4;
                  setLongestSilence(1.4);
                }}
              >
                예시로 진단 테스트
              </button>
            )}
          </div>
          <textarea
            id="stt-transcript-input"
            className="transcript-area"
            placeholder="녹음 버튼을 눌러 영어로 말하면 여기에 AI가 인식한 텍스트가 실시간으로 적힙니다. (마이크 없이 직접 입력해 진단해 볼 수도 있어요)"
            value={isRecording ? liveText : transcript}
            readOnly={isRecording}
            onChange={(e) => setTranscript(e.target.value)}
          />
        </div>

        {!isRecording && (
          <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              id="btn-run-diagnostics"
              type="button"
              className="btn btn-primary"
              onClick={() => runLocalDiagnostics()}
            >
              <CheckCircle2 size={16} />
              즉시 STT 진단
            </button>
            <button
              id="btn-gemini-grade"
              type="button"
              className="btn btn-outline"
              onClick={handleGeminiGrade}
              disabled={isAiLoading}
            >
              <Sparkles size={16} color="#D96831" />
              {isAiLoading ? 'AI 채점 중...' : 'Gemini AL 교정'}
            </button>
          </div>
        )}
      </div>

      {/* Local STT Diagnostic Report */}
      {analysis && (
        <section className="card" id="diagnostic-report">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)' }}>
                SAIL 발화 진단 리포트
              </div>
              <div style={{ fontSize: 20, fontWeight: 800, color: 'var(--bg-navy)', marginTop: 2 }}>
                예상 등급: <span style={{ color: analysis.estimatedGrade === 'AL' ? 'var(--success)' : 'var(--accent)' }}>{analysis.estimatedGrade}</span>
              </div>
            </div>
            <span
              className={`tag ${
                analysis.nhRisk === '낮음'
                  ? 'tag-success'
                  : analysis.nhRisk === '주의'
                  ? 'tag-warning'
                  : 'tag-danger'
              }`}
            >
              NH 위험도: {analysis.nhRisk}
            </span>
          </div>

          <div className="metrics-grid">
            <div className="metric-tile">
              <div className="metric-label">말하기 속도 (목표 75~120)</div>
              <div className="metric-value">{analysis.wpm} <span style={{ fontSize: 12 }}>WPM</span></div>
              <div className="metric-sub">총 {analysis.wordCount}단어 / {analysis.durationSeconds}초</div>
            </div>
            <div className="metric-tile">
              <div className="metric-label">최장 침묵 / 멈춤</div>
              <div className="metric-value">{analysis.longestSilenceSec}s</div>
              <div className="metric-sub">2.5초 이상 멈춤 {analysis.pauseCount}회</div>
            </div>
            <div className="metric-tile">
              <div className="metric-label">사용한 필러</div>
              <div className="metric-value">{analysis.matchedFillers.length}개</div>
              <div className="metric-sub">
                {analysis.matchedFillers.slice(0, 2).join(', ') || '필러 미감지'}
              </div>
            </div>
            <div className="metric-tile">
              <div className="metric-label">AL 연결어</div>
              <div className="metric-value">{analysis.matchedMarkers.length}개</div>
              <div className="metric-sub">
                {analysis.matchedMarkers.slice(0, 2).join(', ') || '연결어 추가 필요'}
              </div>
            </div>
          </div>

          <div className="alert-box alert-info" style={{ marginTop: 12 }}>
            <strong>시제 점검:</strong> {analysis.tenseFeedback}
          </div>

          <div className="stack-sm" style={{ marginTop: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
              느린 화자 AL 도약 피드백
            </div>
            {analysis.tips.map((tip, idx) => (
              <div
                key={idx}
                style={{
                  fontSize: 13,
                  color: 'var(--text-secondary)',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-subtle)',
                }}
              >
                • {tip}
              </div>
            ))}
          </div>

          {onSelectCause && (() => {
            const suggested = suggestCauseFromAnalysis(analysis);
            const activeInfo = selectedCause ? SAIL_CAUSE_MAP[selectedCause] : null;
            return (
              <div className="cause-box">
                <div className="row-between">
                  <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                    발화 약점 원인 태그 (원클릭 기록)
                  </span>
                  {selectedCause && (
                    <span className="tag tag-accent">{activeInfo?.label}</span>
                  )}
                </div>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                  가장 아쉬웠던 1가지를 눌러 두면 홈에서 약점별 모아보기를 할 수 있어요.
                </p>
                <div className="cause-chips">
                  {SAIL_CAUSES.map((c) => {
                    const isActive = selectedCause === c.key;
                    const isSuggested = !selectedCause && suggested === c.key;
                    return (
                      <button
                        key={c.key}
                        type="button"
                        className={`cause-chip ${isActive ? 'active' : ''} ${isSuggested ? 'suggested' : ''}`}
                        onClick={() => onSelectCause(isActive ? '' : c.key)}
                      >
                        {c.label}
                        {isSuggested && <span className="cause-suggest-pill">추천</span>}
                      </button>
                    );
                  })}
                </div>
                {activeInfo && (
                  <div className="cause-tip">
                    <strong>{activeInfo.label} 팁 ·</strong> {activeInfo.tip}
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}

      {/* Gemini AI Deep Evaluation Card */}
      {aiResult && (
        <section className="card" style={{ borderColor: 'rgba(217,104,49,0.35)' }}>
          <div className="row-between" style={{ marginBottom: 10 }}>
            <h3 className="section-title">
              <Wand2 size={17} color="#D96831" />
              Gemini AI 정밀 AL 교정
            </h3>
            <span className="tag tag-accent">AI 예상 {aiResult.estimatedGrade}</span>
          </div>
          <p style={{ fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.6 }}>
            {aiResult.summaryKo}
          </p>

          {Array.isArray(aiResult.grammarFixes) && aiResult.grammarFixes.length > 0 && (
            <div className="stack-sm" style={{ marginTop: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                시제 · 문법 · 어감 교정
              </div>
              {aiResult.grammarFixes.map((fix, i) => (
                <div key={i} className="step-card">
                  <div className="en-text" style={{ fontSize: 12.5, color: 'var(--danger)', textDecoration: 'line-through' }}>
                    {fix.before}
                  </div>
                  <div className="en-text" style={{ fontSize: 13, fontWeight: 700, color: 'var(--success)', marginTop: 2 }}>
                    → {fix.after}
                  </div>
                  <div className="step-card-tip">{fix.reasonKo}</div>
                </div>
              ))}
            </div>
          )}

          {aiResult.slowSpeakerRewrite && (
            <div style={{ marginTop: 14 }}>
              <div className="row-between" style={{ marginBottom: 6 }}>
                <span style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                  내 이야기 기반 AL 자연 리라이팅
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => speakEnglish(aiResult.slowSpeakerRewrite, { rate: settings?.ttsRate || 0.9 })}
                >
                  <Volume2 size={14} />
                  느리게 듣기
                </button>
              </div>
              <div className="step-card-example" style={{ marginTop: 0, lineHeight: 1.65 }}>
                {aiResult.slowSpeakerRewrite}
              </div>
            </div>
          )}

          {aiResult.nextActionKo && (
            <div className="alert-box alert-success" style={{ marginTop: 12 }}>
              <strong>다음 녹음 원포인트 미션:</strong> {aiResult.nextActionKo}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
