/**
 * Pure text metrics, reading/speaking time, and prototype-safe keyword frequency analyzer.
 */

export const READING_WPM = 200;
export const SPEAKING_WPM = 130;

export const SAMPLE_TEXT = `Clear writing starts with concrete words and short sentences. When every paragraph carries one main idea, readers move effortlessly from opening hook to final takeaway.

Measure clear structure, eliminate filler words, and keep your message focused on what matters most to your audience.`;

const STOP_WORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and', 'any', 'are', 'as',
  'at', 'be', 'because', 'been', 'before', 'being', 'below', 'between', 'both', 'but', 'by', 'can',
  'could', 'did', 'do', 'does', 'doing', 'down', 'during', 'each', 'few', 'for', 'from', 'further',
  'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him', 'himself', 'his',
  'how', 'i', 'if', 'in', 'into', 'is', 'it', 'its', 'itself', 'just', 'me', 'more', 'most', 'my',
  'myself', 'no', 'nor', 'not', 'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our',
  'ours', 'ourselves', 'out', 'over', 'own', 'same', 'she', 'should', 'so', 'some', 'such', 'than',
  'that', 'the', 'their', 'theirs', 'them', 'themselves', 'then', 'there', 'these', 'they', 'this',
  'those', 'through', 'to', 'too', 'under', 'until', 'up', 'very', 'was', 'we', 'were', 'what',
  'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will', 'with', 'would', 'you', 'your',
  'yours', 'yourself', 'yourselves',
]);

export interface KeywordFrequency {
  word: string;
  count: number;
  densityPercent: number;
}

export interface WordCounterOptions {
  filterStopWords?: boolean;
  topLimit?: number;
}

export const DEFAULT_WORD_COUNTER_OPTIONS: Required<WordCounterOptions> = {
  filterStopWords: true,
  topLimit: 12,
};

export interface TextAnalysisResult {
  words: number;
  charsWithSpaces: number;
  charsWithoutSpaces: number;
  bytes: number;
  lines: number;
  sentences: number;
  paragraphs: number;
  readingTimeSeconds: number;
  speakingTimeSeconds: number;
  topKeywords: KeywordFrequency[];
}

const WORD_REGEX = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function formatDurationSeconds(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0s';
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins < 60) {
    return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
  }
  const hrs = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `${hrs}h ${remMins}m` : `${hrs}h`;
}

export function analyzeText(
  input: string,
  options: WordCounterOptions = {},
): TextAnalysisResult {
  const filterStopWords = options.filterStopWords ?? DEFAULT_WORD_COUNTER_OPTIONS.filterStopWords;
  const topLimit = options.topLimit ?? DEFAULT_WORD_COUNTER_OPTIONS.topLimit;

  if (input.length === 0) {
    return {
      words: 0,
      charsWithSpaces: 0,
      charsWithoutSpaces: 0,
      bytes: 0,
      lines: 0,
      sentences: 0,
      paragraphs: 0,
      readingTimeSeconds: 0,
      speakingTimeSeconds: 0,
      topKeywords: [],
    };
  }

  const charsWithSpaces = Array.from(input).length;
  const charsWithoutSpaces = Array.from(input.replace(/\s+/gu, '')).length;
  const bytes = new TextEncoder().encode(input).byteLength;
  const lines = input.split(/\r\n|\r|\n/).length;

  const matchedWords = input.match(WORD_REGEX) ?? [];
  const words = matchedWords.length;

  const trimmed = input.trim();
  const sentences =
    words === 0
      ? 0
      : trimmed
          .split(/[.!?…]+(?:\s+|$)/u)
          .map((s) => s.trim())
          .filter(Boolean).length;

  const paragraphs =
    trimmed.length === 0
      ? 0
      : trimmed
          .split(/\r?\n\s*\r?\n/u)
          .map((p) => p.trim())
          .filter(Boolean).length;

  const readingTimeSeconds = words === 0 ? 0 : Math.max(1, Math.ceil((words / READING_WPM) * 60));
  const speakingTimeSeconds = words === 0 ? 0 : Math.max(1, Math.ceil((words / SPEAKING_WPM) * 60));

  // Use Map so special words like "__proto__" or "constructor" never collide with Object.prototype
  const counts = new Map<string, number>();
  for (const raw of matchedWords) {
    const normalized = raw.toLowerCase().replace(/’/g, "'");
    if (filterStopWords && (STOP_WORDS.has(normalized) || normalized.length < 2)) continue;
    counts.set(normalized, (counts.get(normalized) ?? 0) + 1);
  }

  const topKeywords: KeywordFrequency[] = [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, Math.max(1, topLimit))
    .map(([word, count]) => ({
      word,
      count,
      densityPercent: words > 0 ? Math.round((count / words) * 1000) / 10 : 0,
    }));

  return {
    words,
    charsWithSpaces,
    charsWithoutSpaces,
    bytes,
    lines,
    sentences,
    paragraphs,
    readingTimeSeconds,
    speakingTimeSeconds,
    topKeywords,
  };
}
