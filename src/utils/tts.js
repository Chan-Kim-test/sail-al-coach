// Robust English TTS wrapper around the Web Speech API.
// Hardened for Android Chrome / PWA where speechSynthesis often stays silent because:
//  - getVoices() is empty until the 'voiceschanged' event fires
//  - cancel() immediately followed by speak() drops the new utterance
//  - the engine can get stuck in a paused state
//  - long utterances (> ~15 s) are cut off silently
//  - utterance objects can be garbage-collected before playback
//  - speech outside a user gesture (setTimeout auto-play) may be blocked

import { Capacitor, registerPlugin } from '@capacitor/core';

const NativeTts = registerPlugin('NativeTts');

const START_WATCHDOG_MS = 3000;
const NATIVE_WATCHDOG_MS = 6000;
const VOICE_WAIT_MS = 1500;
const CANCEL_GAP_MS = 80;
const MAX_CHUNK_CHARS = 180;
const KEEPALIVE_MS = 9000;

let cachedVoices = [];
let voicesPromise = null;
let errorHandler = null;
let unlocked = false;
let session = 0;
const liveRefs = { utterance: null }; // module-level ref prevents GC before playback
let keepAliveTimer = null;
let watchdogTimer = null;
let nativeListenersReady = false;
let activeNative = null;

function shouldUseNativeTTS() {
  try {
    return (
      typeof window !== 'undefined' &&
      Capacitor.isNativePlatform() &&
      Capacitor.getPlatform() === 'android'
    );
  } catch {
    return false;
  }
}

function hasWebSpeech() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export function isTTSSupported() {
  return shouldUseNativeTTS() || hasWebSpeech();
}

/** Register a global handler (e.g. App toast) for TTS failures. */
export function setTTSErrorHandler(fn) {
  errorHandler = typeof fn === 'function' ? fn : null;
}

export const TTS_HELP_MESSAGE =
  '음성이 안 나오면: ① 휴대폰 미디어 볼륨을 올리고 무음/방해금지 해제 ② 설정 → 일반(관리) → 텍스트 음성 변환(TTS) 출력에서 "Google 음성 인식 및 합성" 엔진 선택 + 영어(미국) 음성 데이터 설치 ③ 앱을 새로고침 후 다시 시도해 주세요.';

function reportError(message, onError) {
  if (onError) onError(message);
  if (errorHandler) errorHandler(message);
}

function readVoices() {
  try {
    const list = window.speechSynthesis.getVoices() || [];
    if (list.length) cachedVoices = list;
  } catch {
    // ignore
  }
  return cachedVoices;
}

/** Resolve the voice list, waiting for 'voiceschanged' (up to ~1.5 s) on first use. */
export function ensureVoices() {
  if (shouldUseNativeTTS() || !hasWebSpeech()) return Promise.resolve([]);
  if (readVoices().length) return Promise.resolve(cachedVoices);
  if (voicesPromise) return voicesPromise;

  voicesPromise = new Promise((resolve) => {
    const synth = window.speechSynthesis;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearInterval(poll);
      clearTimeout(timer);
      try {
        synth.removeEventListener?.('voiceschanged', finish);
      } catch {
        // ignore
      }
      voicesPromise = null;
      resolve(readVoices());
    };
    const poll = setInterval(() => {
      if (readVoices().length) finish();
    }, 150);
    const timer = setTimeout(finish, VOICE_WAIT_MS);
    try {
      synth.addEventListener?.('voiceschanged', finish);
    } catch {
      // ignore
    }
  });
  return voicesPromise;
}

export function pickEnglishVoice(voices = cachedVoices) {
  if (!voices || !voices.length) return null;
  const norm = (l) => String(l || '').replace('_', '-').toLowerCase();
  const enUS = voices.filter((v) => norm(v.lang) === 'en-us');
  return (
    enUS.find((v) => /google|natural|samantha|aria|jenny/i.test(v.name)) ||
    enUS.find((v) => v.localService) ||
    enUS[0] ||
    voices.find((v) => norm(v.lang).startsWith('en-gb')) ||
    voices.find((v) => norm(v.lang).startsWith('en')) ||
    null
  );
}

