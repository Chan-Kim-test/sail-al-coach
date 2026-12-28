/**
 * Remote OTA Feed Sync & Google Gemini API Integration for SAIL AL Coach.
 */
import { normalizeGeminiModel } from './storage.js';
import { normalizeAudioMimeType } from './sttHelper.js';

export const GEMINI_FREE_FALLBACK_ORDER = [
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
];

export function buildGenerationConfig(modelId, { thinkingMode = 'low' } = {}) {
  const config = {};
  const id = String(modelId || '');
  // Omit responseMimeType: "application/json" to avoid Google's constrained-decoding
  // latency regression on gemini-3.8-flash (13-59s+ TTFB) and corruption bugs on 4-hydrogen.
  if (thinkingMode !== 'default') {
    if (/^(gemini-4-hydrogen|gemini-3\.8-flash|gemini-3\.6-flash)$/i.test(id)) {
      // Gemini 3.8 Flash and 4 Hydrogen reject MINIMAL with HTTP 400; LOW keeps latency & quota low.
      config.thinkingConfig = { thinkingLevel: 'LOW' };
    } else if (/^gemini-3\.5-flash-lite$/i.test(id) && thinkingMode === 'low') {
      config.thinkingConfig = { thinkingLevel: 'LOW' };
    }
  }
  return config;
}

