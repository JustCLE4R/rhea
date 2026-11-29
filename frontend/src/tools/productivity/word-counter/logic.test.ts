import { describe, expect, it } from 'vitest';
import { analyzeText, formatDurationSeconds } from './logic';

describe('word-counter logic', () => {
  it('returns all zeroes for empty input and handles whitespace-only input cleanly', () => {
    expect(analyzeText('')).toEqual({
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
    });

    const ws = analyzeText('   \n\n  ');
    expect(ws.words).toBe(0);
    expect(ws.charsWithoutSpaces).toBe(0);
    expect(ws.lines).toBe(3);
    expect(ws.paragraphs).toBe(0);
  });

  it('counts words, sentences, paragraphs, Unicode/emoji code points, and reading/speaking time', () => {
    const text = 'Café 🚀 is great! It works well.\n\nSecond paragraph here.';
    const res = analyzeText(text, { filterStopWords: false });
    expect(res.words).toBe(9);
    expect(res.sentences).toBe(3);
    expect(res.paragraphs).toBe(2);
    expect(res.lines).toBe(3);
    expect(res.bytes).toBeGreaterThan(res.charsWithSpaces);
    expect(res.speakingTimeSeconds).toBeGreaterThanOrEqual(res.readingTimeSeconds);
  });

  it('filters stop words optionally and safely counts __proto__ / constructor keywords', () => {
    const resFiltered = analyzeText('the quick fox and the quick dog', { filterStopWords: true });
    expect(resFiltered.topKeywords[0]?.word).toBe('quick');
    expect(resFiltered.topKeywords[0]?.count).toBe(2);
    expect(resFiltered.topKeywords.some((k) => k.word === 'the')).toBe(false);

    const resProto = analyzeText('__proto__ constructor constructor', { filterStopWords: false });
    expect(resProto.topKeywords[0]?.word).toBe('constructor');
    expect(resProto.topKeywords[0]?.count).toBe(2);
  });

  it('formats durations across seconds, minutes, and hours', () => {
    expect(formatDurationSeconds(0)).toBe('0s');
    expect(formatDurationSeconds(45)).toBe('45s');
    expect(formatDurationSeconds(125)).toBe('2m 5s');
    expect(formatDurationSeconds(3660)).toBe('1h 1m');
  });
});
