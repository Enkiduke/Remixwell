export interface ImportedGoogleFont {
  family: string;
  cssUrl: string;
}

// Axis specs per family: Google returns an error for weights a family doesn't have, so each is listed explicitly.
const BUILT_IN_FAMILIES: Array<[string, string]> = [
  ['Roboto', ':ital,wght@0,100..900;1,100..900'],
  ['Inter', ':ital,wght@0,100..900;1,100..900'],
  ['Montserrat', ':ital,wght@0,100..900;1,100..900'],
  ['Poppins', ':ital,wght@0,300;0,400;0,600;0,800;1,400;1,700'],
  ['Oswald', ':wght@200..700'],
  ['Bebas Neue', ''],
  ['Anton', ''],
  ['Playfair Display', ':ital,wght@0,400..900;1,400..900'],
  ['Lora', ':ital,wght@0,400..700;1,400..700'],
  ['Cormorant Garamond', ':ital,wght@0,300..700;1,300..700'],
  ['Dancing Script', ':wght@400..700'],
  ['Caveat', ':wght@400..700'],
  ['Pacifico', ''],
  ['Permanent Marker', ''],
  ['Space Grotesk', ':wght@300..700'],
  ['Righteous', ''],
];

/** Fonts offered out of the box (all Google Fonts, loaded on first use). */
export const DEFAULT_IMPORTED_GOOGLE_FONTS: ImportedGoogleFont[] = BUILT_IN_FAMILIES.map(([family, axes]) => ({
  family,
  cssUrl: `https://fonts.googleapis.com/css2?family=${family.replace(/\s+/g, '+')}${axes}&display=swap`,
}));

const GOOGLE_CSS_HOST = 'fonts.googleapis.com';
const GOOGLE_CSS_PATH = '/css2';
const FONT_LOAD_TIMEOUT_MS = 5000;

function cleanUrl(value: string) {
  return value.trim().replaceAll('&amp;', '&');
}

function familyToCssUrl(family: string) {
  const encoded = family.trim().replace(/\s+/g, '+');
  return `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`;
}

function parseCssUrl(rawUrl: string): ImportedGoogleFont[] {
  const url = new URL(cleanUrl(rawUrl));
  if (url.hostname !== GOOGLE_CSS_HOST || url.pathname !== GOOGLE_CSS_PATH) {
    throw new Error('Paste a Google Fonts CSS2 link or import code.');
  }

  const families = url.searchParams.getAll('family')
    .map((familySpec) => familySpec.split(':')[0]?.trim())
    .filter((family): family is string => Boolean(family));

  if (families.length === 0) {
    throw new Error('No font family was found in that Google Fonts link.');
  }

  url.searchParams.set('display', url.searchParams.get('display') || 'swap');
  return families.map((family) => ({ family, cssUrl: url.toString() }));
}

function parseSpecimenUrl(rawUrl: string): ImportedGoogleFont[] {
  const url = new URL(cleanUrl(rawUrl));
  if (url.hostname !== 'fonts.google.com' || !url.pathname.startsWith('/specimen/')) {
    throw new Error('Paste a Google Fonts specimen page, CSS link, import code, or family name.');
  }

  const family = decodeURIComponent(url.pathname.replace('/specimen/', '')).replace(/\+/g, ' ').trim();
  if (!family) throw new Error('No font family was found in that Google Fonts page.');
  return [{ family, cssUrl: familyToCssUrl(family) }];
}

export function parseGoogleFontInput(input: string): ImportedGoogleFont[] {
  const value = input.trim();
  if (!value) throw new Error('Paste Google Fonts import code, a font URL, or a font name.');

  const hrefMatch = value.match(/href=["']([^"']*fonts\.googleapis\.com\/css2[^"']*)["']/i);
  if (hrefMatch?.[1]) return parseCssUrl(hrefMatch[1]);

  const importMatch = value.match(/@import\s+url\((?:["']?)([^"')]*fonts\.googleapis\.com\/css2[^"')]*)(?:["']?)\)/i);
  if (importMatch?.[1]) return parseCssUrl(importMatch[1]);

  const rawCssUrlMatch = value.match(/https:\/\/fonts\.googleapis\.com\/css2[^\s"'<>)]*/i);
  if (rawCssUrlMatch?.[0]) return parseCssUrl(rawCssUrlMatch[0]);

  const specimenMatch = value.match(/https:\/\/fonts\.google\.com\/specimen\/[^\s"'<>)]*/i);
  if (specimenMatch?.[0]) return parseSpecimenUrl(specimenMatch[0]);

  if (/^[\w\s-]+$/.test(value)) {
    return [{ family: value.replace(/\s+/g, ' '), cssUrl: familyToCssUrl(value) }];
  }

  throw new Error('That does not look like a Google Fonts import, URL, or family name.');
}

export function mergeImportedGoogleFonts(current: ImportedGoogleFont[], incoming: ImportedGoogleFont[]) {
  const map = new Map<string, ImportedGoogleFont>();
  for (const font of [...current, ...incoming]) {
    map.set(font.family.toLowerCase(), font);
  }
  return Array.from(map.values()).sort((a, b) => a.family.localeCompare(b.family));
}

export function loadGoogleFont(font: ImportedGoogleFont) {
  const id = `google-font-${font.family.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  const existing = document.getElementById(id) as HTMLLinkElement | null;
  if (existing) {
    if (existing.href !== font.cssUrl) existing.href = font.cssUrl;
    return;
  }

  const link = document.createElement('link');
  link.id = id;
  link.rel = 'stylesheet';
  link.href = font.cssUrl;
  link.dataset.googleFontFamily = font.family;
  document.head.appendChild(link);
}

function waitForFontReady(family: string, weight: number) {
  if (!('fonts' in document)) return Promise.resolve();
  const descriptor = `normal ${weight} 64px "${family}"`;
  return Promise.race([
    document.fonts.load(descriptor).then(() => document.fonts.ready).then(() => undefined),
    new Promise<void>((resolve) => window.setTimeout(resolve, FONT_LOAD_TIMEOUT_MS)),
  ]);
}

export async function ensureCanvasFont(family: string, weight = 400) {
  await waitForFontReady(family, weight);
}