export async function fetchLocalFeed() {
  const res = await fetch('./content/feed.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('로컬 기본 콘텐츠를 불러오지 못했습니다.');
  return res.json();
}

export async function fetchRemoteFeed(remoteUrl) {
  if (!remoteUrl || !remoteUrl.trim()) {
    throw new Error('원격 피드 JSON URL을 먼저 입력해 주세요.');
  }
  const url = remoteUrl.trim();
  const sep = url.includes('?') ? '&' : '?';
  const res = await fetch(`${url}${sep}t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`원격 피드 요청 실패 (HTTP ${res.status})`);
  }
  const data = await res.json();
  if (!data || !Array.isArray(data.questions) || !data.guide) {
    throw new Error('올바른 SAIL 피드 JSON 형식이 아닙니다.');
  }
  return data;
}

export function mergeFeedWithAiQuestions(baseFeed, aiQuestions = []) {
  if (!baseFeed) return null;
  const existingIds = new Set((baseFeed.questions || []).map((q) => q.id));
  const uniqueAi = aiQuestions.filter((q) => !existingIds.has(q.id));
  return {
    ...baseFeed,
    questions: [...uniqueAi, ...(baseFeed.questions || [])],
  };
}

export function extractJsonBlock(text) {
  const source = String(text || '');
  const fenced = source.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : source.trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('AI 응답 JSON 파싱에 실패했습니다.');
  }
  const slice = raw.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    try {
      const cleaned = slice.replace(/,\s*([}\]])/g, '$1');
      return JSON.parse(cleaned);
    } catch {
      throw new Error('AI 응답 JSON 형식이 올바르지 않습니다. 다시 시도해 주세요.');
    }
  }
}

export function parseGeminiError(status, rawText = '', modelId = '') {
  let rawMessage = '';
  let apiStatus = '';
  const bodyStr = String(rawText || '');

  try {
    const parsed = JSON.parse(bodyStr);
    rawMessage = String(parsed?.error?.message || '');
    apiStatus = String(parsed?.error?.status || '');
  } catch {
    rawMessage = bodyStr.replace(/\s+/g, ' ').trim();
  }

  const concise = rawMessage ? rawMessage.replace(/\s+/g, ' ').trim().slice(0, 180) : '';
  const modelLabel = modelId ? `[${modelId}] ` : '';
  const detailSuffix = concise ? ` (${concise})` : '';

  const isAuthError =
    status === 401 ||
    status === 403 ||
    /API_KEY_INVALID|API key not valid|PERMISSION_DENIED/i.test(`${apiStatus} ${rawMessage}`);

  if (isAuthError) {
    return {
      status,
      retryable: false,
      rawMessage: concise,
      userMessage: `${modelLabel}Gemini API 키 오류(${status}): Google AI Studio에서 발급한 키를 공백 없이 다시 입력하거나 재발급해 주세요.${detailSuffix}`,
    };
  }

  if (status === 429 || /RESOURCE_EXHAUSTED|quota|rate limit/i.test(`${apiStatus} ${rawMessage}`)) {
    return {
      status,
      retryable: true,
      rawMessage: concise,
      userMessage: `${modelLabel}무료 티어 호출 한도(429)에 도달했습니다. 잠시 후 다시 시도하거나 다른 무료 모델로 전환해 주세요.${detailSuffix}`,
    };
  }

  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return {
      status,
      retryable: true,
      rawMessage: concise,
      userMessage: `${modelLabel}Google Gemini 서버가 일시적으로 혼잡합니다(${status}). 잠시 후 다시 시도해 주세요.${detailSuffix}`,
    };
  }

  if (status === 404 || /NOT_FOUND/i.test(apiStatus)) {
    return {
      status,
      retryable: true,
      rawMessage: concise,
      userMessage: `${modelLabel}해당 모델을 현재 사용할 수 없습니다(404). 다른 모델로 자동 전환하거나 변경해 주세요.${detailSuffix}`,
    };
  }

  if (status === 400) {
    const retryable = /thinking|model/i.test(rawMessage);
    return {
      status,
      retryable,
      rawMessage: concise,
      userMessage: `${modelLabel}요청 형식 또는 모델 설정 오류(400):${concise ? ` ${concise}` : ' 입력 내용과 모델 설정을 확인해 주세요.'}`,
    };
  }

  return {
    status,
    retryable: status >= 500,
    rawMessage: concise,
    userMessage: `${modelLabel}Gemini API 오류(${status})${detailSuffix}`,
  };
}

async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function callGemini({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  prompt,
  extraParts = [],
  thinkingMode = 'low',
  allowFallback = true,
  timeoutMs = allowFallback ? 25000 : 30000,
}) {
  const cleanKey = String(apiKey || '').replace(/\s+/g, '');
  if (!cleanKey) {
    throw new Error('Gemini API 키를 먼저 AI·업데이트 탭에 입력해 주세요.');
  }

  const primaryModel = normalizeGeminiModel(model);
  const candidates = allowFallback
    ? [primaryModel, ...GEMINI_FREE_FALLBACK_ORDER.filter((m) => m !== primaryModel)].slice(0, 3)
    : [primaryModel];

  let lastError = null;

  for (const candidateModel of candidates) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      candidateModel
    )}:generateContent?key=${encodeURIComponent(cleanKey)}`;

    let retriedWithoutThinking = false;
    let tryThinkingMode = thinkingMode;

    while (true) {
      const generationConfig = buildGenerationConfig(candidateModel, {
        thinkingMode: tryThinkingMode,
      });

      const payload = {
        contents: [{ parts: [{ text: prompt }, ...extraParts] }],
      };
      if (Object.keys(generationConfig).length > 0) {
        payload.generationConfig = generationConfig;
      }

      let res;
      try {
        res = await fetchWithTimeout(
          endpoint,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          },
          timeoutMs
        );
      } catch (err) {
        const isTimeout = err?.name === 'AbortError';
        lastError = new Error(
          isTimeout
            ? `[${candidateModel}] 응답 시간이 초과되었습니다(${Math.round(timeoutMs / 1000)}초). 잠시 후 다시 시도하거나 더 빠른 모델을 선택해 주세요.`
            : `[${candidateModel}] 네트워크 오류: ${err?.message || '연결을 확인해 주세요.'}`
        );
        break;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        const parsedErr = parseGeminiError(res.status, errText, candidateModel);

        if (
          res.status === 400 &&
          !retriedWithoutThinking &&
          generationConfig.thinkingConfig &&
          /thinking/i.test(parsedErr.rawMessage)
        ) {
          retriedWithoutThinking = true;
          tryThinkingMode = 'default';
          continue;
        }

        lastError = new Error(parsedErr.userMessage);
        if (!parsedErr.retryable) {
          throw lastError;
        }
        break;
      }

      const json = await res.json();
      const blockReason = json?.promptFeedback?.blockReason;
      const candidate = json?.candidates?.[0];
      const finishReason = candidate?.finishReason;
      const parts = candidate?.content?.parts || [];
      const text =
        parts
          .filter((p) => !p.thought && typeof p.text === 'string')
          .map((p) => p.text)
          .join('\n')
          .trim() ||
        parts.find((p) => typeof p.text === 'string')?.text ||
        '';

      if (!text) {
        if (blockReason) {
          throw new Error(
            `[${candidateModel}] 안전 정책 또는 필터로 응답이 차단되었습니다(${blockReason}). 문장을 조금 바꿔 다시 시도해 주세요.`
          );
        }
        if (finishReason && !['STOP', 'MAX_TOKENS'].includes(finishReason)) {
          lastError = new Error(
            `[${candidateModel}] 응답이 정상 완료되지 않았습니다(finishReason: ${finishReason}).`
          );
          if (finishReason === 'SAFETY' || finishReason === 'PROHIBITED_CONTENT') {
            throw lastError;
          }
          break;
        }
        lastError = new Error(`[${candidateModel}] Gemini 응답이 비어 있습니다.`);
        break;
      }

      const data = extractJsonBlock(text);
      return {
        data,
        usedModel: candidateModel,
        fallbackFrom: candidateModel !== primaryModel ? primaryModel : '',
      };
    }
  }

  throw lastError || new Error('Gemini API 요청에 실패했습니다.');
}

