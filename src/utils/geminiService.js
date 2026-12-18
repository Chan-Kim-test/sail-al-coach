/**
 * Remote OTA Feed Sync & Google Gemini API Integration for SAIL AL Coach.
 */
import { normalizeGeminiModel } from './storage';
import { normalizeAudioMimeType } from './sttHelper';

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

function extractJsonBlock(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : text.trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('AI 응답 JSON 파싱에 실패했습니다.');
  return JSON.parse(raw.slice(start, end + 1));
}

async function callGemini({
  apiKey,
  model = 'gemini-3.5-flash-lite',
  prompt,
  extraParts = [],
  temperature = 0.4,
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Gemini API 키를 먼저 설정 탭에 입력해 주세요.');
  }
  const activeModel = normalizeGeminiModel(model);
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    activeModel
  )}:generateContent?key=${encodeURIComponent(apiKey.trim())}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }, ...extraParts] }],
      generationConfig: {
        temperature,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API 오류 (${res.status}): ${errText.slice(0, 140)}`);
  }

  const json = await res.json();
  const parts = json?.candidates?.[0]?.content?.parts || [];
  const text =
    parts
      .filter((p) => !p.thought && typeof p.text === 'string')
      .map((p) => p.text)
      .join('\n')
      .trim() ||
    parts.find((p) => typeof p.text === 'string')?.text ||
    '';
  if (!text) throw new Error('Gemini 응답이 비어 있습니다.');
  return extractJsonBlock(text);
}

export async function evaluateWithGemini({ question, transcript, metrics, apiKey, model }) {
  const prompt = `당신은 삼성 사내 AI 영어 말하기 시험(SAIL) 및 ACTFL OPIc AL 전문 1:1 코치입니다.
학습자는 한국어 말투도 느리고 스크립트 통암기를 못 하며, 기존 OPIc IH에서 SAIL AL 취득을 목표로 합니다.
따라서 화려한 암기식 표현 대신, '느리지만 또박또박하고 시제가 정확하며 문단 연결이 자연스러운 AL 답변' 기준으로 평가해 주세요.

[문제]
${question.prompt}
(의도: ${question.koreanIntent}, 핵심 시제: ${question.targetTense})

[학습자 발화 STT 텍스트]
${transcript}

[측정 지표]
단어 수: ${metrics.wordCount}, 속도: ${metrics.wpm} WPM, 최장 침묵: ${metrics.longestSilenceSec}초

반드시 아래 JSON 형식으로만 응답하세요:
{
  "estimatedGrade": "IM3 | IH | IH+ | AL 중 하나",
  "nhRisk": "낮음 | 주의 | 높음",
  "summaryKo": "전체 평가 2문장 (격려 + IH→AL 핵심 포인트)",
  "strengths": ["잘한 점 1", "잘한 점 2"],
  "grammarFixes": [
    { "before": "원래 표현", "after": "교정된 자연스러운 표현", "reasonKo": "시제/수일치/어감 교정 이유" }
  ],
  "slowSpeakerRewrite": "학습자의 원래 내용을 살리되, 암기 없이 천천히 말하기 쉬운 단어와 4단 구조로 다듬은 95~120단어 AL 모범 리라이팅(영어)",
  "nextActionKo": "다음 녹음에서 딱 1가지만 고칠 실천 미션"
}`;

  return callGemini({ apiKey, model, prompt });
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

  const generated = await callGemini({ apiKey, model, prompt });
  return {
    ...generated,
    id: `ai-${Date.now()}`,
    isAiGenerated: true,
    createdAt: new Date().toISOString().slice(0, 10),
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
  if (!apiKey || !apiKey.trim()) {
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

  const res = await callGemini({
    apiKey,
    model,
    prompt,
    temperature: 0.1,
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
  };
}

