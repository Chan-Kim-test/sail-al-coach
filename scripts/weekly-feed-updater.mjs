#!/usr/bin/env node
/**
 * Weekly SAIL Content OTA Updater
 * Uses GEMINI_API_KEY env var (e.g., via GitHub Actions Secrets) to append
 * 2 fresh SAIL AL practice questions + 1 new coaching highlight to public/content/feed.json.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const FEED_PATH = path.resolve(process.cwd(), 'public/content/feed.json');
const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

function extractJsonBlock(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const raw = fenced ? fenced[1].trim() : text.trim();
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1) {
    throw new Error('Gemini response did not contain a valid JSON object.');
  }
  return JSON.parse(raw.slice(start, end + 1));
}

if (!API_KEY) {
  console.error('Missing GEMINI_API_KEY environment variable.');
  process.exit(1);
}

const raw = await fs.readFile(FEED_PATH, 'utf8');
const feed = JSON.parse(raw);
const existingTopics = (feed.questions || []).map((q) => q.topic).slice(0, 25).join(', ');
const today = new Date().toISOString().slice(0, 10);

const prompt = `당신은 삼성 사내 AI 영어 말하기 시험(SAIL) 콘텐츠 에디터입니다.
비암기·느린 화자(OPIc IH → SAIL AL 목표)를 위해 기존 주제(${existingTopics})와 겹치지 않는 최신 실전 연습문제 2문항(1개는 일상/롤플레이/돌발, 1개는 SAIL 시사·업무 토론형)을 JSON으로 생성해 주세요.

반드시 아래 JSON 스키마만 출력:
{
  "highlightKo": "이번 주 업데이트 한 줄 요약",
  "questions": [
    {
      "category": "일상 콤보 | 롤플레이 | 돌발 주제 | 업무 / 직장 | SAIL 시사·업무",
      "topic": "짧은 주제명",
      "difficulty": "Level 3 (AL 핵심) 또는 Level 4 (SAIL 토론형)",
      "prompt": "영어 질문 2~3문장",
      "koreanIntent": "질문 의도 및 시제/전략 1줄 해설",
      "targetTense": "present | past | mixed",
      "targetSeconds": 95,
      "keywords": ["키워드1 (뜻)", "키워드2 (뜻)", "키워드3 (뜻)"],
      "skeleton": ["결론: ...", "이유: ...", "내 경험: ...", "마무리: ..."],
      "sampleAL": "느린 화자도 자연스럽게 말할 수 있는 95~120단어 AL 예시"
    }
  ]
}`;

const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${API_KEY}`;
const res = await fetch(endpoint, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    contents: [{ parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.6, responseMimeType: 'application/json' },
  }),
});

if (!res.ok) {
  throw new Error(`Gemini API failed: ${res.status} ${await res.text()}`);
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
  '{}';
const parsed = extractJsonBlock(text);

if (!Array.isArray(parsed.questions) || parsed.questions.length === 0) {
  throw new Error('No questions returned from Gemini.');
}

const stamped = parsed.questions.map((q, idx) => ({
  ...q,
  id: `ota-${today.replace(/-/g, '')}-${idx + 1}`,
  addedAt: today,
}));

feed.version = today.replace(/-/g, '.');
feed.updatedAt = today;
feed.questions = [...stamped, ...(feed.questions || [])];
feed.changelog = [
  {
    version: feed.version,
    date: today,
    highlights: [
      parsed.highlightKo || `신규 SAIL 연습문제 ${stamped.length}문항 추가`,
      ...stamped.map((q) => `[${q.category}] ${q.topic} 실전 문제 & 키워드 3개 추가`),
    ],
  },
  ...(feed.changelog || []).slice(0, 14),
];

await fs.writeFile(FEED_PATH, `${JSON.stringify(feed, null, 2)}\n`, 'utf8');
console.log(`Updated feed.json to v${feed.version} (+${stamped.length} questions).`);
