import { z } from 'zod';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * localStorage key for persisted preferences.
 * KEEP IN SYNC with the inline theme script in `frontend/index.html`.
 */
export const PREFERENCES_STORAGE_KEY = 'tools-preferences';
export const MAX_RECENT_TOOLS = 8;
const MAX_FAVORITES = 500;

export const themeSchema = z.enum(['system', 'light', 'dark']);
export type Theme = z.infer<typeof themeSchema>;

const toolIdSchema = z.string().min(1).max(100);

/** Shape of the persisted (and exported) preference data. */
const preferencesDataSchema = z.object({
  favorites: z.array(toolIdSchema).max(MAX_FAVORITES),
  recentTools: z.array(toolIdSchema),
  theme: themeSchema,
  sidebarCollapsed: z.boolean(),
});

export type PreferencesData = z.infer<typeof preferencesDataSchema>;

export const PREFERENCES_EXPORT_FORMAT = 'tools-preferences';

/** Schema for user-supplied preference files (Settings -> Import). */
export const preferencesExportSchema = z.object({
  format: z.literal(PREFERENCES_EXPORT_FORMAT),
  version: z.literal(1),
  exportedAt: z.string().optional(),
  favorites: preferencesDataSchema.shape.favorites,
  recentTools: z.array(toolIdSchema).max(100),
  theme: themeSchema.optional(),
  sidebarCollapsed: z.boolean().optional(),
});

export type PreferencesExport = z.infer<typeof preferencesExportSchema>;

interface PreferencesActions {
  toggleFavorite: (toolId: string) => void;
  recordToolVisit: (toolId: string) => void;
  clearRecentTools: () => void;
  setTheme: (theme: Theme) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  importPreferences: (data: PreferencesExport) => void;
}

export type PreferencesState = PreferencesData & PreferencesActions;

export const defaultPreferences: PreferencesData = {
  favorites: [],
  recentTools: [],
  theme: 'system',
  sidebarCollapsed: false,
};

function unique(ids: readonly string[]): string[] {
  return [...new Set(ids)];
}

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      ...defaultPreferences,

      toggleFavorite: (toolId) =>
        set((state) => ({
          favorites: state.favorites.includes(toolId)
            ? state.favorites.filter((id) => id !== toolId)
            : [...state.favorites, toolId].slice(-MAX_FAVORITES),
        })),

      recordToolVisit: (toolId) =>
        set((state) => {
          // Avoid a store update (and re-renders) when the tool is already the most recent.
          if (state.recentTools[0] === toolId) return state;
          return {
            recentTools: [toolId, ...state.recentTools.filter((id) => id !== toolId)].slice(
              0,
              MAX_RECENT_TOOLS,
            ),
          };
        }),

      clearRecentTools: () => set({ recentTools: [] }),

      setTheme: (theme) => set({ theme }),

      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),

      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),

      importPreferences: (data) =>
        set((state) => ({
          favorites: unique(data.favorites),
          recentTools: unique(data.recentTools).slice(0, MAX_RECENT_TOOLS),
          theme: data.theme ?? state.theme,
          sidebarCollapsed: data.sidebarCollapsed ?? state.sidebarCollapsed,
        })),
    }),
    {
      name: PREFERENCES_STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (state): PreferencesData => ({
        favorites: state.favorites,
        recentTools: state.recentTools,
        theme: state.theme,
        sidebarCollapsed: state.sidebarCollapsed,
      }),
      // Never trust localStorage blindly: ignore corrupted or hand-edited values field by field.
      merge: (persisted, current) => {
        const parsed = preferencesDataSchema.partial().safeParse(persisted);
        if (!parsed.success) return current;
        const data = parsed.data;
        return {
          ...current,
          ...data,
          recentTools: (data.recentTools ?? current.recentTools).slice(0, MAX_RECENT_TOOLS),
        };
      },
    },
  ),
);

/** Builds the JSON payload offered by Settings -> Export. */
export function buildPreferencesExport(state: PreferencesData): PreferencesExport {
  return {
    format: PREFERENCES_EXPORT_FORMAT,
    version: 1,
    exportedAt: new Date().toISOString(),
    favorites: state.favorites,
    recentTools: state.recentTools,
    theme: state.theme,
    sidebarCollapsed: state.sidebarCollapsed,
  };
}

/** Parses an imported preferences file. Returns a readable error instead of throwing. */
export function parsePreferencesFile(
  text: string,
): { ok: true; data: PreferencesExport } | { ok: false; error: string } {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, error: 'The file is not valid JSON.' };
  }
  const result = preferencesExportSchema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const where = issue && issue.path.length > 0 ? ` (at "${issue.path.join('.')}")` : '';
    return {
      ok: false,
      error: `This doesn't look like a preferences export${where}.`,
    };
  }
  return { ok: true, data: result.data };
}
