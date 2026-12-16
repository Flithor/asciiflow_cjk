// Internal continuation cell. Control characters are filtered at input.
export const TRAIL = "\0";
const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });

export function* graphemes(line: string) {
  if (/^[\x00-\x7f]*$/.test(line)) {
    yield* line;
    return;
  }
  for (const { segment } of segmenter.segment(line)) yield segment;
}

// Ambiguous characters, including box drawing, stay one cell wide.
const wide = /^[\u1100-\u115f\u2329\u232a\u2e80-\u303e\u3040-\ua4cf\ua960-\ua97c\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{16fe0}-\u{18dff}\u{1aff0}-\u{1b2ff}\u{1f200}-\u{1f251}\u{20000}-\u{3fffd}\p{Emoji_Presentation}]/u;

export function cellWidth(value: string) {
  return value && (wide.test(value) || value.includes("\ufe0f")) ? 2 : 1;
}