/** Split long text into sentence chunks (Chrome cuts off utterances longer than ~15 s). */
export function splitIntoChunks(text, maxLen = MAX_CHUNK_CHARS) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+["')\]]*|[^.!?]+$/g) || [clean];
  const chunks = [];
  let buf = '';
  const pushPiece = (piece) => {
    if ((buf + ' ' + piece).trim().length <= maxLen) {
      buf = (buf + ' ' + piece).trim();
    } else {
      if (buf) chunks.push(buf);
      buf = piece;
    }
  };
  for (const raw of sentences) {
    const s = raw.trim();
    if (!s) continue;
    if (s.length <= maxLen) {
      pushPiece(s);
      continue;
    }
    // Very long sentence: split on commas, then on words.
    for (const part of s.split(/(?<=,)\s+/)) {
      if (part.length <= maxLen) {
        pushPiece(part);
      } else {
        for (const w of part.split(' ')) pushPiece(w);
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

function clearTimers() {
  if (keepAliveTimer) {
    clearInterval(keepAliveTimer);
    keepAliveTimer = null;
  }
  if (watchdogTimer) {
    clearTimeout(watchdogTimer);
    watchdogTimer = null;
  }
}

function matchesNativeId(eventId, targetId) {
  if (!targetId) return false;
  const id = String(eventId || '');
  return id === targetId || id.startsWith(`${targetId}-p`);
}

function ensureNativeListeners() {
  if (nativeListenersReady || !shouldUseNativeTTS()) return;
  nativeListenersReady = true;

  NativeTts.addListener('ttsStart', (e) => {
    const cur = activeNative;
    if (!cur || cur.finished || !matchesNativeId(e?.utteranceId, cur.id)) return;
    if (!cur.started) {
      cur.started = true;
      if (cur.session === session && watchdogTimer) {
        clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      cur.onStart?.();
    }
  }).catch(() => {});

  NativeTts.addListener('ttsDone', (e) => {
    const cur = activeNative;
    if (!cur || cur.finished || String(e?.utteranceId || '') !== cur.id) return;
    cur.finish();
  }).catch(() => {});

  NativeTts.addListener('ttsError', (e) => {
    const cur = activeNative;
    if (!cur || cur.finished || !matchesNativeId(e?.utteranceId, cur.id)) return;
    const code = e?.code !== undefined ? ` (code=${e.code})` : '';
    cur.fail(`음성 재생 오류${code}. ${TTS_HELP_MESSAGE}`);
  }).catch(() => {});
}

export function stopSpeaking() {
  session += 1;
  clearTimers();
  liveRefs.utterance = null;
  if (shouldUseNativeTTS()) {
    activeNative = null;
    NativeTts.stop().catch(() => {});
    return;
  }
  if (hasWebSpeech()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

/**
 * Prime the speech engine inside a user gesture so later (timer-driven) speech is allowed.
 * Safe to call many times; only the first call does work.
 */
export function unlockTTS() {
  if (shouldUseNativeTTS() || unlocked || !hasWebSpeech()) return;
  unlocked = true;
  try {
    const synth = window.speechSynthesis;
    synth.resume();
    const u = new SpeechSynthesisUtterance(' ');
    u.volume = 0;
    u.lang = 'en-US';
    liveRefs.utterance = u;
    synth.speak(u);
  } catch {
    // ignore
  }
  ensureVoices();
}

/** Install one-time listeners that unlock TTS on the first user tap/key. */
export function installTTSUnlock() {
  if (typeof window === 'undefined' || shouldUseNativeTTS() || !hasWebSpeech()) return () => {};
  const handler = () => {
    unlockTTS();
    window.removeEventListener('pointerdown', handler, true);
    window.removeEventListener('keydown', handler, true);
  };
  window.addEventListener('pointerdown', handler, true);
  window.addEventListener('keydown', handler, true);
  ensureVoices();
  return handler;
}

/**
 * Speak English text. Signature kept backward-compatible.
 * @param {string} text
 * @param {{rate?:number,onStart?:Function,onEnd?:Function,onError?:Function}} opts
 */
export function speakEnglish(text, { rate = 0.95, onStart, onEnd, onError } = {}) {
  if (shouldUseNativeTTS()) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) {
      if (onEnd) onEnd();
      return;
    }

    ensureNativeListeners();
    stopSpeaking();
    const mySession = session;
    const uttId = String(mySession);

    const entry = {
      id: uttId,
      session: mySession,
      started: false,
      finished: false,
      onStart,
      finish() {
        if (entry.finished) return;
        entry.finished = true;
        if (activeNative === entry) activeNative = null;
        if (entry.session === session) clearTimers();
        if (onEnd) onEnd();
      },
      fail(message) {
        if (entry.finished) return;
        reportError(message, onError);
        entry.finish();
      },
    };
    activeNative = entry;

    watchdogTimer = setTimeout(() => {
      if (mySession !== session || entry.started || entry.finished) return;
      entry.fail(`음성이 재생되지 않습니다. ${TTS_HELP_MESSAGE}`);
    }, NATIVE_WATCHDOG_MS);

    NativeTts.speak({
      text: clean,
      rate: Number(rate) > 0 ? Number(rate) : 0.95,
      utteranceId: uttId,
    }).catch((err) => {
      if (mySession !== session || entry.finished) return;
      const reason = err?.message ? ` (${err.message})` : '';
      entry.fail(`안드로이드 음성 재생을 시작하지 못했습니다${reason}. ${TTS_HELP_MESSAGE}`);
    });
    return;
  }

  if (!hasWebSpeech()) {
    reportError('이 브라우저는 음성 읽기(TTS)를 지원하지 않습니다. Chrome 최신 버전에서 열어 주세요.', onError);
    if (onEnd) onEnd();
    return;
  }
  const chunks = splitIntoChunks(text);
  if (!chunks.length) {
    if (onEnd) onEnd();
    return;
  }

  const synth = window.speechSynthesis;
  stopSpeaking();
  const mySession = session;
  unlocked = true;

  // Calling speak() synchronously inside the gesture keeps autoplay policies happy on
  // some browsers; but right after cancel() Chrome may drop it. So we prime with resume()
  // and start the real queue after a short gap.
  try {
    synth.resume();
  } catch {
    // ignore
  }

  let started = false;
  let finished = false;
  const finish = () => {
    if (finished) return;
    finished = true;
    if (mySession === session) {
      clearTimers();
      liveRefs.utterance = null;
    }
    if (onEnd) onEnd();
  };

  const fail = (message) => {
    if (finished) return;
    reportError(message, onError);
    if (mySession === session) {
      try {
        synth.cancel();
      } catch {
        // ignore
      }
    }
    finish();
  };

  const speakChunk = (idx) => {
    if (mySession !== session || finished) return;
    if (idx >= chunks.length) {
      finish();
      return;
    }
    const utter = new SpeechSynthesisUtterance(chunks[idx]);
    utter.lang = 'en-US';
    utter.rate = Number(rate) > 0 ? Number(rate) : 0.95;
    utter.pitch = 1.0;
    utter.volume = 1.0;
    const voice = pickEnglishVoice(readVoices());
    if (voice) utter.voice = voice;

    utter.onstart = () => {
      if (mySession !== session) return;
      if (!started) {
        started = true;
        if (watchdogTimer) {
          clearTimeout(watchdogTimer);
          watchdogTimer = null;
        }
        if (onStart) onStart();
      }
    };
    utter.onend = () => {
      if (mySession !== session) return;
      speakChunk(idx + 1);
    };
    utter.onerror = (e) => {
      if (mySession !== session) return;
      const code = e?.error || '';
      if (code === 'interrupted' || code === 'canceled') {
        finish();
        return;
      }
      if (code === 'not-allowed') {
        fail('브라우저가 자동 음성 재생을 막았습니다. 듣기 버튼을 한 번 직접 눌러 주세요.');
        return;
      }
      if (code === 'language-unavailable' || code === 'voice-unavailable' || code === 'synthesis-unavailable') {
        fail(`영어 음성 엔진을 찾을 수 없습니다. ${TTS_HELP_MESSAGE}`);
        return;
      }
      fail(`음성 재생 오류(${code || 'unknown'}). ${TTS_HELP_MESSAGE}`);
    };

    liveRefs.utterance = utter;
    try {
      synth.speak(utter);
    } catch {
      fail(`음성 재생을 시작하지 못했습니다. ${TTS_HELP_MESSAGE}`);
    }
  };

  const begin = () => {
    if (mySession !== session) return;
    speakChunk(0);

    // Watchdog: engine silently ignored us (no TTS engine / stuck queue).
    watchdogTimer = setTimeout(() => {
      if (mySession !== session || started || finished) return;
      // One retry with a hard reset before reporting.
      try {
        synth.cancel();
        synth.resume();
      } catch {
        // ignore
      }
      setTimeout(() => {
        if (mySession !== session || started || finished) return;
        speakChunk(0);
        watchdogTimer = setTimeout(() => {
          if (mySession !== session || started || finished) return;
          fail(`음성이 재생되지 않습니다. ${TTS_HELP_MESSAGE}`);
        }, START_WATCHDOG_MS);
      }, CANCEL_GAP_MS);
    }, START_WATCHDOG_MS);

    // Keepalive for long speech: Chrome desktop pauses after ~15 s otherwise.
    keepAliveTimer = setInterval(() => {
      if (mySession !== session) return;
      try {
        if (synth.speaking && !synth.paused) {
          synth.pause();
          synth.resume();
        }
      } catch {
        // ignore
      }
    }, KEEPALIVE_MS);
  };

  const run = () => setTimeout(begin, CANCEL_GAP_MS);
  if (readVoices().length) {
    run();
  } else {
    ensureVoices().then(run);
  }
}

/** Diagnostics for the settings "음성 테스트" button. */
export async function getTTSDiagnostics() {
  if (shouldUseNativeTTS()) {
    try {
      return await NativeTts.getDiagnostics();
    } catch {
      return { supported: false, native: true, voiceCount: 0, englishCount: 0, voiceName: null };
    }
  }
  if (!hasWebSpeech()) return { supported: false, voiceCount: 0, englishCount: 0, voiceName: null };
  const voices = await ensureVoices();
  const english = voices.filter((v) => String(v.lang || '').toLowerCase().startsWith('en'));
  const v = pickEnglishVoice(voices);
  return {
    supported: true,
    voiceCount: voices.length,
    englishCount: english.length,
    voiceName: v ? `${v.name} (${v.lang})` : null,
  };
}