export async function evaluateWithGemini({
  question,
  transcript = '',
  metrics,
  apiKey,
  model,
  customKeyword = '',
  officialWeaknessContext = '',
  audioBlob = null,
  audioMimeType = '',
  attachAudio = true,
}) {
  const shouldAttachAudio = Boolean(
    attachAudio && audioBlob && audioBlob.size > 0 && audioBlob.size <= 15 * 1024 * 1024
  );
  const cleanTranscript = String(transcript || '').trim();
  const displayTranscript = cleanTranscript || '(녹음 음성 직접 분석 — 텍스트 없음)';
  const kwNote = String(customKeyword || '').trim();
  const customKwSection = kwNote
    ? `\n[학습자가 미리 메모한 내 실제 경험 키워드]\n${kwNote}\n(slowSpeakerRewrite를 작성할 때 위 실제 경험 키워드를 최대한 자연스럽게 반영해 주세요.)\n`
    : '';
  const officialNote = String(officialWeaknessContext || '').trim();
  const officialSection = officialNote
    ? `\n[최근 회사 공식 모의고사 리포트 참고 약점]\n${officialNote}\n(주의: 과거 리포트의 등급이나 약점 때문에 이번 발화 등급을 미리 깎지 마세요. 이번 발화 텍스트/음성 자체에 해당 오류가 없으면 반드시 '양호'로 판정하세요.)\n`
    : '';
  const audioSection = shouldAttachAudio
    ? `\n[실제 녹음 음성 직접 청취 지침 — 최우선]\n첨부된 오디오 파일을 끝까지 직접 듣고 발음·억양·말하기 습관을 함께 평가하세요.\n1) pronunciation: -ed/-s 끝소리 명료도, 자음/모음 구분, 단어 강세 및 AI STT 인식 정확도를 1~2문장으로 진단하세요.\n2) intonationTone: 자연스러운 일상 구어체 억양·리듬(casual & natural)인지, 외워 읽듯 단조로운 톤(slightly 'written')인지 1~2문장으로 진단하세요.\n3) deliveryHabit: 실제 음성에서 들리는 문장 중간 말 꺾임(false starts), 자기 수정(self-correction / reformulation), 주저 호흡, 침묵 구간을 1~2문장으로 진단하세요.${
        cleanTranscript
          ? '\n- [학습자 발화 STT 텍스트]는 참고용이며, 오디오와 다른 부분이 있으면 실제 들린 발음을 우선 평가하세요. heardTranscript는 빈 문자열("")로 두세요.'
          : '\n- 입력 STT 텍스트가 비어 있으므로, 실제 들린 영어를 문법 교정 없이 있는 그대로(verbatim) heardTranscript에 받아적은 뒤 평가하세요.'
      }\n`
    : '';
  const markerList = Array.isArray(metrics?.matchedMarkers) && metrics.matchedMarkers.length > 0
    ? metrics.matchedMarkers.join(', ')
    : '없음';
  const stutterList = Array.isArray(metrics?.stutterRepeats) && metrics.stutterRepeats.length > 0
    ? metrics.stutterRepeats.join(', ')
    : '없음';
  const repeatList = Array.isArray(metrics?.repeatedWords) && metrics.repeatedWords.length > 0
    ? metrics.repeatedWords.join(', ')
    : '없음';
  const audioFeedbackSchema = shouldAttachAudio
    ? `{
    "pronunciation": "-ed/-s 끝소리·자음·강세·STT 명료도 1~2문장",
    "intonationTone": "구어체 억양·자연스러움 vs 책 읽는 톤 1~2문장",
    "deliveryHabit": "실제 들린 말 꺾임(false starts)·자기수정·호흡·침묵 1~2문장"
  }`
    : 'null';

  const prompt = `당신은 삼성 사내 AI 영어 말하기 시험(SAIL / 멀티캠퍼스 공식 리포트 기준) 및 ACTFL 공식 채점자입니다.
과거 이력이나 선입견 없이 오직 아래 [학습자 발화 STT 텍스트]${shouldAttachAudio ? ', [첨부된 실제 녹음 음성]' : ''}, [측정 지표]만 보고 객관적으로 등급을 판정하세요.
공식 SAIL 리포트의 4대 영역(Fluency·Grammar·Vocabulary·Coherence)과 5대 핵심 오류(Tense·S-V agreement·Plurals·Prepositions·Articles) 기준으로 정확히 진단해 주세요.

[시험 성격 규칙 — General English Speaking Test]
- 이 시험은 딱딱한 에세이·문어체가 아니라 **casual하고 natural한 구어체 영어**를 평가합니다.
- 자연스러운 filler word(Honestly, Actually, You know, Let me think, To be honest, I mean, Well 등)는 감점이 아니라 오히려 허용·권장됩니다.
- 외워 읽는 듯한 경직된 문어체 톤(slightly 'written'), 문장 중간 말 꺾임(false starts / reformulation / self-correction), 전환어 없이 and/but/so로만 이어 화제가 점프하는 현상은 SAIL AI 채점의 핵심 감점 포인트로 명확히 짚어 주세요.

[문제]
${question.prompt}
(의도: ${question.koreanIntent}, 핵심 시제: ${question.targetTense})${customKwSection}${officialSection}${audioSection}

[학습자 발화 STT 텍스트]
${displayTranscript}

[측정 지표]
- 단어 수: ${metrics.wordCount}단어, 속도: ${metrics.wpm} WPM
- 최장 침묵: ${metrics.longestSilenceSec}초, 2.5초 이상 멈춤: ${metrics.pauseCount ?? 0}회
- 사용된 전환 연결어: ${markerList}
- 연속 반복 표현(말 더듬/계획 중 반복): ${stutterList}
- 과다 반복 단어: ${repeatList}

[객관적 등급 판정 기준 (반드시 준수)]
- **AL (Advanced Low — Advanced 입구, 원어민 완벽함이 아님)**:
  1) 85~90단어 이상 완결된 문단 구조(도입/결론 → 전개/구체 경험 → 마무리)
  2) 문제 핵심 시제(past/mixed/present)를 안정적으로 유지
  3) 전환 연결어(However, On top of that, Compared to, For instance, Overall 등) 2개 이상 자연스럽게 사용
  4) 최장 침묵 3.5초 미만, 치명적 의미 왜곡·과도한 연속 반복/말 꺾임 없음
  → **중요**: 사소한 관사·전치사·어감 아쉬움이 0~2개 있더라도 위 조건을 충족하면 **반드시 "AL"**을 부여하세요. 이미 자연스럽고 완결된 AL 모범 답안 수준이라면 망설이지 말고 "AL"을 주세요.
- **IH+**: 문단 길이(70단어+)와 내용 전달은 좋으나, 시제 흔들림 / 5대 문법 오류 3건 이상 / 단순 연결어(and/so/but) 위주 / 최장 침묵 3.5~4.5초 중 1~2가지가 AL 기준에 못 미침.
- **IH**: 의사소통은 가능하나 문단이 짧거나(50~70단어), 문법 오류·단어 반복·긴 멈춤이 답변 전반에 두드러짐.
- **IM3**: 50단어 미만 단문 나열, 시제 붕괴 또는 심각한 멈춤/반복/말 꺾임.

채점 & 교정 원칙:
- errorAnalysis의 5개 항목(Tense, S-V agreement, Plurals, Prepositions, Articles)은 실제 발화에 오류가 없으면 반드시 "양호"라고 적으세요.
- errorAnalysis.articles / errorAnalysis.prepositions에 오류가 있으면 추상적 설명 대신 실제 틀린 구(예: "go to park → go to the park", "in last summer → last summer", "a friends → my friends")를 1~2개 꼭 직접 짚어 주세요.
- grammarFixes: 실제 오류가 있으면 1~4개 교정(공식 5대 오류 및 Coherence/Fluency 우선). **이번 발화가 이미 문법적으로 자연스러운 AL 수준이라면 억지로 오류를 만들어내지 말고, grammarFixes를 빈 배열 []로 두거나 정말 도움이 되는 자연스러운 구어체 개선 1개만 제시하세요.**
- recommendedFillers: 이번 답변 흐름에서 바로 써먹기 좋은 자연스러운 구어체 filler word 2~3개를 골라 phrase(영어), whereKo(어느 타이밍에 넣으면 좋은지 1줄), exampleEn(짧은 적용 예문 1줄)으로 추천하세요.
- slowSpeakerRewrite(95~120단어)는 다음 4가지 원칙을 지키세요:
  1) 딱딱한 문어체를 피하고 자연스러운 casual/natural 구어체 AL 영어로 쓸 것 (자연스러운 filler 1~2개 포함)
  2) 복잡한 복문을 피하고 짧고 명확한 문장으로 쪼갤 것 (문법 오류·말 꺾임 방지)
  3) and/so/but 반복 대신 On top of that, However, For instance, So overall 중 2~3개로 전환할 것
  4) 관사(a/the), 전치사(go to the park, listen to music), 복수형(-s), 시제·수일치를 정확히 맞추고 학습자의 원래 내용과 실제 경험 키워드를 최대한 살릴 것

반드시 아래 JSON 형식으로만 응답하세요:
{
  "estimatedGrade": "IM3 | IH | IH+ | AL 중 하나",
  "nhRisk": "낮음 | 주의 | 높음",
  "heardTranscript": "${shouldAttachAudio && !cleanTranscript ? '실제 들린 영어 원문 그대로(verbatim)' : ''}",
  "summaryKo": "전체 평가 2문장 (이번 발화의 실제 수준에 맞춘 객관적 평가 + AL 유지 또는 도달을 위한 핵심 포인트)",
  "strengths": ["잘한 점 1", "잘한 점 2"],
  "audioFeedback": ${audioFeedbackSchema},
  "competencies": {
    "fluency": { "level": "AL | IH+ | IH | 보완필요", "commentKo": "긴 멈춤(pausing), 말 꺾임(false starts), 반복 여부에 대한 1줄 진단" },
    "grammar": { "level": "AL | IH+ | IH | 보완필요", "commentKo": "복잡한 문장 오류 및 5대 문법 정확도 1줄 진단" },
    "vocabulary": { "level": "AL | IH+ | IH | 보완필요", "commentKo": "표현 반복·우회(돌려 말하기) 여부 및 자연스러운 일상 어휘 진단" },
    "coherence": { "level": "AL | IH+ | IH | 보완필요", "commentKo": "and/so/but 탈출 및 논리 전환어 활용 진단" }
  },
  "errorAnalysis": {
    "tense": "양호 또는 시제 흔들림(Tense) 구체적 1줄 진단",
    "svAgreement": "양호 또는 수 일치(S-V agreement) 구체적 1줄 진단",
    "plurals": "양호 또는 복수형(Plurals -s) 누락 1줄 진단",
    "prepositions": "양호 또는 전치사(Prepositions) 누락/혼동 1줄 진단",
    "articles": "양호 또는 관사(a/the/Ø) 누락/오류 1줄 진단"
  },
  "grammarFixes": [
    {
      "errorType": "Tense | S-V agreement | Plurals | Prepositions | Articles | Coherence | Fluency",
      "before": "원래 표현",
      "after": "교정된 자연스러운 표현",
      "reasonKo": "구체적인 교정 이유"
    }
  ],
  "recommendedFillers": [
    {
      "phrase": "Actually, come to think of it,",
      "whereKo": "이유에서 내 경험으로 넘어갈 때",
      "exampleEn": "Actually, come to think of it, I went there last weekend."
    }
  ],
  "slowSpeakerRewrite": "자연스러운 구어체 AL 필러 + 짧은 단문 + AL 전환어 + 정확한 관사/전치사/복수/시제로 다듬은 95~120단어 영어 리라이팅",
  "nextActionKo": "다음 녹음에서 딱 1가지만 고칠 실천 미션 (이미 AL이면 유지 포인트)"
}`;

  let extraParts = [];
  if (shouldAttachAudio) {
    const cleanMime = normalizeAudioMimeType(audioMimeType || audioBlob.type);
    const base64Data = await blobToBase64(audioBlob);
    extraParts = [
      {
        inlineData: {
          mimeType: cleanMime,
          data: base64Data,
        },
      },
    ];
  }

  const { data, usedModel, fallbackFrom } = await callGemini({
    apiKey,
    model,
    prompt,
    extraParts,
    thinkingMode: 'low',
    allowFallback: true,
    timeoutMs: shouldAttachAudio ? 45000 : 25000,
  });

  const normComp = (obj) => ({
    level: String(obj?.level || 'IH'),
    commentKo: String(obj?.commentKo || ''),
  });

  const competencies =
    data?.competencies && typeof data.competencies === 'object'
      ? {
          fluency: normComp(data.competencies.fluency),
          grammar: normComp(data.competencies.grammar),
          vocabulary: normComp(data.competencies.vocabulary),
          coherence: normComp(data.competencies.coherence),
        }
      : null;

  const errorAnalysis =
    data?.errorAnalysis && typeof data.errorAnalysis === 'object'
      ? {
          tense: String(data.errorAnalysis.tense || '양호'),
          svAgreement: String(data.errorAnalysis.svAgreement || '양호'),
          plurals: String(data.errorAnalysis.plurals || '양호'),
          prepositions: String(data.errorAnalysis.prepositions || '양호'),
          articles: String(data.errorAnalysis.articles || '양호'),
        }
      : null;

  const rawAudioFb = data?.audioFeedback;
  const audioFeedback =
    shouldAttachAudio && rawAudioFb && typeof rawAudioFb === 'object'
      ? (() => {
          const normalized = {
            pronunciation: String(rawAudioFb.pronunciation || '').trim(),
            intonationTone: String(rawAudioFb.intonationTone || '').trim(),
            deliveryHabit: String(rawAudioFb.deliveryHabit || '').trim(),
          };
          return normalized.pronunciation || normalized.intonationTone || normalized.deliveryHabit
            ? normalized
            : null;
        })()
      : null;

  const recommendedFillers = Array.isArray(data?.recommendedFillers)
    ? data.recommendedFillers
        .filter((f) => f && String(f.phrase || '').trim())
        .map((f) => ({
          phrase: String(f.phrase || '').trim(),
          whereKo: String(f.whereKo || '').trim(),
          exampleEn: String(f.exampleEn || '').trim(),
        }))
        .slice(0, 3)
    : [];

  return {
    estimatedGrade: String(data?.estimatedGrade || 'IH'),
    nhRisk: String(data?.nhRisk || '낮음'),
    heardTranscript: String(data?.heardTranscript || '').trim(),
    summaryKo: String(data?.summaryKo || ''),
    strengths: Array.isArray(data?.strengths) ? data.strengths.filter(Boolean).map(String) : [],
    audioFeedback,
    competencies,
    errorAnalysis,
    grammarFixes: Array.isArray(data?.grammarFixes)
      ? data.grammarFixes
          .filter((f) => f && (f.before || f.after || f.reasonKo))
          .map((f) => ({
            errorType: String(f.errorType || ''),
            before: String(f.before || ''),
            after: String(f.after || ''),
            reasonKo: String(f.reasonKo || ''),
          }))
      : [],
    recommendedFillers,
    slowSpeakerRewrite: String(data?.slowSpeakerRewrite || ''),
    nextActionKo: String(data?.nextActionKo || ''),
    _evaluationMode: shouldAttachAudio ? 'audio' : 'text',
    _usedModel: usedModel,
    _fallbackFrom: fallbackFrom,
  };
}

