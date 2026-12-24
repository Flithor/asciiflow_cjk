/**
 * Font configuration and measurement for the canvas.
 *
 * The canvas renders with a user-selectable monospace font. The selected family
 * is always followed by a fallback chain so glyphs the selected font lacks
 * (box drawing, CJK ideographs, emoji, …) are substituted by the system instead
 * of rendering as tofu. Cell dimensions and per-glyph widths are measured from
 * the active stack so the grid, hit-testing, text layout and width
 * classification all agree on exact pixel dimensions.
 */

import { updateWidthMetrics } from "#asciiflow/client/width";

/** Size of the canvas font, in CSS pixels. */
export const FONT_SIZE = 15;

/**
 * Bundled webfont. Always available, and the primary fallback for glyphs the
 * selected family does not cover.
 */
export const DEFAULT_FONT_FAMILY = "Source Code Pro";

/**
 * Fallback chain appended after the selected family. Source Code Pro comes
 * first so box drawing and block glyphs keep a one-cell advance even when the
 * selected font has no glyph for them; the CJK and emoji families after it
 * provide missing-glyph substitution for the rest of Unicode.
 */
const FALLBACK_FAMILIES = [
  "Source Code Pro",
  "Noto Sans Mono CJK SC",
  "Sarasa Mono SC",
  "Microsoft YaHei UI",
  "Microsoft YaHei",
  "PingFang SC",
  "Hiragino Sans GB",
  "Noto Sans SC",
  "Noto Sans CJK SC",
  "SimSun",
  "NSimSun",
  "Segoe UI Symbol",
  "Segoe UI Emoji",
  "Apple Color Emoji",
  "Noto Color Emoji",
  "monospace",
  "sans-serif",
];

function quoteFamily(family: string): string {
  return `"${family.replace(/"/g, "")}"`;
}

/** CSS font-family stack: the selected family followed by the fallbacks. */
export function fontFamilyStack(family: string): string {
  const selected =
    family && family.trim() ? family.trim() : DEFAULT_FONT_FAMILY;
  const families = [selected];
  for (const fallback of FALLBACK_FAMILIES) {
    if (families.indexOf(fallback) < 0) families.push(fallback);
  }
  return families.map(quoteFamily).join(", ");
}

/** CSS font shorthand for a font family stack at {@link FONT_SIZE}. */
export function fontSpecFor(family: string): string {
  return `${FONT_SIZE}px ${fontFamilyStack(family)}`;
}

/** Currently selected family (without the fallback chain). */
export let FONT_FAMILY = DEFAULT_FONT_FAMILY;
/** CSS font shorthand used for canvas measurement and rendering. */
export let FONT_SPEC = fontSpecFor(FONT_FAMILY);

/** Measured character cell dimensions — set by `initFont()`. */
export let CHAR_PIXELS_H = 9; // sensible defaults until measured
export let CHAR_PIXELS_V = 18;
/** Baseline offset: distance from top of cell to the text baseline. */
export let CHAR_BASELINE = 14;

/**
 * Snap a zoom level so that `zoom * CHAR_PIXELS_V` is an integer.
 * This prevents sub-pixel gaps between adjacent cells at certain zooms.
 */
export function snapZoom(zoom: number): number {
  return Math.round(zoom * CHAR_PIXELS_V) / CHAR_PIXELS_V;
}

/**
 * Apply a font family and measure character cell dimensions and glyph widths.
 * Must be called (and awaited) before the first render, and again whenever the
 * selected font changes.
 */
export async function initFont(
  family: string = FONT_FAMILY
): Promise<void> {
  FONT_FAMILY = family && family.trim() ? family.trim() : DEFAULT_FONT_FAMILY;
  FONT_SPEC = fontSpecFor(FONT_FAMILY);

  // Wait for the font to be available (loaded via @font-face in index.html,
  // or a local system font). Falls back after timeout — the fallback chain
  // still renders something usable.
  if (typeof document !== "undefined" && document.fonts) {
    try {
      await Promise.race([
        document.fonts.load(FONT_SPEC),
        new Promise((r) => setTimeout(r, 3000)),
      ]);
    } catch {
      // Font loading not supported or failed — continue with fallback.
    }
  }

  measureCell();
  updateWidthMetrics(FONT_SPEC);
}

/** Measure cell size and baseline from the active {@link FONT_SPEC}. */
function measureCell(): void {
  if (typeof document === "undefined") return;

  // Measure using an off-screen canvas.
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.font = FONT_SPEC;

  // Width: monospace fonts have uniform advance width. Measure a digit so a
  // missing Latin "M" cannot skew the cell width.
  const metrics = ctx.measureText("0");
  const digitWidth = metrics.width;
  if (!(digitWidth > 0)) return;
  CHAR_PIXELS_H = Math.ceil(digitWidth);

  // Height: box-drawing characters (│, ┌, etc.) often extend beyond the
  // font's em-box so they tile seamlessly. Measure the actual rendered
  // extents of │ (in the selected font, which is what draws them) to get the
  // true cell height needed to avoid overlap.
  const boxMetrics = ctx.measureText("│");
  if (
    boxMetrics.actualBoundingBoxAscent !== undefined &&
    boxMetrics.actualBoundingBoxDescent !== undefined
  ) {
    const ascent = Math.ceil(boxMetrics.actualBoundingBoxAscent);
    const descent = Math.ceil(boxMetrics.actualBoundingBoxDescent);
    CHAR_PIXELS_V = ascent + descent;
    CHAR_BASELINE = ascent;
  } else if (
    metrics.fontBoundingBoxAscent !== undefined &&
    metrics.fontBoundingBoxDescent !== undefined
  ) {
    CHAR_PIXELS_V = Math.ceil(
      metrics.fontBoundingBoxAscent + metrics.fontBoundingBoxDescent
    );
    CHAR_BASELINE = Math.ceil(metrics.fontBoundingBoxAscent);
  } else {
    // Fallback: estimate from font size.
    CHAR_PIXELS_V = Math.ceil(FONT_SIZE * 1.2);
    CHAR_BASELINE = Math.round(FONT_SIZE);
  }
}

