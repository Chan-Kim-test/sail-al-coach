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
import { evaluateWithGemini, transcribeAudioWithGemini } from '../utils/geminiService';
import {
  SAIL_CAUSES,
  SAIL_CAUSE_MAP,
  suggestCauseFromAnalysis,
} from '../utils/storage';
import {
  appendFinalTranscript,
  getSttErrorInfo,
  hasWebSpeechSupport,
  isAndroidUserAgent,
  loadSavedCaptureMode,
  pickSupportedAudioMimeType,
  saveCaptureMode,
} from '../utils/sttHelper';
import { speakEnglish, stopSpeaking } from '../utils/tts';

const SAIL_COMPETENCY_META = [
  { key: 'fluency', label: 'Fluency', ko: '유창성 · 멈춤/반복' },
  { key: 'grammar', label: 'Grammar', ko: '문법 정확도' },
  { key: 'vocabulary', label: 'Vocabulary', ko: '어휘 · 표현력' },
  { key: 'coherence', label: 'Coherence', ko: '논리 · 전환어' },
];

const SAIL_ERROR_META = [
  { key: 'tense', label: 'Tense', ko: '시제' },
  { key: 'svAgreement', label: 'S-V agreement', ko: '수 일치' },
  { key: 'plurals', label: 'Plurals', ko: '복수형 -s' },
  { key: 'prepositions', label: 'Prepositions', ko: '전치사' },
  { key: 'articles', label: 'Articles', ko: '관사 a/the' },
];

const TIMER_LIMIT_KEY = 'sail_coach_timer_limit_v1';
const ALLOWED_TIMER_LIMITS = [75, 90, 105, 120];
const TIMER_PRESETS = [
  { sec: 75, label: '1:15 (SAIL 완주)' },
  { sec: 90, label: '1:30 (Q14·15)' },
  { sec: 105, label: '1:45 (여유)' },
  { sec: 120, label: '2:00 (최대)' },
];

function loadSavedTimerLimit(fallback = 75) {
  try {
    const raw = Number(window.localStorage.getItem(TIMER_LIMIT_KEY));
    if (ALLOWED_TIMER_LIMITS.includes(raw)) return raw;
  } catch {
    // ignore
  }
  return ALLOWED_TIMER_LIMITS.includes(fallback) ? fallback : 75;
}

const AUDIO_EVAL_STORAGE_KEY = 'sail_coach_audio_eval_v1';

