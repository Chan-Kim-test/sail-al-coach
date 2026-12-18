export const CAPTURE_MODE_STORAGE_KEY = 'sail_al_capture_mode_v1';

const SUPPORTED_GEMINI_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/aac',
  'audio/flac',
]);

const PREFERRED_RECORDER_MIMES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
];

export function isAndroidUserAgent(
  ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
) {
  return /Android/i.test(String(ua || ''));
}

export function hasWebSpeechSupport(
  win = typeof window !== 'undefined' ? window : undefined
) {
  return Boolean(win && (win.SpeechRecognition || win.webkitSpeechRecognition));
}

export function loadSavedCaptureMode(hasSpeech) {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(CAPTURE_MODE_STORAGE_KEY);
      if (saved === 'audio') return 'audio';
      if (saved === 'stt' && hasSpeech) return 'stt';
    }
  } catch {
    // Ignore storage access errors in restricted contexts
  }
  return hasSpeech ? 'stt' : 'audio';
}

export function saveCaptureMode(mode) {
  const normalized = mode === 'audio' ? 'audio' : 'stt';
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CAPTURE_MODE_STORAGE_KEY, normalized);
    }
  } catch {
    // Ignore storage write errors
  }
  return normalized;
}

export function appendFinalTranscript(existingText, newChunk) {
  const existing = String(existingText || '').replace(/\s+/g, ' ').trim();
  const chunk = String(newChunk || '').replace(/\s+/g, ' ').trim();

  if (!chunk) return existing;
  if (!existing) return chunk;

  const existingLow = existing.toLowerCase();
  const chunkLow = chunk.toLowerCase();

  if (existingLow === chunkLow || existingLow.endsWith(` ${chunkLow}`)) {
    return existing;
  }
  if (chunkLow.startsWith(`${existingLow} `)) {
    return chunk;
  }

  const existingWords = existing.split(' ');
  const chunkWords = chunk.split(' ');
  const maxOverlap = Math.min(existingWords.length, chunkWords.length);

  for (let k = maxOverlap; k >= 2; k--) {
    let matched = true;
    for (let i = 0; i < k; i++) {
      if (
        existingWords[existingWords.length - k + i].toLowerCase() !==
        chunkWords[i].toLowerCase()
      ) {
        matched = false;
        break;
      }
    }
    if (matched) {
      const tail = chunkWords.slice(k).join(' ');
      return tail ? `${existing} ${tail}` : existing;
    }
  }

  return `${existing} ${chunk}`;
}

export function getSttErrorInfo(errorCode) {
  switch (errorCode) {
    case 'not-allowed':
      return {
        fatal: true,
        message:
          '마이크 권한이 거부되었습니다. Chrome 주소창 설정 → 사이트 설정 → 마이크를 "허용"으로 변경한 뒤 다시 시도해 주세요.',
      };
    case 'service-not-allowed':
      return {
        fatal: true,
        message:
          '브라우저 실시간 음성인식 서비스가 차단되어 있습니다. 위 "녹음 + AI 받아쓰기" 모드로 전환하거나 Chrome 앱 권한을 확인해 주세요.',
      };
    case 'audio-capture':
      return {
        fatal: true,
        message:
          '마이크 입력을 잡지 못했습니다(통화·다른 앱·블루투스 마이크 점유 가능). 위 "녹음 + AI 받아쓰기" 모드로 시도해 보세요.',
      };
    case 'network':
      return {
        fatal: true,
        message:
          'Google 음성인식 서버 연결 오류(network)입니다. 인터넷 상태를 확인하거나 "녹음 + AI 받아쓰기" 모드를 사용해 보세요.',
      };
    case 'language-not-supported':
      return {
        fatal: true,
        message:
          '이 기기에서 영어(en-US) 실시간 음성인식을 지원하지 않습니다. 위 "녹음 + AI 받아쓰기" 모드를 사용해 주세요.',
      };
    case 'no-speech':
      return {
        fatal: false,
        message:
          '아직 영어 음성이 감지되지 않았습니다. 마이크 가까이에서 또박또박 영어로 말씀해 주세요.',
      };
    case 'aborted':
      return {
        fatal: false,
        message: '',
      };
    default:
      return {
        fatal: false,
        message: `실시간 STT 오류(${errorCode || 'unknown'}). 계속 안 되면 "녹음 + AI 받아쓰기" 모드를 사용해 주세요.`,
      };
  }
}

export function pickSupportedAudioMimeType(
  MR = typeof MediaRecorder !== 'undefined' ? MediaRecorder : undefined
) {
  if (!MR || typeof MR.isTypeSupported !== 'function') {
    return '';
  }
  for (const mime of PREFERRED_RECORDER_MIMES) {
    try {
      if (MR.isTypeSupported(mime)) {
        return mime;
      }
    } catch {
      // Ignore MIME support check errors
    }
  }
  return '';
}

export function normalizeAudioMimeType(rawType = '') {
  const base = String(rawType || '')
    .split(';')[0]
    .trim()
    .toLowerCase();

  if (SUPPORTED_GEMINI_AUDIO_MIMES.has(base)) {
    return base;
  }
  if (base === 'video/webm') {
    return 'audio/webm';
  }
  if (base === 'video/mp4' || base === 'audio/x-m4a') {
    return 'audio/mp4';
  }
  return 'audio/webm';
}
