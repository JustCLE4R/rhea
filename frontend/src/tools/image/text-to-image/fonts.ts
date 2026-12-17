// Bundled fonts (D47, a narrow exception to D16): Latin and Latin Extended subsets of eight SIL OFL 1.1 fonts,
// served from the site's own /assets/ (Vite emits each woff2 as a hashed file). Nothing here is fetched until
// this tool opens and a layer actually uses the font. No Google Fonts or other CDN.
import antonLatin400 from '@fontsource/anton/files/anton-latin-400-normal.woff2?url';
import antonLatinExt400 from '@fontsource/anton/files/anton-latin-ext-400-normal.woff2?url';
import lilitaOneLatin400 from '@fontsource/lilita-one/files/lilita-one-latin-400-normal.woff2?url';
import lilitaOneLatinExt400 from '@fontsource/lilita-one/files/lilita-one-latin-ext-400-normal.woff2?url';
import pacificoLatin400 from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff2?url';
import pacificoLatinExt400 from '@fontsource/pacifico/files/pacifico-latin-ext-400-normal.woff2?url';
import caveatLatin400 from '@fontsource/caveat/files/caveat-latin-400-normal.woff2?url';
import caveatLatinExt400 from '@fontsource/caveat/files/caveat-latin-ext-400-normal.woff2?url';
import caveatLatin700 from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url';
import caveatLatinExt700 from '@fontsource/caveat/files/caveat-latin-ext-700-normal.woff2?url';
import playfairDisplayLatin400 from '@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2?url';
import playfairDisplayLatinExt400 from '@fontsource/playfair-display/files/playfair-display-latin-ext-400-normal.woff2?url';
import playfairDisplayLatin700 from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url';
import playfairDisplayLatinExt700 from '@fontsource/playfair-display/files/playfair-display-latin-ext-700-normal.woff2?url';
import nunitoLatin400 from '@fontsource/nunito/files/nunito-latin-400-normal.woff2?url';
import nunitoLatinExt400 from '@fontsource/nunito/files/nunito-latin-ext-400-normal.woff2?url';
import nunitoLatin700 from '@fontsource/nunito/files/nunito-latin-700-normal.woff2?url';
import nunitoLatinExt700 from '@fontsource/nunito/files/nunito-latin-ext-700-normal.woff2?url';
import jetbrainsMonoLatin400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import jetbrainsMonoLatinExt400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-400-normal.woff2?url';
import jetbrainsMonoLatin700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-700-normal.woff2?url';
import jetbrainsMonoLatinExt700 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-ext-700-normal.woff2?url';
import interLatin400 from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import interLatinExt400 from '@fontsource/inter/files/inter-latin-ext-400-normal.woff2?url';
import interLatin700 from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import interLatinExt700 from '@fontsource/inter/files/inter-latin-ext-700-normal.woff2?url';
import { FONT_CATALOG, fontDef, type FontId, type FontWeight } from './logic';

interface FontFile {
  weight: FontWeight;
  subset: 'latin' | 'latin-ext';
  url: string;
}