export async function generateSailQuestionWithGemini({ category, customTopic, apiKey, model }) {
  const prompt = `당신은 삼성 사내 AI 영어 말하기 시험(SAIL) 출제 전문가입니다.
비암기·느린 화자(OPIc IH → SAIL AL 목표)가 연습하기 좋은 최신 실전 SAIL 연습문제 1문항을 만들어 주세요.
카테고리: ${category}
세부 희망 주제(비어있으면 최신 SAIL 빈출 주제 랜덤 선택): ${customTopic || '최신 SAIL 빈출 주제'}

반드시 아래 JSON 형식으로만 응답하세요:
{
  "category": "${category}",
  "topic": "짧은 한국어 주제명 (예: AI 업무 활용)",
  "difficulty": "Level 3 (AL 핵심) 또는 Level 4 (SAIL 토론형)",
  "prompt": "자연스러운 영어 인터뷰 질문 (2~3문장)",
  "koreanIntent": "한국어 질문 의도 및 AL 핵심 시제/전략 1줄 해설",
  "targetTense": "present | past | mixed 중 하나",
  "targetSeconds": 95,
  "keywords": ["영어 키워드 1 (한국어 뜻)", "영어 키워드 2 (한국어 뜻)", "영어 키워드 3 (한국어 뜻)"],
  "skeleton": [
    "결론: ...",
    "이유: ...",
    "내 경험: ...",
    "마무리: ..."
  ],
  "sampleAL": "통암기 티가 나지 않고 느린 화자도 자연스럽게 말할 수 있는 95~120단어 AL 예시 답변(영어)"
}`;

  const { data: generated, usedModel, fallbackFrom } = await callGemini({
    apiKey,
    model,
    prompt,
    thinkingMode: 'low',
    allowFallback: true,
  });

  return {
    ...generated,
    id: `ai-${Date.now()}`,
    isAiGenerated: true,
    createdAt: new Date().toISOString().slice(0, 10),
    _usedModel: usedModel,
    _fallbackFrom: fallbackFrom,
  };
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('녹음 오디오 데이터를 읽지 못했습니다.'));
    reader.readAsDataURL(blob);
  });
}