// ---------------------------------------------------------------------------
// Monospace font discovery
// ---------------------------------------------------------------------------

/**
 * Common monospace families probed when the Local Font Access API is not
 * available (Firefox, Safari) or the user declines the permission prompt.
 */
const CANDIDATE_MONOSPACE_FAMILIES = [
  "Consolas",
  "Cascadia Mono",
  "Cascadia Mono Light",
  "Cascadia Code",
  "Courier New",
  "Lucida Console",
  "Lucida Sans Typewriter",
  "Menlo",
  "Monaco",
  "SF Mono",
  "Andale Mono",
  "DejaVu Sans Mono",
  "Liberation Mono",
  "Ubuntu Mono",
  "Noto Sans Mono",
  "Noto Sans Mono CJK SC",
  "Sarasa Mono SC",
  "Sarasa Mono TC",
  "Sarasa Term SC",
  "Source Han Mono",
  "M+ 1m",
  "JetBrains Mono",
  "Fira Code",
  "IBM Plex Mono",
  "Roboto Mono",
  "Hack",
  "Inconsolata",
  "Iosevka",
  "PT Mono",
  "Space Mono",
  "Anonymous Pro",
  "Victor Mono",
  "OCR A Extended",
  "MS Gothic",
  "MS Mincho",
  "MS UI Gothic",
  "SimSun",
  "NSimSun",
  "FangSong",
  "KaiTi",
  "MingLiU",
  "PMingLiU",
];

let probeContext: CanvasRenderingContext2D | null | undefined;
let fontListCache: string[] | null = null;

function getProbeContext(): CanvasRenderingContext2D | null {
  if (probeContext !== undefined) return probeContext;
  probeContext =
    typeof document === "undefined"
      ? null
      : document.createElement("canvas").getContext("2d");
  return probeContext;
}

/** True when the family is installed and rendered by the browser itself. */
function isFontAvailable(family: string): boolean {
  const ctx = getProbeContext();
  if (!ctx) return false;
  const sample = "mmmmmmmmmmlli";
  const width = (stack: string) => {
    ctx.font = `${FONT_SIZE}px ${stack}`;
    return ctx.measureText(sample).width;
  };
  const baseMono = width("monospace");
  const baseSerif = width("serif");
  const withMono = width(`${quoteFamily(family)}, monospace`);
  const withSerif = width(`${quoteFamily(family)}, serif`);
  // A missing family falls through to the generic face, so its metrics match
  // the bare generic. An installed family differs from at least one of them.
  return withMono !== baseMono || withSerif !== baseSerif;
}

/** True when the family gives every sampled glyph the same advance. */
function isMonospaceFamily(family: string): boolean {
  const ctx = getProbeContext();
  if (!ctx) return false;
  ctx.font = `${FONT_SIZE}px ${quoteFamily(family)}, monospace`;
  const reference = ctx.measureText("0").width;
  if (!(reference > 0)) return false;
  const samples = ["i", "l", "I", "W", "m", "0", "1", "@"];
  return samples.every(
    (ch) => Math.abs(ctx.measureText(ch).width - reference) <= 0.01
  );
}

async function queryLocalFontFamilies(): Promise<string[]> {
  // The Local Font Access API lives on `window` (Window.queryLocalFonts).
  // Fall back to `navigator` for older Chromium builds that exposed it there.
  const host: any = typeof window !== "undefined" ? window : undefined;
  const holder = host && typeof host.queryLocalFonts === "function"
    ? host
    : typeof navigator !== "undefined" &&
      typeof (navigator as any).queryLocalFonts === "function"
    ? navigator
    : undefined;
  if (!holder) return [];
  try {
    const fonts: Array<{ family?: string }> = await (holder as any).queryLocalFonts();
    const families = new Set<string>();
    for (const font of fonts) {
      if (font && font.family) families.add(font.family);
    }
    return [...families];
  } catch {
    // Permission denied or API failure — fall back to the curated probe list.
    return [];
  }
}

export interface IFontList {
  families: string[];
  /** True when the list came from enumerating installed system fonts. */
  fromSystem: boolean;
}

/**
 * List selectable monospace families. The bundled default is always included;
 * system families come from the Local Font Access API when the browser supports
 * it (Chromium, requires a user gesture and permission), otherwise from
 * probing a curated list. Non-monospace families are filtered out.
 */
export async function listMonospaceFonts(
  includeSystem = false
): Promise<IFontList> {
  if (includeSystem) {
    const local = await queryLocalFontFamilies();
    if (local.length) {
      const families = new Set<string>([DEFAULT_FONT_FAMILY]);
      for (const family of local) {
        if (isMonospaceFamily(family)) families.add(family);
      }
      fontListCache = [...families].sort((a, b) => a.localeCompare(b));
      return { families: fontListCache, fromSystem: true };
    }
  } else if (fontListCache) {
    return { families: fontListCache, fromSystem: false };
  }

  // Probe the curated candidate list (fresh every time when the caller asked
  // for system fonts but the API is unavailable, so the click still does work).
  const families = new Set<string>([DEFAULT_FONT_FAMILY]);
  for (const family of CANDIDATE_MONOSPACE_FAMILIES) {
    if (isFontAvailable(family) && isMonospaceFamily(family)) {
      families.add(family);
    }
  }
  fontListCache = [...families].sort((a, b) => a.localeCompare(b));
  return { families: fontListCache, fromSystem: false };
}