const BUNDLED_FILES: Partial<Record<FontId, readonly FontFile[]>> = {
  'anton': [{ weight: 400, subset: 'latin', url: antonLatin400 }, { weight: 400, subset: 'latin-ext', url: antonLatinExt400 }],
  'lilita-one': [{ weight: 400, subset: 'latin', url: lilitaOneLatin400 }, { weight: 400, subset: 'latin-ext', url: lilitaOneLatinExt400 }],
  'pacifico': [{ weight: 400, subset: 'latin', url: pacificoLatin400 }, { weight: 400, subset: 'latin-ext', url: pacificoLatinExt400 }],
  'caveat': [{ weight: 400, subset: 'latin', url: caveatLatin400 }, { weight: 400, subset: 'latin-ext', url: caveatLatinExt400 }, { weight: 700, subset: 'latin', url: caveatLatin700 }, { weight: 700, subset: 'latin-ext', url: caveatLatinExt700 }],
  'playfair-display': [{ weight: 400, subset: 'latin', url: playfairDisplayLatin400 }, { weight: 400, subset: 'latin-ext', url: playfairDisplayLatinExt400 }, { weight: 700, subset: 'latin', url: playfairDisplayLatin700 }, { weight: 700, subset: 'latin-ext', url: playfairDisplayLatinExt700 }],
  'nunito': [{ weight: 400, subset: 'latin', url: nunitoLatin400 }, { weight: 400, subset: 'latin-ext', url: nunitoLatinExt400 }, { weight: 700, subset: 'latin', url: nunitoLatin700 }, { weight: 700, subset: 'latin-ext', url: nunitoLatinExt700 }],
  'jetbrains-mono': [{ weight: 400, subset: 'latin', url: jetbrainsMonoLatin400 }, { weight: 400, subset: 'latin-ext', url: jetbrainsMonoLatinExt400 }, { weight: 700, subset: 'latin', url: jetbrainsMonoLatin700 }, { weight: 700, subset: 'latin-ext', url: jetbrainsMonoLatinExt700 }],
  'inter': [{ weight: 400, subset: 'latin', url: interLatin400 }, { weight: 400, subset: 'latin-ext', url: interLatinExt400 }, { weight: 700, subset: 'latin', url: interLatin700 }, { weight: 700, subset: 'latin-ext', url: interLatinExt700 }],
};

const UNICODE_RANGE = {
  latin: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  'latin-ext':
    'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF',
} as const;

/** The licence text of each bundled font, loaded only when the licence panel is opened. */
export const LICENSE_LOADERS: Partial<Record<FontId, () => Promise<string>>> = {
  'anton': () => import('@fontsource/anton/LICENSE?raw').then((module) => module.default),
  'lilita-one': () => import('@fontsource/lilita-one/LICENSE?raw').then((module) => module.default),
  'pacifico': () => import('@fontsource/pacifico/LICENSE?raw').then((module) => module.default),
  'caveat': () => import('@fontsource/caveat/LICENSE?raw').then((module) => module.default),
  'playfair-display': () => import('@fontsource/playfair-display/LICENSE?raw').then((module) => module.default),
  'nunito': () => import('@fontsource/nunito/LICENSE?raw').then((module) => module.default),
  'jetbrains-mono': () => import('@fontsource/jetbrains-mono/LICENSE?raw').then((module) => module.default),
  'inter': () => import('@fontsource/inter/LICENSE?raw').then((module) => module.default),
};

/** Bundled files per font, with sizes unknown here; the build report lists them. */
export function bundledFontFiles(id: FontId): readonly FontFile[] {
  return BUNDLED_FILES[id] ?? [];
}

const loading = new Map<FontId, Promise<void>>();

/**
 * Makes a font ready for drawing: registers its faces and waits for them. System fonts are ready at once.
 * The result is cached, so asking again is free; a failed load is retried next time.
 */
export function ensureFont(id: FontId): Promise<void> {
  const def = fontDef(id);
  const files = BUNDLED_FILES[def.id];
  if (!def.bundled || !files || typeof FontFace === 'undefined') return Promise.resolve();
  const cached = loading.get(def.id);
  if (cached) return cached;
  const promise = Promise.all(
    files.map(async (file) => {
      const face = new FontFace(def.family.replace(/'/g, ''), `url(${file.url}) format('woff2')`, {
        weight: String(file.weight),
        style: 'normal',
        unicodeRange: UNICODE_RANGE[file.subset],
        display: 'block',
      });
      await face.load();
      document.fonts.add(face);
    }),
  ).then(
    () => undefined,
    (error: unknown) => {
      loading.delete(def.id);
      throw error;
    },
  );
  loading.set(def.id, promise);
  return promise;
}

/** Ensures every font in a list; resolves with the ids that failed (they draw with their fallback stack). */
export async function ensureFonts(ids: readonly FontId[]): Promise<FontId[]> {
  const unique = [...new Set(ids)];
  const results = await Promise.allSettled(unique.map((id) => ensureFont(id)));
  return unique.filter((_, index) => results[index]?.status === 'rejected');
}

export const BUNDLED_FONT_COUNT = FONT_CATALOG.filter((font) => font.bundled).length;