export async function transcribeAudioWithGemini({ audioBlob, mimeType, apiKey, model }) {
  if (!apiKey || !String(apiKey).trim()) {
    throw new Error('Gemini API 키를 먼저 AI·업데이트 탭에 입력해 주세요.');
  }
  if (!audioBlob || audioBlob.size <= 0) {
    throw new Error('변환할 녹음 음성이 없습니다.');
  }
  if (audioBlob.size > 15 * 1024 * 1024) {
    throw new Error('녹음 파일 용량이 너무 큽니다(최대 15MB).');
  }

  const cleanMime = normalizeAudioMimeType(mimeType || audioBlob.type);
  const base64Data = await blobToBase64(audioBlob);

  const prompt = `You are a strict verbatim English speech-to-text transcriber for a Samsung SAIL speaking exam diagnostic tool.
Listen carefully to the attached audio recording and transcribe every spoken English word verbatim.

Rules:
- Do NOT silently fix grammar mistakes, verb tense endings (-ed, -s), plural endings, or missing articles; write exactly what was spoken.
- Preserve spoken English discourse markers and fillers (e.g., "to be honest", "let me think", "actually", "you know", "how should I put this").
- If there is no intelligible English speech (only silence or background noise), set "detectedSpeech" to false, "transcript" to "", and provide a brief helpful Korean explanation in "noteKo".
- Respond ONLY with valid JSON matching this schema:
{
  "transcript": "verbatim English transcript or empty string",
  "detectedSpeech": true,
  "noteKo": "brief Korean note if unclear/silent, otherwise empty string"
}`;

  const { data: res, usedModel, fallbackFrom } = await callGemini({
    apiKey,
    model,
    prompt,
    thinkingMode: 'fast',
    allowFallback: true,
    extraParts: [
      {
        inlineData: {
          mimeType: cleanMime,
          data: base64Data,
        },
      },
    ],
  });

  const transcript = String(res?.transcript || '').trim();
  return {
    transcript,
    detectedSpeech: Boolean(res?.detectedSpeech ?? transcript),
    noteKo: String(res?.noteKo || ''),
    _usedModel: usedModel,
    _fallbackFrom: fallbackFrom,
  };
}