function loadSavedAudioEvalPref() {
  try {
    const raw = window.localStorage.getItem(AUDIO_EVAL_STORAGE_KEY);
    if (raw === '0' || raw === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

function isErrorClean(text) {
  const s = String(text || '').trim();
  return s.startsWith('양호') || s.startsWith('없음') || s.startsWith('문제 없음');
}

function getLevelStyle(level) {
  const lv = String(level || '').trim();
  if (lv === 'AL') {
    return { color: 'var(--success)', background: 'var(--success-soft)' };
  }
  if (lv === 'IH+') {
    return { color: 'var(--accent, #2563eb)', background: 'rgba(37, 99, 235, 0.1)' };
  }
  return { color: '#b45309', background: 'rgba(217, 119, 6, 0.14)' };
}

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getSttStatusLabel(status) {
  switch (status) {
    case 'starting':
      return '마이크 연결 중...';
    case 'listening':
      return '마이크 듣는 중 · 영어로 말씀해 주세요';
    case 'hearing':
      return '영어 음성 인식 중!';
    case 'restarting':
      return '다음 문장 대기 중...';
    case 'error':
      return '음성인식 오류';
    default:
      return '실시간 STT 작동 중';
  }
}

export default function SpeechRecorderPanel({
  question,
  settings,
  customKeyword = '',
  officialWeaknessContext = '',
  maxSeconds = 75,
  compact = false,
  selectedCause = '',
  onSelectCause,
  onSaveResult,
  onToast,
}) {
  const speechSupported = hasWebSpeechSupport();
  const isAndroid = isAndroidUserAgent();
  const initialCaptureMode = loadSavedCaptureMode(speechSupported);

  const [captureMode, setCaptureMode] = useState(initialCaptureMode);
  const [timerLimit, setTimerLimit] = useState(() => loadSavedTimerLimit(maxSeconds));
  const [audioEvalEnabled, setAudioEvalEnabled] = useState(() => loadSavedAudioEvalPref());
  const [isRecording, setIsRecording] = useState(false);
  const [sttStatus, setSttStatus] = useState('idle');
  const [elapsed, setElapsed] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [audioUrl, setAudioUrl] = useState(null);
  const [volumePct, setVolumePct] = useState(0);
  const [longestSilence, setLongestSilence] = useState(0);
  const [sttNotice, setSttNotice] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [aiResult, setAiResult] = useState(null);
  const [aiError, setAiError] = useState('');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);

  const captureModeRef = useRef(initialCaptureMode);
  const timerLimitRef = useRef(timerLimit);
  const recognitionRef = useRef(null);

  const handleSelectTimerLimit = (sec) => {
    setTimerLimit(sec);
    timerLimitRef.current = sec;
    try {
      window.localStorage.setItem(TIMER_LIMIT_KEY, String(sec));
    } catch {
      // ignore
    }
  };

  const handleToggleAudioEval = (checked) => {
    const next = Boolean(checked);
    setAudioEvalEnabled(next);
    try {
      window.localStorage.setItem(AUDIO_EVAL_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };
  const mediaRecorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const silenceTimerRef = useRef(null);
  const sttRestartTimerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const rafRef = useRef(null);
  const isRecordingRef = useRef(false);
  const mountedRef = useRef(true);
  const aiResultRef = useRef(null);
  const lastAnalyzedTextRef = useRef('');

  // Silence & STT tracking refs
  const silenceStartRef = useRef(null);
  const longestSilenceRef = useRef(0);
  const pauseCountRef = useRef(0);
  const inPauseRef = useRef(false);
  const isSpeechActiveRef = useRef(false);
  const lastSpeechActivityRef = useRef(0);
  const fatalSttErrorRef = useRef(false);
  const finalTranscriptRef = useRef('');
  const interimTranscriptRef = useRef('');
  const elapsedRef = useRef(0);
  const recordedDurationRef = useRef(0);
  const audioBlobRef = useRef(null);
  const audioMimeRef = useRef('audio/webm');
  const audioUrlRef = useRef(null);

  const stopStreamAndAudioCtx = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // Ignore track stop errors
        }
      });
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  const stopAllResources = ({ discardAudio = false } = {}) => {
    isRecordingRef.current = false;
    isSpeechActiveRef.current = false;

    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (silenceTimerRef.current) {
      clearInterval(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
    if (sttRestartTimerRef.current) {
      clearTimeout(sttRestartTimerRef.current);
      sttRestartTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }

    if (recognitionRef.current) {
      const rec = recognitionRef.current;
      recognitionRef.current = null;
      rec.onstart = null;
      rec.onaudiostart = null;
      rec.onspeechstart = null;
      rec.onspeechend = null;
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      try {
        if (discardAudio && typeof rec.abort === 'function') {
          rec.abort();
        } else {
          rec.stop();
        }
      } catch {
        // Ignore stop errors when already inactive
      }
    }

    const mr = mediaRecorderRef.current;
    if (mr) {
      mediaRecorderRef.current = null;
      if (discardAudio) {
        mr.ondataavailable = null;
        mr.onstop = null;
      }
      if (mr.state !== 'inactive') {
        try {
          mr.stop();
        } catch {
          // Ignore MediaRecorder stop errors
        }
      } else {
        stopStreamAndAudioCtx();
      }
      if (discardAudio) {
        stopStreamAndAudioCtx();
      }
    } else {
      stopStreamAndAudioCtx();
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopAllResources({ discardAudio: true });
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
    lastAnalyzedTextRef.current = text;
    setAnalysis(res);
    onSaveResult?.({
      id: `rec-${Date.now()}`,
      questionId: question?.id,
      topic: question?.topic || question?.category,
      date: new Date().toISOString().slice(0, 10),
      transcript: text,
      audioUrl: audioUrlRef.current,
      ...res,
    });
    return res;
  };

  const handleGeminiTranscribe = async (blobOverride, mimeOverride, durOverride) => {
    const targetBlob = blobOverride || audioBlobRef.current;
    const targetMime = mimeOverride || audioMimeRef.current || targetBlob?.type;
    if (!targetBlob || targetBlob.size <= 0) {
      onToast?.('먼저 음성을 녹음해 주세요.');
      return;
    }
    if (!settings?.geminiApiKey?.trim()) {
      onToast?.('AI·업데이트 탭에서 무료 Gemini API 키를 입력하면 녹음 음성을 자동 받아쓰기할 수 있어요.');
      return;
    }
    setIsTranscribing(true);
    setSttNotice('Gemini AI가 녹음 음성을 영어로 받아적는 중...');
    try {
      const res = await transcribeAudioWithGemini({
        audioBlob: targetBlob,
        mimeType: targetMime,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
      });
      if (!mountedRef.current) return;
      if (res.transcript) {
        finalTranscriptRef.current = res.transcript;
        setTranscript(res.transcript);
        setSttNotice('');
        const dur =
          durOverride !== undefined
            ? durOverride
            : recordedDurationRef.current || elapsedRef.current;
        runLocalDiagnostics(res.transcript, dur);
        onToast?.('Gemini AI 음성 받아쓰기 & 진단 완료!');
      } else {
        setSttNotice(res.noteKo || '녹음에서 영어 음성이 감지되지 않았습니다.');
      }
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err?.message || 'Gemini 음성 받아쓰기에 실패했습니다.';
      setSttNotice(msg);
      onToast?.(msg);
    } finally {
      if (mountedRef.current) {
        setIsTranscribing(false);
      }
    }
  };

  const stopRecordingFlow = () => {
    if (!isRecordingRef.current) return;
    const activeMode = captureModeRef.current;
    const dur = elapsedRef.current;
    recordedDurationRef.current = dur;

    if (activeMode === 'audio') {
      isRecordingRef.current = false;
      setIsRecording(false);
      setVolumePct(0);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const mr = mediaRecorderRef.current;
      if (mr && mr.state !== 'inactive') {
        try {
          mr.stop();
        } catch {
          stopStreamAndAudioCtx();
        }
      } else {
        stopStreamAndAudioCtx();
      }
      return;
    }

    const finalText = appendFinalTranscript(
      finalTranscriptRef.current,
      interimTranscriptRef.current
    );
    stopAllResources({ discardAudio: false });
    setIsRecording(false);
    setSttStatus(fatalSttErrorRef.current ? 'error' : 'idle');
    interimTranscriptRef.current = '';
    setInterimText('');

    if (finalText) {
      finalTranscriptRef.current = finalText;
      setTranscript(finalText);
      runLocalDiagnostics(finalText, dur);
    } else if (!fatalSttErrorRef.current) {
      setSttNotice(
        '인식된 영어 음성이 없습니다. Chrome 마이크 권한을 확인하고 마이크 가까이에서 영어로 말하거나, 위 "녹음 + AI 받아쓰기" 모드로 전환해 보세요.'
      );
    }
  };

  const startSttRecording = () => {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      stopAllResources({ discardAudio: true });
      setIsRecording(false);
      setSttStatus('error');
      setSttNotice(
        '이 브라우저는 실시간 STT를 지원하지 않습니다. 위 "녹음 + AI 받아쓰기" 모드를 사용해 주세요.'
      );
      return;
    }

    setSttStatus('starting');
    silenceStartRef.current = Date.now();

    const launchSpeechSession = () => {
      if (!isRecordingRef.current || fatalSttErrorRef.current || !mountedRef.current) return;
      const RecCtor = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!RecCtor) return;

      const rec = new RecCtor();
      rec.lang = 'en-US';
      rec.continuous = !isAndroid;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      rec.onstart = () => {
        if (!mountedRef.current || !isRecordingRef.current) return;
        setSttStatus((prev) => (prev === 'hearing' ? prev : 'listening'));
      };

      rec.onaudiostart = () => {
        if (!mountedRef.current || !isRecordingRef.current) return;
        setSttStatus((prev) => (prev === 'hearing' ? prev : 'listening'));
      };

      rec.onspeechstart = () => {
        isSpeechActiveRef.current = true;
        lastSpeechActivityRef.current = Date.now();
        silenceStartRef.current = null;
        inPauseRef.current = false;
        if (mountedRef.current) {
          setSttStatus('hearing');
        }
      };

      rec.onspeechend = () => {
        isSpeechActiveRef.current = false;
        if (!silenceStartRef.current) {
          silenceStartRef.current = Date.now();
        }
        if (mountedRef.current && isRecordingRef.current) {
          setSttStatus('listening');
        }
      };

      rec.onresult = (event) => {
        if (!mountedRef.current) return;
        let interim = '';
        let addedFinal = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const piece = event.results[i]?.[0]?.transcript || '';
          if (event.results[i].isFinal) {
            addedFinal = appendFinalTranscript(addedFinal, piece);
          } else {
            interim += piece;
          }
        }

        lastSpeechActivityRef.current = Date.now();
        silenceStartRef.current = null;
        inPauseRef.current = false;
        setSttStatus('hearing');
        setSttNotice((prev) =>
          prev && prev.includes('영어 음성이 감지되지 않았습니다') ? '' : prev
        );

        if (addedFinal) {
          finalTranscriptRef.current = appendFinalTranscript(
            finalTranscriptRef.current,
            addedFinal
          );
          setTranscript(finalTranscriptRef.current);
        }

        const cleanInterim = interim.replace(/\s+/g, ' ').trim();
        interimTranscriptRef.current = cleanInterim;
        setInterimText(cleanInterim);
      };

      rec.onerror = (ev) => {
        if (!mountedRef.current) return;
        const info = getSttErrorInfo(ev?.error);
        if (info.fatal) {
          fatalSttErrorRef.current = true;
          stopAllResources({ discardAudio: true });
          setIsRecording(false);
          setSttStatus('error');
          setSttNotice(info.message);
          return;
        }
        if (info.message) {
          setSttNotice(info.message);
        }
      };

      rec.onend = () => {
        if (!mountedRef.current) return;
        if (interimTranscriptRef.current) {
          finalTranscriptRef.current = appendFinalTranscript(
            finalTranscriptRef.current,
            interimTranscriptRef.current
          );
          interimTranscriptRef.current = '';
          setTranscript(finalTranscriptRef.current);
          setInterimText('');
        }

        if (isRecordingRef.current && !fatalSttErrorRef.current) {
          setSttStatus('restarting');
          sttRestartTimerRef.current = setTimeout(() => {
            if (isRecordingRef.current && !fatalSttErrorRef.current && mountedRef.current) {
              launchSpeechSession();
            }
          }, isAndroid ? 220 : 120);
        }
      };

      try {
        rec.start();
        recognitionRef.current = rec;
      } catch {
        fatalSttErrorRef.current = true;
        stopAllResources({ discardAudio: true });
        setIsRecording(false);
        setSttStatus('error');
        setSttNotice(
          '실시간 STT를 시작하지 못했습니다. 위 "녹음 + AI 받아쓰기" 모드로 전환해서 사용해 주세요.'
        );
      }
    };

    // Start synchronously within click handler to preserve mobile Chrome user activation
    launchSpeechSession();

    silenceTimerRef.current = setInterval(() => {
      if (!isRecordingRef.current || !mountedRef.current) return;
      const now = Date.now();
      const recentResult =
        lastSpeechActivityRef.current > 0 && now - lastSpeechActivityRef.current <= 1800;
      const speakingNow = isSpeechActiveRef.current && recentResult;

      if (elapsedRef.current >= 1 && !speakingNow) {
        if (!silenceStartRef.current) {
          silenceStartRef.current = now;
        }
        const gapSec = (now - silenceStartRef.current) / 1000;
        if (gapSec > longestSilenceRef.current) {
          longestSilenceRef.current = gapSec;
          setLongestSilence(Number(gapSec.toFixed(1)));
        }
        if (gapSec >= 2.5 && !inPauseRef.current) {
          inPauseRef.current = true;
          pauseCountRef.current += 1;
        }
      } else if (speakingNow) {
        silenceStartRef.current = null;
        inPauseRef.current = false;
      }
    }, 250);
  };

  const startAudioRecording = async () => {
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('이 브라우저는 오디오 녹음을 지원하지 않습니다.');
      }

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      }

      if (!isRecordingRef.current || !mountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;

      chunksRef.current = [];
      const preferredMime = pickSupportedAudioMimeType();
      let mr;
      if (preferredMime) {
        try {
          mr = new MediaRecorder(stream, {
            mimeType: preferredMime,
            audioBitsPerSecond: 32000,
          });
        } catch {
          mr = new MediaRecorder(stream);
        }
      } else {
        mr = new MediaRecorder(stream);
      }

      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };

      mr.onstop = () => {
        mediaRecorderRef.current = null;
        stopStreamAndAudioCtx();
        if (!mountedRef.current) return;

        const actualMime =
          mr.mimeType || preferredMime || chunksRef.current[0]?.type || 'audio/webm';
        if (chunksRef.current.length > 0) {
          const blob = new Blob(chunksRef.current, { type: actualMime });
          audioBlobRef.current = blob;
          audioMimeRef.current = actualMime;
          if (audioUrlRef.current) {
            URL.revokeObjectURL(audioUrlRef.current);
          }
          const url = URL.createObjectURL(blob);
          audioUrlRef.current = url;
          setAudioUrl(url);

          if (settings?.geminiApiKey?.trim() && blob.size > 0) {
            handleGeminiTranscribe(blob, actualMime, recordedDurationRef.current);
          } else {
            setSttNotice(
              '녹음이 완료되었습니다. 다시 듣거나 아래 입력창에 텍스트를 적고 진단하세요. (AI·업데이트 탭에 무료 Gemini API 키를 넣으면 녹음 즉시 자동 받아쓰기가 실행됩니다.)'
            );
          }
        } else {
          setSttNotice('녹음된 오디오 데이터가 비어 있습니다. 마이크 상태를 확인해 주세요.');
        }
      };

      mr.start(250);
      mediaRecorderRef.current = mr;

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
          if (!isRecordingRef.current || !mountedRef.current) return;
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
            }
          } else {
            silenceStartRef.current = null;
            inPauseRef.current = false;
          }
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }
    } catch {
      if (!mountedRef.current) return;
      stopAllResources({ discardAudio: true });
      setIsRecording(false);
      setSttStatus('error');
      setSttNotice(
        '마이크 권한을 얻을 수 없습니다. Chrome 사이트 설정에서 마이크를 허용하거나 아래 텍스트 창에 직접 입력해 주세요.'
      );
    }
  };

  const handleModeChange = (nextMode) => {
    if (isRecording || isTranscribing) return;
    if (nextMode === 'stt' && !speechSupported) {
      onToast?.('이 브라우저에서는 실시간 STT가 지원되지 않아 녹음 + AI 받아쓰기 모드를 사용해 주세요.');
      return;
    }
    const saved = saveCaptureMode(nextMode);
    captureModeRef.current = saved;
    setCaptureMode(saved);
    setSttNotice('');
    setSttStatus('idle');
  };

  const startRecording = () => {
    if (isRecordingRef.current || isTranscribing) return;
    stopSpeaking();

    setSttNotice('');
    setAnalysis(null);
    lastAnalyzedTextRef.current = '';
    setAiResult(null);
    setAiError('');
    setElapsed(0);
    elapsedRef.current = 0;
    recordedDurationRef.current = 0;
    setTranscript('');
    finalTranscriptRef.current = '';
    setInterimText('');
    interimTranscriptRef.current = '';
    longestSilenceRef.current = 0;
    pauseCountRef.current = 0;
    setLongestSilence(0);
    setVolumePct(0);
    silenceStartRef.current = Date.now();
    inPauseRef.current = false;
    isSpeechActiveRef.current = false;
    lastSpeechActivityRef.current = 0;
    fatalSttErrorRef.current = false;

    audioBlobRef.current = null;
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setAudioUrl(null);

    isRecordingRef.current = true;
    setIsRecording(true);

    timerRef.current = setInterval(() => {
      elapsedRef.current += 1;
      setElapsed(elapsedRef.current);
      if (elapsedRef.current >= timerLimitRef.current) {
        stopRecordingFlow();
      }
    }, 1000);

    if (captureModeRef.current === 'stt') {
      startSttRecording();
    } else {
      setSttStatus('idle');
      startAudioRecording();
    }
  };

  const handleStopRecording = () => {
    stopRecordingFlow();
  };

  const handleReset = () => {
    if (isTranscribing) return;
    stopAllResources({ discardAudio: true });
    setIsRecording(false);
    setSttStatus('idle');
    setVolumePct(0);
    setElapsed(0);
    elapsedRef.current = 0;
    recordedDurationRef.current = 0;
    setTranscript('');
    finalTranscriptRef.current = '';
    setInterimText('');
    interimTranscriptRef.current = '';
    audioBlobRef.current = null;
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setAudioUrl(null);
    setLongestSilence(0);
    longestSilenceRef.current = 0;
    pauseCountRef.current = 0;
    inPauseRef.current = false;
    fatalSttErrorRef.current = false;
    setAnalysis(null);
    lastAnalyzedTextRef.current = '';
    setAiResult(null);
    setAiError('');
    setSttNotice('');
  };

  const handleGeminiGrade = async () => {
    setAiError('');
    const textToGrade = (transcript || finalTranscriptRef.current || '').trim();
    const hasAudio = Boolean(audioBlobRef.current && audioBlobRef.current.size > 0);
    const attachAudio = hasAudio && audioEvalEnabled;
    if (!textToGrade && !attachAudio) {
      runLocalDiagnostics('');
      return;
    }
    if (!settings?.geminiApiKey?.trim()) {
      const msg = 'AI·업데이트 탭에서 무료 Gemini API 키를 먼저 입력해 주세요.';
      setAiError(msg);
      onToast?.(msg);
      return;
    }
    const recordedDur = recordedDurationRef.current || elapsedRef.current;
    const currentAnalysis = textToGrade
      ? analysis && lastAnalyzedTextRef.current === textToGrade
        ? analysis
        : runLocalDiagnostics(textToGrade)
      : {
          wordCount: 0,
          wpm: 0,
          durationSeconds: recordedDur,
          longestSilenceSec: longestSilenceRef.current,
          pauseCount: pauseCountRef.current,
          matchedMarkers: [],
          stutterRepeats: [],
          repeatedWords: [],
        };
    if (!currentAnalysis) return;

    setIsAiLoading(true);
    try {
      const res = await evaluateWithGemini({
        question,
        transcript: textToGrade,
        metrics: currentAnalysis,
        apiKey: settings.geminiApiKey,
        model: settings.geminiModel,
        customKeyword,
        officialWeaknessContext,
        audioBlob: attachAudio ? audioBlobRef.current : null,
        audioMimeType: attachAudio ? audioMimeRef.current || audioBlobRef.current?.type || '' : '',
        attachAudio,
      });
      if (!mountedRef.current) return;
      if (!textToGrade && res.heardTranscript) {
        finalTranscriptRef.current = res.heardTranscript;
        setTranscript(res.heardTranscript);
        runLocalDiagnostics(res.heardTranscript, recordedDur);
      }
      setAiResult(res);
      setAiError('');
      const doneLabel = res._evaluationMode === 'audio' ? '음성 포함 AL 교정 완료!' : '정밀 AL 교정 완료!';
      onToast?.(
        res._fallbackFrom
          ? `${res._fallbackFrom} 한도/지연으로 ${res._usedModel}로 자동 전환해 ${doneLabel}`
          : `Gemini AI ${doneLabel} (${res._usedModel})`
      );
      setTimeout(() => {
        aiResultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 80);
    } catch (err) {
      if (!mountedRef.current) return;
      const msg = err?.message || 'AI 교정 요청에 실패했습니다.';
      setAiError(msg);
      onToast?.(msg);
    } finally {
      if (mountedRef.current) {
        setIsAiLoading(false);
      }
    }
  };

  const willSendAudio = Boolean(audioUrl && audioEvalEnabled);
  const timePct = Math.min(100, Math.round((elapsed / timerLimit) * 100));
  const liveText = `${transcript}${interimText ? ` ${interimText}` : ''}`.trim();

  return (
    <div className="stack-md">
      <div className={`recorder-box ${isRecording ? 'recording' : ''}`}>
        {/* Capture Mode Switcher */}
        <div className="recorder-mode-row" role="tablist" aria-label="음성 인식 모드">
          <button
            id="btn-mode-stt"
            type="button"
            role="tab"
            aria-selected={captureMode === 'stt'}
            className={`recorder-mode-btn ${captureMode === 'stt' ? 'active' : ''}`}
            disabled={isRecording || isTranscribing || !speechSupported}
            onClick={() => handleModeChange('stt')}
          >
            실시간 STT
          </button>
          <button
            id="btn-mode-audio"
            type="button"
            role="tab"
            aria-selected={captureMode === 'audio'}
            className={`recorder-mode-btn ${captureMode === 'audio' ? 'active' : ''}`}
            disabled={isRecording || isTranscribing}
            onClick={() => handleModeChange('audio')}
          >
            녹음 + AI 받아쓰기
          </button>
        </div>

        <div className="recorder-mode-hint">
          {captureMode === 'stt'
            ? isAndroid
              ? '마이크를 실시간 영어 인식에만 단독 연결합니다 (안드로이드 마이크 충돌 방지 · 오디오 파일은 남지 않음).'
              : '말하는 즉시 실시간으로 영어 문장을 받아적고 WPM·침묵을 진단합니다.'
            : settings?.geminiApiKey?.trim()
              ? '내 목소리를 녹음해 다시 듣고, Gemini AI가 실제 음성(발음·억양·말 꺾임)까지 직접 듣고 교정합니다.'
              : '내 목소리를 녹음해 끝음·시제를 다시 들을 수 있습니다. (AI 받아쓰기는 Gemini API 키 등록 시 자동 실행)'}
        </div>

        <div className="timer-row">
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', marginBottom: 4 }}>
              {isRecording ? (
                <span>
                  <span className="live-dot" />
                  {captureMode === 'stt'
                    ? `실시간 STT 인식 중 (${formatTime(timerLimit)} 목표)`
                    : `음성 녹음 중 (${formatTime(timerLimit)} 목표)`}
                </span>
              ) : (
                '답변 녹음 & AI STT 진단'
              )}
            </div>
            <div className={`timer-display ${isRecording ? 'recording' : ''}`}>
              {formatTime(elapsed)}
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-muted)', marginLeft: 6 }}>
                / {formatTime(timerLimit)}
              </span>
            </div>
            {isRecording && elapsed >= timerLimit - 5 && (
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--danger)', marginTop: 2 }}>
                ⏹️ 지금 문장 닫고 종료하세요!
              </div>
            )}
            {isRecording && elapsed >= timerLimit - 18 && elapsed < timerLimit - 5 && (
              <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--success)', marginTop: 2 }}>
                🎯 지금 &quot;So overall...&quot;로 마무리 타이밍!
              </div>
            )}
          </div>

          <div className="row">
            {!isRecording ? (
              <button
                id="btn-start-record"
                type="button"
                className="btn btn-accent"
                disabled={isTranscribing}
                onClick={startRecording}
              >
                <Mic size={17} />
                {captureMode === 'stt' ? 'STT 시작' : '녹음 시작'}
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
                disabled={isTranscribing}
                onClick={handleReset}
              >
                <RotateCcw size={16} />
              </button>
            )}
          </div>
        </div>

        <div className="row" style={{ gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
          {TIMER_PRESETS.map((preset) => (
            <button
              key={preset.sec}
              type="button"
              className={`btn btn-sm ${timerLimit === preset.sec ? 'btn-secondary' : 'btn-outline'}`}
              style={{ flex: 1, minWidth: 82, fontSize: 11.5, padding: '4px 6px' }}
              disabled={isRecording}
              onClick={() => handleSelectTimerLimit(preset.sec)}
            >
              {preset.label}
            </button>
          ))}
        </div>

        {/* Configurable timer progress + live status */}
        <div className="progress-track">
          <div className="progress-fill" style={{ width: `${timePct}%` }} />
        </div>

        {isRecording && captureMode === 'stt' && (
          <div className="stt-status-bar">
            <span className="stt-status-left">
              <span className={`stt-status-dot ${sttStatus === 'hearing' ? 'hearing' : ''}`} />
              {getSttStatusLabel(sttStatus)}
            </span>
            <span className="mono-num">최장 침묵 {longestSilence}s</span>
          </div>
        )}

        {isRecording && captureMode === 'audio' && (
          <div className="volume-bar-wrap">
            <span>입력 음량</span>
            <div className="volume-meter">
              <div className="volume-level" style={{ width: `${volumePct}%` }} />
            </div>
            <span className="mono-num">최장 침묵 {longestSilence}s</span>
          </div>
        )}

        {sttNotice && <div className="alert-box alert-warning" style={{ fontSize: 12 }}>{sttNotice}</div>}

        {/* Audio Playback & Gemini Transcription */}
        {audioUrl && !isRecording && (
          <div className="stack-sm" style={{ gap: 6 }}>
            <span className="field-label">내 녹음 다시 듣기 (끝음·시제 확인)</span>
            <audio controls src={audioUrl} />
            <button
              id="btn-gemini-transcribe"
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={isTranscribing}
              onClick={() => handleGeminiTranscribe()}
            >
              <Sparkles size={14} color="#D96831" />
              {isTranscribing ? 'Gemini 음성 받아쓰는 중...' : 'Gemini AI로 음성 받아쓰기'}
            </button>
            <label
              htmlFor="toggle-audio-eval"
              className="step-card"
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
                padding: '8px 10px',
                marginTop: 2,
                cursor: isAiLoading || isTranscribing ? 'not-allowed' : 'pointer',
              }}
            >
              <input
                id="toggle-audio-eval"
                type="checkbox"
                checked={audioEvalEnabled}
                disabled={isAiLoading || isTranscribing}
                onChange={(e) => handleToggleAudioEval(e.target.checked)}
                style={{ marginTop: 2, accentColor: '#D96831' }}
              />
              <span style={{ display: 'block', lineHeight: 1.4 }}>
                <strong style={{ fontSize: 12.5, color: 'var(--bg-navy)' }}>
                  🎙️ 녹음 음성 직접 분석 포함 (발음 · 억양 · 말 꺾임)
                </strong>
                <span
                  style={{
                    display: 'block',
                    fontSize: 11.5,
                    color: 'var(--text-secondary)',
                    marginTop: 2,
                  }}
                >
                  켜면 Gemini가 녹음 파일을 직접 듣고 발음·구어체 억양·중간 말 꺾임까지 교정합니다. (끄면 텍스트만 빠르게 교정)
                </span>
              </span>
            </label>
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
                disabled={isTranscribing}
                onClick={() => {
                  audioBlobRef.current = null;
                  audioMimeRef.current = '';
                  if (audioUrlRef.current) {
                    URL.revokeObjectURL(audioUrlRef.current);
                    audioUrlRef.current = null;
                  }
                  setAudioUrl(null);
                  setTranscript(question.sampleAL);
                  finalTranscriptRef.current = question.sampleAL;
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
            placeholder="위 버튼을 눌러 영어로 말하면 여기에 AI가 인식한 텍스트가 적힙니다. (마이크 없이 직접 입력해 진단해 볼 수도 있어요)"
            value={isRecording ? liveText : transcript}
            readOnly={isRecording}
            onChange={(e) => {
              finalTranscriptRef.current = e.target.value;
              setTranscript(e.target.value);
            }}
          />
        </div>

        {!isRecording && (
          <div className="row" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            <button
              id="btn-run-diagnostics"
              type="button"
              className="btn btn-primary"
              disabled={isTranscribing}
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
              disabled={isAiLoading || isTranscribing}
            >
              <Sparkles size={16} color="#D96831" />
              {isAiLoading
                ? willSendAudio
                  ? '음성·발음 분석 중...'
                  : 'AI 채점 중...'
                : willSendAudio
                  ? 'Gemini 음성 AL 교정'
                  : 'Gemini AL 교정'}
            </button>
          </div>
        )}

        {!isRecording && aiError && (
          <div className="alert-box alert-danger" id="ai-grade-error" style={{ fontSize: 12 }}>
            <strong>AI 교정 오류:</strong> {aiError}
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

          {Array.isArray(analysis.stutterRepeats) && analysis.stutterRepeats.length > 0 && (
            <div className="alert-box alert-warning" style={{ marginTop: 8, fontSize: 12.5 }}>
              <strong>연속 반복 감지:</strong> {analysis.stutterRepeats.join(', ')} — 다음 말 생각할 때 같은 단어 반복 대신 필러 1개로 넘어가세요.
            </div>
          )}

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
        <section
          ref={aiResultRef}
          className="card"
          id="gemini-ai-report"
          style={{ borderColor: 'rgba(217,104,49,0.35)' }}
        >
          <div className="row-between" style={{ marginBottom: 10 }}>
            <h3 className="section-title">
              <Wand2 size={17} color="#D96831" />
              Gemini AI 정밀 AL 교정
            </h3>
            <span className="tag tag-accent">AI 예상 {aiResult.estimatedGrade}</span>
          </div>
          {aiResult._usedModel && (
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: -6, marginBottom: 8, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <span>
                분석 모델: <code className="mono-num">{aiResult._usedModel}</code>
                {aiResult._fallbackFrom && (
                  <span> (자동 전환됨 · 기존 {aiResult._fallbackFrom})</span>
                )}
              </span>
              <span
                className={`tag ${aiResult._evaluationMode === 'audio' ? 'tag-accent' : ''}`}
                style={{ fontSize: 10.5, padding: '1px 7px' }}
              >
                {aiResult._evaluationMode === 'audio' ? '🎙️ 실제 음성 직접 분석' : '📝 텍스트 기반 분석'}
              </span>
            </div>
          )}
          <p style={{ fontSize: 13.5, color: 'var(--text-primary)', lineHeight: 1.6 }}>
            {aiResult.summaryKo}
          </p>

          {Array.isArray(aiResult.strengths) && aiResult.strengths.length > 0 && (
            <div className="stack-sm" style={{ marginTop: 12 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                잘한 점
              </div>
              {aiResult.strengths.map((item, i) => (
                <div
                  key={i}
                  style={{
                    fontSize: 13,
                    color: 'var(--text-secondary)',
                    padding: '7px 10px',
                    borderRadius: 8,
                    background: 'var(--success-soft)',
                  }}
                >
                  • {item}
                </div>
              ))}
            </div>
          )}

          {aiResult.audioFeedback && (
            <div className="stack-sm" style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                🎙️ 실제 음성 분석 (발음 · 억양 · 말 꺾임)
              </div>
              <div className="step-card" style={{ padding: '10px 12px', marginTop: 0 }}>
                <div className="stack-sm" style={{ gap: 8 }}>
                  {aiResult.audioFeedback.pronunciation && (
                    <div style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-primary)' }}>
                      <strong style={{ color: 'var(--bg-navy)' }}>발음 명료도 (-ed·-s·강세):</strong>{' '}
                      {aiResult.audioFeedback.pronunciation}
                    </div>
                  )}
                  {aiResult.audioFeedback.intonationTone && (
                    <div style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-primary)' }}>
                      <strong style={{ color: 'var(--bg-navy)' }}>억양 · 구어체 자연스러움:</strong>{' '}
                      {aiResult.audioFeedback.intonationTone}
                    </div>
                  )}
                  {aiResult.audioFeedback.deliveryHabit && (
                    <div style={{ fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-primary)' }}>
                      <strong style={{ color: 'var(--bg-navy)' }}>말 꺾임(false start) · 호흡:</strong>{' '}
                      {aiResult.audioFeedback.deliveryHabit}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {aiResult.competencies && (
            <div className="stack-sm" style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                SAIL 공식 4대 영역 진단
              </div>
              <div className="stack-sm" style={{ gap: 6 }}>
                {SAIL_COMPETENCY_META.map(({ key, label, ko }) => {
                  const comp = aiResult.competencies[key];
                  if (!comp) return null;
                  const lvStyle = getLevelStyle(comp.level);
                  return (
                    <div
                      key={key}
                      className="step-card"
                      style={{ padding: '8px 10px', marginTop: 0 }}
                    >
                      <div className="row-between" style={{ gap: 8 }}>
                        <span style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--bg-navy)' }}>
                          {label}{' '}
                          <span style={{ fontWeight: 500, color: 'var(--text-muted)', fontSize: 11.5 }}>
                            ({ko})
                          </span>
                        </span>
                        <span
                          style={{
                            ...lvStyle,
                            fontSize: 11,
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: 999,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {comp.level}
                        </span>
                      </div>
                      {comp.commentKo && (
                        <div className="step-card-tip" style={{ marginTop: 4 }}>
                          {comp.commentKo}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {aiResult.errorAnalysis && (
            <div className="stack-sm" style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                SAIL 5대 핵심 오류 체크
              </div>
              <div className="stack-sm" style={{ gap: 5 }}>
                {SAIL_ERROR_META.map(({ key, label, ko }) => {
                  const val = String(aiResult.errorAnalysis[key] || '양호');
                  const clean = isErrorClean(val);
                  return (
                    <div
                      key={key}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 8,
                        padding: '7px 10px',
                        borderRadius: 8,
                        fontSize: 12.5,
                        lineHeight: 1.45,
                        background: clean ? 'var(--success-soft)' : 'rgba(217, 119, 6, 0.1)',
                        color: 'var(--text-primary)',
                      }}
                    >
                      <span aria-hidden="true">{clean ? '✅' : '⚠️'}</span>
                      <span>
                        <strong style={{ color: 'var(--bg-navy)' }}>{label}</strong>{' '}
                        <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>({ko})</span>
                        : {val}
                      </span>
                    </div>
                  );
                })}
              </div>
              {(!isErrorClean(aiResult.errorAnalysis.articles) ||
                !isErrorClean(aiResult.errorAnalysis.prepositions)) && (
                <div className="alert-box alert-warning" style={{ fontSize: 12, marginTop: 8 }}>
                  🎯 관사·전치사 입버릇 교정 미션: 위에서 틀린 구(Chunk) 2~3개를 소리 내어 5번 반복한 뒤, 바로 같은 문제를 1번 더 녹음해 &apos;양호&apos;를 띄워보세요!
                </div>
              )}
            </div>
          )}

          <div className="stack-sm" style={{ marginTop: 14 }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
              시제 · 문법 · 어감 교정
            </div>
            {Array.isArray(aiResult.grammarFixes) && aiResult.grammarFixes.length > 0 ? (
              aiResult.grammarFixes.map((fix, i) => (
                <div key={i} className="step-card">
                  {fix.errorType && (
                    <span
                      style={{
                        display: 'inline-block',
                        fontSize: 10.5,
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                        marginBottom: 4,
                        background: 'var(--bg-subtle)',
                        color: 'var(--bg-navy)',
                      }}
                    >
                      {fix.errorType}
                    </span>
                  )}
                  <div className="en-text" style={{ fontSize: 12.5, color: 'var(--danger)', textDecoration: 'line-through' }}>
                    {fix.before}
                  </div>
                  <div className="en-text" style={{ fontSize: 13, fontWeight: 700, color: 'var(--success)', marginTop: 2 }}>
                    → {fix.after}
                  </div>
                  <div className="step-card-tip">{fix.reasonKo}</div>
                </div>
              ))
            ) : (
              <div
                style={{
                  fontSize: 12.5,
                  color: 'var(--text-secondary)',
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-subtle)',
                }}
              >
                문법적으로 큰 오류 없이 안정적으로 발화했습니다. 아래 AL 리라이팅으로 문장 연결을 확장해 보세요.
              </div>
            )}
          </div>

          {Array.isArray(aiResult.recommendedFillers) && aiResult.recommendedFillers.length > 0 && (
            <div className="stack-sm" style={{ marginTop: 14 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--bg-navy)' }}>
                💬 이 답변에 어울리는 자연스러운 필러 추천
              </div>
              <div className="stack-sm" style={{ gap: 6 }}>
                {aiResult.recommendedFillers.map((item, idx) => (
                  <div key={idx} className="step-card" style={{ padding: '8px 10px', marginTop: 0 }}>
                    <div className="row-between" style={{ gap: 8 }}>
                      <strong className="en-text" style={{ fontSize: 13, color: 'var(--bg-navy)' }}>
                        {item.phrase}
                      </strong>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        style={{ padding: '3px 8px', fontSize: 11.5 }}
                        onClick={() => speakEnglish(item.phrase, { rate: settings?.ttsRate || 0.9 })}
                      >
                        <Volume2 size={13} />
                        듣기
                      </button>
                    </div>
                    {item.whereKo && (
                      <div className="step-card-tip" style={{ marginTop: 3 }}>
                        {item.whereKo}
                      </div>
                    )}
                    {item.exampleEn && (
                      <div className="en-text" style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 3 }}>
                        예: {item.exampleEn}
                      </div>
                    )}
                  </div>
                ))}
              </div>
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
