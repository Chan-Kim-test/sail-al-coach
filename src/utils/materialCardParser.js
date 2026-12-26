/**
 * Generic Markdown parser for local SAIL material cards (.md).
 * Matches heading blocks containing a question ID (e.g. `#### 1. q-park-1 · ...`)
 * and extracts opening sentence, 3 keywords, past-tense cues, and closing line.
 * Runs 100% client-side with zero network calls.
 */

function cleanInlineMd(str) {
  return String(str || '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLabeledValue(line) {
  const idx = line.indexOf('**:');
  if (idx >= 0) {
    return cleanInlineMd(line.slice(idx + 3));
  }
  const colonIdx = line.indexOf(':');
  if (colonIdx >= 0) {
    return cleanInlineMd(line.slice(colonIdx + 1));
  }
  return '';
}

function parseSingleCardBlock(lines) {
  let opening = '';
  const keywords = [];
  let past = '';
  let closing = '';
  let inKeywords = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, '  ');
    const trimmed = line.trim();

    if (!trimmed) {
      inKeywords = false;
      continue;
    }

    if (inKeywords) {
      const subMatch = line.match(/^\s{2,}-\s+(.+)$/);
      if (subMatch) {
        if (keywords.length < 3) {
          keywords.push(cleanInlineMd(subMatch[1]));
        }
        continue;
      }
      if (/^-\s+/.test(trimmed)) {
        inKeywords = false;
      } else {
        continue;
      }
    }

    if (/^-\s+\*\*첫\s*문장/.test(trimmed)) {
      opening = extractLabeledValue(trimmed);
    } else if (/^-\s+\*\*(?:이유·에피소드\s*)?3키워드/.test(trimmed)) {
      inKeywords = true;
    } else if (/^-\s+\*\*과거\s*시제\s*표현/.test(trimmed)) {
      past = extractLabeledValue(trimmed);
    } else if (/^-\s+\*\*마무리\s*한\s*줄/.test(trimmed)) {
      closing = extractLabeledValue(trimmed);
    }
  }

  const out = [];
  if (opening) out.push(`[첫 문장] ${opening}`);
  keywords.forEach((kw, i) => {
    out.push(`${i + 1}) ${kw}`);
  });
  if (past) out.push(`[과거] ${past}`);
  if (closing) out.push(`[마무리] ${closing}`);

  return out.join('\n').trim();
}

export function parseMaterialCardsMarkdown(markdownText, validQuestionIds = null) {
  const text = String(markdownText || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const validSet = validQuestionIds ? new Set(validQuestionIds) : null;

  const headingRegex = /^#{2,4}\s+(?:\d+\.\s*)?([a-z0-9][a-z0-9-]*)\b/i;
  const sections = [];
  let cur = null;

  for (const line of lines) {
    const match = line.match(headingRegex);
    if (match) {
      if (cur) sections.push(cur);
      cur = { id: match[1].trim(), lines: [] };
      continue;
    }
    if (/^#{1,4}\s+/.test(line)) {
      if (cur) sections.push(cur);
      cur = null;
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  if (cur) sections.push(cur);

  const cardsById = {};
  for (const sec of sections) {
    const isAllowed = validSet
      ? validSet.has(sec.id)
      : /^(?:q|ota|ai)-/i.test(sec.id);
    if (!isAllowed) continue;

    const memo = parseSingleCardBlock(sec.lines);
    if (memo) {
      cardsById[sec.id] = memo;
    }
  }

  const matchedIds = Object.keys(cardsById);
  return {
    cardsById,
    matchedCount: matchedIds.length,
    matchedIds,
  };
}
