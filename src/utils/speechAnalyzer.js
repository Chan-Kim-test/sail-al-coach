const FILLER_PHRASES = [
  'off the top of my head',
  'to be honest',
  'to be completely honest',
  'let me think',
  'interesting question',
  'how should i put this',
  'let me rephrase',
  'now that i think about it',
  'if i had to pick',
  'if i had to choose',
  'actually',
  'honestly',
  'basically',
  'looking back',
  'from my perspective',
  'i mean',
  'you know',
];

const DISCOURSE_MARKERS = [
  'because',
  'since',
  'however',
  'although',
  'even though',
  'on the one hand',
  'on the other hand',
  'on top of that',
  'besides',
  'moreover',
  'therefore',
  'as a result',
  'which means',
  'for example',
  'for instance',
  'compared to',
  'whereas',
  'overall',
  'all in all',
  'ultimately',
  'alternatively',
  'instead of',
  'at the same time',
];

const IRREGULAR_PAST = new Set([
  'was', 'were', 'had', 'did', 'went', 'came', 'saw', 'took', 'got', 'made',
  'said', 'told', 'thought', 'felt', 'found', 'gave', 'kept', 'left', 'met',
  'put', 'ran', 'sat', 'spent', 'stood', 'understood', 'woke', 'wrote', 'read',
  'bought', 'brought', 'caught', 'chose', 'heard', 'held', 'knew', 'lost',
  'paid', 'sent', 'spoke', 'taught', 'built', 'began', 'became', 'broke', 'drove',
]);

/**
 * Deterministic SAIL STT Diagnostics Engine tailored for slow speakers aiming for AL.
 */
