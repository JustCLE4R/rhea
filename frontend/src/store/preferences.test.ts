import { beforeEach, describe, expect, it } from 'vitest';
import {
  MAX_RECENT_TOOLS,
  PREFERENCES_STORAGE_KEY,
  buildPreferencesExport,
  defaultPreferences,
  parsePreferencesFile,
  usePreferences,
} from './preferences';

const actions = () => usePreferences.getState();

beforeEach(() => {
  usePreferences.setState(defaultPreferences);
});

describe('preferences store', () => {
  it('toggles favorites', () => {
    actions().toggleFavorite('a');
    actions().toggleFavorite('b');
    expect(actions().favorites).toEqual(['a', 'b']);
    actions().toggleFavorite('a');
    expect(actions().favorites).toEqual(['b']);
  });

  it('records recent tools most-recent-first, de-duplicated, capped at 8', () => {
    for (let i = 1; i <= 10; i += 1) actions().recordToolVisit(`tool-${i}`);
    actions().recordToolVisit('tool-5');
    const recent = actions().recentTools;
    expect(recent).toHaveLength(MAX_RECENT_TOOLS);
    expect(recent[0]).toBe('tool-5');
    expect(new Set(recent).size).toBe(recent.length);
    expect(recent).not.toContain('tool-1');
  });

  it('does not emit an update when revisiting the most recent tool', () => {
    actions().recordToolVisit('x');
    const before = usePreferences.getState();
    actions().recordToolVisit('x');
    expect(usePreferences.getState()).toBe(before);
  });

  it('clears recents, sets theme, and toggles the sidebar', () => {
    actions().recordToolVisit('x');
    actions().clearRecentTools();
    actions().setTheme('dark');
    actions().toggleSidebar();
    expect(actions()).toMatchObject({ recentTools: [], theme: 'dark', sidebarCollapsed: true });
  });

  it('persists only preference data to localStorage', () => {
    actions().toggleFavorite('json-formatter');
    const stored = JSON.parse(localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? '{}') as {
      state: Record<string, unknown>;
    };
    expect(Object.keys(stored.state).sort()).toEqual(['favorites', 'recentTools', 'sidebarCollapsed', 'theme']);
    expect(stored.state.favorites).toEqual(['json-formatter']);
  });
});

describe('preferences import/export', () => {
  it('round-trips through export and import', () => {
    actions().toggleFavorite('a');
    actions().recordToolVisit('b');
    actions().setTheme('light');
    const exported = JSON.stringify(buildPreferencesExport(actions()));

    usePreferences.setState(defaultPreferences);
    const parsed = parsePreferencesFile(exported);
    if (!parsed.ok) throw new Error(parsed.error);
    actions().importPreferences(parsed.data);

    expect(actions()).toMatchObject({ favorites: ['a'], recentTools: ['b'], theme: 'light' });
  });

  it('de-duplicates and caps imported lists', () => {
    actions().importPreferences({
      format: 'tools-preferences',
      version: 1,
      favorites: ['a', 'a', 'b'],
      recentTools: Array.from({ length: 20 }, (_, i) => `t${i}`),
    });
    expect(actions().favorites).toEqual(['a', 'b']);
    expect(actions().recentTools).toHaveLength(MAX_RECENT_TOOLS);
  });

  it.each([
    ['not json', /not valid JSON/],
    ['{"favorites": []}', /doesn't look like/],
    ['{"format":"tools-preferences","version":1,"favorites":[1],"recentTools":[]}', /favorites/],
    ['{"format":"tools-preferences","version":1,"favorites":[],"recentTools":[],"theme":"neon"}', /theme/],
  ])('rejects invalid files: %s', (text, message) => {
    const result = parsePreferencesFile(text);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(message);
  });
});
