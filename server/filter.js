import { BAD_WORDS } from './words.js';

export const STAR = '★★★';

// 1:1 folds so match indexes line up with the original string.
// Covers common leet spellings and a few lookalike letters.
const FOLD = {
  '@': 'a',
  '4': 'a',
  '3': 'e',
  '!': 'i',
  '1': 'i',
  '0': 'o',
  '$': 's',
  '5': 's',
  '7': 't',
  '\u0430': 'a',
  '\u0435': 'e',
  '\u043e': 'o',
  '\u0440': 'p',
  '\u0441': 'c',
  '\u0445': 'x',
  '\u0456': 'i',
  '\u0455': 's',
  '\u04bb': 'h',
  '\u0501': 'd',
  '\u0261': 'g',
  '\u03bf': 'o',
  '\u03b1': 'a',
  '\u03b5': 'e',
};

const PATTERNS = BAD_WORDS.filter((word) => /^[a-z]+$/.test(word)).map(wordToPattern);

// Do not add the g flag; .test() would then skip every other call.
const LINK_RE =
  /(?:https?:\/\/|www\.)\S+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|gg|co|edu|gov|app|dev|me|tv|info|biz|us|uk|ru|xyz|ly|link|site|chat)\b\S*|\b(?:\d{1,3}\.){3}\d{1,3}\b|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

const EMBED_RE = /(?:^|[^a-z0-9])(?:javascript|data|blob):/i;

function wordToPattern(word) {
  const body = [...word]
    .map((ch, index) => {
      const atom = `${ch}+`;
      return index === 0 ? atom : `[^a-z0-9]{0,3}${atom}`;
    })
    .join('');
  return new RegExp(`(?<![a-z0-9])${body}(?![a-z0-9])`, 'g');
}

function foldChars(text) {
  let folded = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const lower = ch.toLowerCase();
    const mapped = FOLD[ch] || FOLD[lower] || (lower.length === 1 ? lower : ch);
    folded += mapped.length === 1 ? mapped : ch;
  }
  return folded.length === text.length ? folded : text;
}

function mergeRanges(ranges) {
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
    else merged.push([range[0], range[1]]);
  }
  return merged;
}

export function sanitize(text) {
  return text
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/<[^>]*>/g, '');
}

export function containsLink(text) {
  if (typeof text !== 'string' || !text) return false;
  return LINK_RE.test(text) || EMBED_RE.test(text);
}

export function filterProfanity(text) {
  if (typeof text !== 'string' || !text) return '';
  const folded = foldChars(text);
  const ranges = [];
  for (const pattern of PATTERNS) {
    pattern.lastIndex = 0;
    for (const match of folded.matchAll(pattern)) {
      if (match.index === undefined || match[0].length === 0) continue;
      ranges.push([match.index, match.index + match[0].length]);
    }
  }
  if (!ranges.length) return text;
  let out = text;
  for (const [start, end] of mergeRanges(ranges).reverse()) {
    out = `${out.slice(0, start)}${STAR}${out.slice(end)}`;
  }
  return out;
}

export function hasProfanity(text) {
  return filterProfanity(text) !== text;
}