export async function testGeminiConnection({ apiKey, model }) {
  const startedAt = Date.now();
  const { usedModel } = await callGemini({
    apiKey,
    model,
    prompt: 'Reply ONLY with valid JSON: {"ok": true}',
    thinkingMode: 'fast',
    allowFallback: false,
    timeoutMs: 30000,
  });
  return {
    ok: true,
    model: usedModel,
    latencyMs: Date.now() - startedAt,
  };
}

function resolveReportMimeType(file) {
  const rawType = String(file?.type || '').toLowerCase().trim();
  if (rawType === 'application/pdf' || rawType.startsWith('image/')) {
    return rawType;
  }
  const name = String(file?.name || '').toLowerCase();
  if (name.endsWith('.pdf')) return 'application/pdf';
  if (name.endsWith('.png')) return 'image/png';
  if (name.endsWith('.webp')) return 'image/webp';
  if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

export async function parseOfficialReportWithGemini({ file, apiKey, model }) {
  if (!apiKey || !String(apiKey).trim()) {
    throw new Error('Gemini API 키를 먼저 AI·업데이트 탭에 입력해 주세요.');
  }
  if (!file || file.size <= 0) {
    throw new Error('분석할 리포트 파일이 비어 있습니다.');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('파일 용량이 너무 큽니다(최대 15MB).');
  }
  const mimeType = resolveReportMimeType(file);
  if (!mimeType) {
    throw new Error('PDF 또는 이미지 파일(JPG, PNG, WEBP)만 올릴 수 있습니다.');
  }

  const base64Data = await blobToBase64(file);

  const prompt = `당신은 삼성 사내 AI 영어 말하기 시험(SAIL / 멀티캠퍼스 Proficiency Report) 분석기입니다.
첨부된 공식 리포트(모의시험 또는 실전 SAIL 시험 PDF/이미지)를 정확히 읽고 JSON으로만 추출하세요.

개인정보 보호 규칙:
- 응시자 이름(성명), 사번, 이메일 등 개인 식별 정보는 overallKo나 어떤 항목에도 절대 포함하지 마세요.
- Test ID는 중복 방지 식별용으로만 testId에 그대로 넣으세요.

매핑 규칙:
- examType: 상단/헤더에 "모의시험" 표기가 있으면 "모의시험", 아니면 "실전시험"
- grade: NL, NM, NH, IL, IM1, IM2, IM3, IH, AL, AM, AH, S 중 하나 (예: Intermediate High -> "IH", Advanced Low -> "AL", Advanced High -> "AH")
- competencies: 모의시험 리포트는 Fluency/Grammar/Vocabulary/Coherence를 각 1줄 한국어 요약. 실전 SAIL 리포트(Functions and tasks / Accuracy / Context and content / Text type)인 경우 Functions->fluency, Accuracy->grammar, Context->vocabulary, Text type->coherence에 매핑해 1줄 한국어 요약.
- errorFlags: Error Analysis 표의 5개 항목(Tense, S-V agreement, Use of plurals, Use of prepositions, Use of articles)에서 오류/개선 필요가 지적되어 있으면 true, 오류 없음/양호면 false.
- errorDetails: 각 항목에 대한 1줄 한국어 요약.

반드시 아래 JSON 형식으로만 응답하세요:
{
  "testDate": "YYYY-MM-DD",
  "testId": "Test ID 문자열 (없으면 빈 문자열)",
  "examType": "모의시험 | 실전시험",
  "grade": "IH",
  "overallKo": "총평 핵심 한국어 1~2문장 (이름/이메일 제외)",
  "strengths": ["강점 1 (한국어)", "강점 2 (한국어)"],
  "weaknesses": ["약점 1 (한국어)", "약점 2 (한국어)"],
  "competencies": {
    "fluency": "1줄 한국어 요약",
    "grammar": "1줄 한국어 요약",
    "vocabulary": "1줄 한국어 요약",
    "coherence": "1줄 한국어 요약"
  },
  "errorFlags": {
    "tense": true,
    "svAgreement": true,
    "plurals": true,
    "prepositions": true,
    "articles": true
  },
  "errorDetails": {
    "tense": "1줄 한국어 요약",
    "svAgreement": "1줄 한국어 요약",
    "plurals": "1줄 한국어 요약",
    "prepositions": "1줄 한국어 요약",
    "articles": "1줄 한국어 요약"
  }
}`;

  const { data, usedModel, fallbackFrom } = await callGemini({
    apiKey,
    model,
    prompt,
    thinkingMode: 'low',
    allowFallback: true,
    timeoutMs: 35000,
    extraParts: [
      {
        inlineData: {
          mimeType,
          data: base64Data,
        },
      },
    ],
  });

  const normList = (arr) =>
    Array.isArray(arr) ? arr.filter(Boolean).map((s) => String(s).trim()).slice(0, 5) : [];

  return {
    report: {
      testDate: String(data?.testDate || '').trim(),
      testId: String(data?.testId || '').trim(),
      examType: data?.examType === '실전시험' ? '실전시험' : '모의시험',
      grade: String(data?.grade || 'IH').trim().toUpperCase(),
      overallKo: String(data?.overallKo || '').trim(),
      strengths: normList(data?.strengths),
      weaknesses: normList(data?.weaknesses),
      competencies: {
        fluency: String(data?.competencies?.fluency || '').trim(),
        grammar: String(data?.competencies?.grammar || '').trim(),
        vocabulary: String(data?.competencies?.vocabulary || '').trim(),
        coherence: String(data?.competencies?.coherence || '').trim(),
      },
      errorFlags: {
        tense: Boolean(data?.errorFlags?.tense),
        svAgreement: Boolean(data?.errorFlags?.svAgreement),
        plurals: Boolean(data?.errorFlags?.plurals),
        prepositions: Boolean(data?.errorFlags?.prepositions),
        articles: Boolean(data?.errorFlags?.articles),
      },
      errorDetails: {
        tense: String(data?.errorDetails?.tense || '').trim(),
        svAgreement: String(data?.errorDetails?.svAgreement || '').trim(),
        plurals: String(data?.errorDetails?.plurals || '').trim(),
        prepositions: String(data?.errorDetails?.prepositions || '').trim(),
        articles: String(data?.errorDetails?.articles || '').trim(),
      },
    },
    _usedModel: usedModel,
    _fallbackFrom: fallbackFrom,
  };
}

export async function generateCustomKeywordsWithGemini({
  questions = [],
  existingKeywords = {},
  apiKey,
  model,
}) {
  if (!apiKey || !String(apiKey).trim()) {
    throw new Error('Gemini API 키를 먼저 AI·업데이트 탭에 입력해 주세요.');
  }
  const targetList = (Array.isArray(questions) ? questions : []).filter((q) => q && q.id);
  if (targetList.length === 0) {
    throw new Error('키워드를 생성할 문제가 없습니다.');
  }

  const anchors = Object.entries(existingKeywords || {})
    .filter(([, v]) => String(v || '').trim())
    .slice(0, 6)
    .map(([id, v]) => `- [${id}] ${String(v).trim().replace(/\s+/g, ' ').slice(0, 140)}`)
    .join('\n');

  const anchorBlock = anchors
    ? `\n[학습자가 이미 직접 적은 실제 경험 메모 — 연관 문제에 최우선 재활용]\n${anchors}\n`
    : '';

  const qBlock = targetList
    .map(
      (q) =>
        `- id: "${q.id}" | 주제: ${q.topic || ''} | 시제: ${q.targetTense || 'mixed'} | 의도: ${q.koreanIntent || ''}\n  질문: ${String(q.prompt || '').replace(/\s+/g, ' ').slice(0, 260)}`
    )
    .join('\n');

  const prompt = `당신은 삼성 SAIL / ACTFL AL 전문 코치입니다.
학습자는 한국어 말투가 느리고 통암기를 못 하므로, 질문마다 0.5초 만에 눈으로 훑고 바로 영어로 말할 수 있는 '내 경험 3키워드 메모'를 짧게 적어두고 싶어 합니다.
${anchorBlock}
[키워드를 채울 문제 목록]
${qBlock}

작성 규칙 (반드시 준수):
1. 모든 id에 대해 정확히 한 줄짜리 한국어 3키워드 형식으로 작성하세요:
   "1) 짧은 소재/장소  2) 구체적 상황/이유  3) 기억에 남는 반전/느낌"
2. 글자 수는 항목당 45~75자 정도로 짧고 직관적으로 쓰세요 (긴 문장·영어 스크립트 암기 금지).
3. 위 [학습자가 이미 직접 적은 실제 경험 메모]와 연관된 문제(콘서트·공연·음악·문화·공원·카페 등)라면, 같은 실제 경험(같은 최애 가수/공연장/동네 공원/단골 카페)을 자연스럽게 재활용·연결하세요.
4. 아직 없는 새 주제는 평범한 한국 직장인이 쉬운 영어 단어로 막힘없이 말할 수 있는 현실적인 경험(집 앞 공원, 단골 카페, 국내/해외여행, 직장 동료 소통 등)으로 제안하세요.
5. 반드시 아래 JSON 형식으로만 응답하세요:
{
  "keywordsById": {
    "${targetList[0].id}": "1) ...  2) ...  3) ..."
  }
}`;

  const { data, usedModel, fallbackFrom } = await callGemini({
    apiKey,
    model,
    prompt,
    thinkingMode: 'low',
    allowFallback: true,
    timeoutMs: 35000,
  });

  const rawMap =
    data?.keywordsById && typeof data.keywordsById === 'object'
      ? data.keywordsById
      : data && typeof data === 'object'
        ? data
        : {};

  const allowedIds = new Set(targetList.map((q) => q.id));
  const keywordsById = {};
  Object.entries(rawMap).forEach(([k, v]) => {
    if (allowedIds.has(k) && typeof v === 'string' && v.trim()) {
      keywordsById[k] = v.trim().replace(/\s+/g, ' ').slice(0, 180);
    }
  });

  if (Object.keys(keywordsById).length === 0) {
    throw new Error('AI가 키워드 초안을 반환하지 못했습니다. 잠시 후 다시 시도해 주세요.');
  }

  return {
    keywordsById,
    _usedModel: usedModel,
    _fallbackFrom: fallbackFrom,
  };
}


