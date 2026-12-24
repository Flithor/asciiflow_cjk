// Internal continuation cell. Control characters are filtered at input.
export const TRAIL = "\0";
const segmenter = typeof Intl.Segmenter === "function"
  ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
  : null;

export function* graphemes(line: string) {
  if (/^[\x00-\x7f]*$/.test(line)) {
    yield* line;
    return;
  }
  if (segmenter) {
    for (const { segment } of segmenter.segment(line)) yield segment;
    return;
  }
  // Fall back to code points, preserving combining marks and joined emoji.
  let cluster = "";
  for (const char of line) {
    if (cluster && !/[\p{Mark}\p{Emoji_Modifier}\u200d]/u.test(char)
        && !cluster.endsWith("\u200d")) {
      yield cluster;
      cluster = "";
    }
    cluster += char;
  }
  if (cluster) yield cluster;
}

// ---------------------------------------------------------------------------
// Cell width classification
//
// Cell width is decided by measuring the glyph in the same font stack the
// canvas renders with (see font.ts), rather than by hard-coded Unicode ranges.
// The "half width" reference is the advance of a digit in the active font and
// the "full width" reference is a CJK ideograph; anything measuring past the
// midpoint between the two occupies two cells. This follows the actual glyph
// metrics, so ambiguous characters (box drawing, arrows, symbols) are classified
// the way the font really renders them instead of by an East Asian Width table.
//
// Box drawing, block elements and geometric shapes therefore take two cells when
// the selected font draws them full-width (CJK mono families such as SimSun or
// NSimSun), and one cell when it draws them half-width (Source Code Pro,
// Consolas, …). The drawing engine steps by these widths (see `adjacentCell` in
// layer.ts) and the layer can be re-flowed when the font switches (see
// `reflowLayer`).
// ---------------------------------------------------------------------------

/**
 * Static East Asian Width fallback, used when no canvas is available (Node.js
 * unit tests, SSR). Mirrors the measurement rule: wide ranges and emoji
 * presentation select two cells, everything else one.
 */
const WIDE_FALLBACK = /^[\u1100-\u115f\u2329\u232a\u2e80-\u303e\u3040-\ua4cf\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}\p{Emoji_Presentation}]/u;

function staticCellWidth(value: string): 1 | 2 {
  return value && (WIDE_FALLBACK.test(value) || value.includes("\ufe0f")) ? 2 : 1;
}

/** Control characters only (includes the TRAIL continuation marker). */
const CONTROL_ONLY = /^[\x00-\x1f\x7f]+$/;

let measureContext: CanvasRenderingContext2D | null = null;
let halfWidth = 0;
let fullWidth = 0;
let threshold = 0;
const widthCache = new Map<string, 1 | 2>();

const MAX_CACHE_ENTRIES = 4096;

/**
 * Point the classifier at a CSS font stack. Call this once the fonts in the
 * stack are ready (after `document.fonts.load`) and whenever the selected font
 * changes. Clears the cache because every glyph may now measure differently.
 */
export function updateWidthMetrics(fontSpec: string): void {
  widthCache.clear();
  if (typeof document === "undefined") {
    measureContext = null;
    return;
  }
  if (!measureContext) {
    measureContext = document.createElement("canvas").getContext("2d");
  }
  if (!measureContext) {
    return;
  }

  measureContext.font = fontSpec;
  const half = measureContext.measureText("0").width;
  if (!(half > 0)) {
    // Degenerate font stack — fall back to static ranges.
    measureContext = null;
    return;
  }
  const full = measureContext.measureText("中").width;

  halfWidth = half;
  // If no glyph in the stack covers the CJK reference the sample falls back to
  // an unrelated face; assume the conventional two-cell advance in that case.
  fullWidth = full > half * 1.2 ? full : half * 2;
  threshold = (halfWidth + fullWidth) / 2;
}

/** Whether glyph widths are being measured (a canvas and font are active). */
export function isWidthMeasurementActive(): boolean {
  return measureContext !== null && halfWidth > 0;
}

export function cellWidth(value: string): 1 | 2 {
  if (!value) return 1;
  // The continuation marker and stray control characters are never rendered as
  // glyphs. Measuring them is meaningless — some fonts report the full-width
  // fallback width for NUL, which would make TRAIL cells "two cells wide" and
  // send every width-based loop (and the undo-layer bookkeeping) into a spin.
  if (CONTROL_ONLY.test(value)) return 1;

  const cached = widthCache.get(value);
  if (cached !== undefined) return cached;

  let width: 1 | 2;
  if (measureContext && halfWidth > 0) {
    width = measureContext.measureText(value).width > threshold ? 2 : 1;
  } else {
    width = staticCellWidth(value);
  }

  if (widthCache.size >= MAX_CACHE_ENTRIES) widthCache.clear();
  widthCache.set(value, width);
  return width;
}