export function analyzeSpeech({
  transcript = '',
  durationSeconds = 0,
  longestSilenceSec = 0,
  pauseCount = 0,
  targetTense = 'present',
}) {
  const cleaned = transcript.trim();
  const words = cleaned ? cleaned.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const lower = cleaned.toLowerCase();

  // If user typed manually with 0s duration, estimate a calm slow-speaker duration (90 WPM)
  const effectiveSec = durationSeconds > 2 ? durationSeconds : Math.max(10, Math.round((wordCount / 90) * 60));
  const wpm = wordCount > 0 ? Math.round((wordCount / effectiveSec) * 60) : 0;

  const matchedFillers = FILLER_PHRASES.filter((p) => lower.includes(p));
  const matchedMarkers = DISCOURSE_MARKERS.filter((m) => lower.includes(m));

  // Detect past tense verbs (-ed or irregular past)
  const plainWords = words.map((w) => w.toLowerCase().replace(/[^a-z']/g, ''));
  const pastVerbMatches = plainWords.filter(
    (w) => (w.length > 3 && w.endsWith('ed') && !['need', 'seed', 'feed', 'speed', 'bed', 'red'].includes(w)) || IRREGULAR_PAST.has(w)
  );
  const hasUsedTo = lower.includes('used to');
  const hasPresentPerfect = /\b(have|has|i've|it's|we've)\s+\w+(ed|en|been|done|gone|made|seen|become|changed)\b/.test(lower);

  // Detect excessive word repetition (NH risk indicator)
  const stopWords = new Set(['i', 'a', 'the', 'to', 'and', 'of', 'in', 'it', 'is', 'that', 'for', 'my', 'on', 'was', 'with', 'so', 'at', 'be', 'this', 'have', 'but', 'as', 'are', 'we', 'they', 'he', 'she', 'you', 'or', 'not']);
  const freq = {};
  plainWords.forEach((w) => {
    if (w.length > 2 && !stopWords.has(w)) {
      freq[w] = (freq[w] || 0) + 1;
    }
  });
  const repeatedWords = Object.entries(freq)
    .filter(([, c]) => c >= 5)
    .map(([w, c]) => `${w}(${c}회)`);

  // Detect consecutive word/phrase planning repeats (e.g. "I I", "i usually i usually")
  const stutterSet = new Set();
  for (let i = 0; i < plainWords.length; i++) {
    const w1 = plainWords[i];
    if (!w1) continue;
    if (i + 1 < plainWords.length && plainWords[i + 1] === w1) {
      stutterSet.add(`${w1} ${w1}`);
    }
    if (
      i + 3 < plainWords.length &&
      plainWords[i + 1] &&
      plainWords[i] === plainWords[i + 2] &&
      plainWords[i + 1] === plainWords[i + 3]
    ) {
      stutterSet.add(`${w1} ${plainWords[i + 1]}`);
    }
  }
  const stutterRepeats = Array.from(stutterSet).slice(0, 6);

  // Evaluate 4 SAIL AL Pillars (0~100 each)
  // 1. Pace & Fluency (slow speaker friendly: 75~120 WPM is optimal!)
  let fluencyScore = 50;
  if (wpm >= 75 && wpm <= 135) fluencyScore = 92;
  else if (wpm >= 62 && wpm < 75) fluencyScore = 76;
  else if (wpm > 135) fluencyScore = 84;
  else if (wpm >= 45) fluencyScore = 60;
  else fluencyScore = 35;

  if (longestSilenceSec >= 5) fluencyScore -= 22;
  else if (longestSilenceSec >= 3) fluencyScore -= 10;
  if (pauseCount >= 4) fluencyScore -= 10;
  fluencyScore = Math.max(20, Math.min(100, fluencyScore));

  // 2. Paragraph Depth (word count & wrap-up)
  let paragraphScore = 40;
  if (wordCount >= 115) paragraphScore = 95;
  else if (wordCount >= 85) paragraphScore = 85;
  else if (wordCount >= 60) paragraphScore = 70;
  else if (wordCount >= 35) paragraphScore = 55;
  else paragraphScore = 30;

  const hasWrapUp = /\b(overall|all in all|ultimately|on the whole|in summary|that's why|looking back)\b/.test(lower);
  if (hasWrapUp) paragraphScore = Math.min(100, paragraphScore + 6);

  // 3. Discourse & Natural Flow (connectors + fillers)
  const connectorScore = Math.min(100, 45 + matchedMarkers.length * 14 + Math.min(matchedFillers.length, 3) * 8);

  // 4. Tense Alignment
  let tenseScore = 82;
  let tenseFeedback = '시제 흐름이 비교적 안정적입니다.';
  if (targetTense === 'past') {
    if (pastVerbMatches.length >= 5) {
      tenseScore = 94;
      tenseFeedback = `과거형 동사 ${pastVerbMatches.length}개 확인! 과거 스토리텔링 시제가 안정적입니다.`;
    } else if (pastVerbMatches.length >= 2) {
      tenseScore = 74;
      tenseFeedback = `과거형 동사가 ${pastVerbMatches.length}개뿐입니다. 경험 이야기 중 현재형으로 미끄러지지 않게 -ed 끝음을 강조하세요.`;
    } else {
      tenseScore = 48;
      tenseFeedback = '과거 경험 질문인데 과거 시제 동사가 거의 인식되지 않았습니다(STT가 -ed를 놓쳤거나 현재형 발화).';
    }
  } else if (targetTense === 'mixed') {
    if ((pastVerbMatches.length >= 2 || hasUsedTo) && (hasPresentPerfect || lower.includes('now') || lower.includes('nowadays'))) {
      tenseScore = 95;
      tenseFeedback = '과거(used to/과거형)와 현재(현재완료/nowadays) 시제 대비가 훌륭합니다!';
    } else {
      tenseScore = 72;
      tenseFeedback = '비교/변화 문제에서는 "Back then, ... used to ..."와 "Nowadays, ... has changed" 시제 대비를 꼭 넣어주세요.';
    }
  } else {
    tenseScore = wordCount >= 50 ? 86 : 65;
    tenseFeedback = '현재 시제 중심 답변입니다. 3인칭 단수(-s)와 짧은 과거 경험 1문장을 섞으면 AL에 더 가까워집니다.';
  }

  const totalScore = Math.round(
    fluencyScore * 0.3 + paragraphScore * 0.25 + connectorScore * 0.25 + tenseScore * 0.2
  );

  // NH Risk Assessment
  let nhRisk = '낮음';
  if (wordCount < 25 || longestSilenceSec >= 7) nhRisk = '높음';
  else if (wordCount < 50 || repeatedWords.length >= 2 || longestSilenceSec >= 4.5) nhRisk = '주의';

  // Estimated ACTFL Grade
  let estimatedGrade = 'IM2';
  if (wordCount < 25) estimatedGrade = 'NH~IL';
  else if (totalScore >= 86 && wordCount >= 90 && longestSilenceSec < 4) estimatedGrade = 'AL';
  else if (totalScore >= 76 && wordCount >= 70) estimatedGrade = 'IH+ (AL 직전)';
  else if (totalScore >= 64) estimatedGrade = 'IH';
  else if (totalScore >= 52) estimatedGrade = 'IM3';

  // Actionable Coaching Tips (prioritized for slow speakers)
  const tips = [];
  if (wpm < 70 && wordCount > 0) {
    tips.push(`현재 속도 ${wpm} WPM으로 다소 느립니다. 빠르게 말하려 하지 말고 문장 사이 공백만 줄여 75~100 WPM을 노려보세요.`);
  } else if (wpm >= 75 && wpm <= 125) {
    tips.push(`속도 ${wpm} WPM은 AI 음성인식(STT) 정확도가 가장 높은 '황금 속도'입니다!`);
  }
  if (longestSilenceSec >= 3.5) {
    tips.push(`최장 침묵이 ${longestSilenceSec.toFixed(1)}초였습니다. 막힐 때 "How should I put this..." 같은 필러로 침묵을 2초 이하로 끊으세요.`);
  }
  if (wordCount < 85) {
    tips.push(`현재 ${wordCount}단어입니다. AL 문단 완성을 위해 '내 실제 경험 1가지(약 30단어)'를 덧붙여 95단어 이상으로 늘려보세요.`);
  }
  if (matchedMarkers.length < 2) {
    tips.push('연결어(However, On top of that, Because, Overall)가 부족합니다. 문장 2개마다 연결어 1개를 넣어 문단 흐름을 만드세요.');
  }
  if (!hasWrapUp && wordCount >= 40) {
    tips.push('마지막에 "So overall, ..." 한 문장으로 문단을 닫아주면 AI 평가의 완결성 점수가 올라갑니다.');
  }
  if (repeatedWords.length > 0) {
    tips.push(`반복 단어 감지(${repeatedWords.join(', ')}): 같은 단어 반복은 AI 채점 감점 요인입니다.`);
  }
  if (stutterRepeats.length > 0) {
    tips.push(`연속 반복 감지(${stutterRepeats.join(', ')}): 다음 말을 생각할 때 같은 단어 반복 대신 필러 1개로 연결해 보세요.`);
  }
  if (tips.length === 0) {
    tips.push('속도·문단 길이·연결어·시제 균형이 모두 AL 기준을 충족합니다! 이 리듬을 실전까지 유지하세요.');
  }

  return {
    wordCount,
    durationSeconds: effectiveSec,
    wpm,
    longestSilenceSec: Number(longestSilenceSec.toFixed(1)),
    pauseCount,
    matchedFillers,
    matchedMarkers,
    pastVerbCount: pastVerbMatches.length,
    repeatedWords,
    stutterRepeats,
    stutterCount: stutterRepeats.length,
    scores: {
      total: totalScore,
      fluency: fluencyScore,
      paragraph: paragraphScore,
      connectors: connectorScore,
      tense: tenseScore,
    },
    nhRisk,
    estimatedGrade,
    tenseFeedback,
    tips,
  };
}
