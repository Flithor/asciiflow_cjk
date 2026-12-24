import { cellWidth, graphemes } from "#asciiflow/client/width";

/**
 * Lorem ipsum text generator used by the text tool's "Lorem ipsum" mode.
 *
 * Only the base (English) word list ships in the bundle. Every other language
 * is a small JSON resource under `public/lorem/<code>.json`, fetched the first
 * time that language is selected (or first used) and cached in memory, so the
 * initial download stays small.
 */

export interface LoremLanguage {
  /** Language code shown in the picker, e.g. "en". */
  code: string;
  /** Native name shown in the language dropdown. */
  label: string;
  /** True for languages written without spaces between words (zh, ja). */
  compact: boolean;
  comma: string;
  period: string;
  /** Capitalise the first letter of every sentence. */
  capitalize: boolean;
}

export interface LoremWordBank {
  words: string[];
}

export const LOREM_LANGUAGES: LoremLanguage[] = [
  { code: "en", label: "English", compact: false, comma: ",", period: ".", capitalize: true },
  { code: "zh", label: "中文", compact: true, comma: "，", period: "。", capitalize: false },
  { code: "ja", label: "日本語", compact: true, comma: "、", period: "。", capitalize: false },
  { code: "ko", label: "한국어", compact: false, comma: ",", period: ".", capitalize: false },
  { code: "es", label: "Español", compact: false, comma: ",", period: ".", capitalize: true },
  { code: "fr", label: "Français", compact: false, comma: ",", period: ".", capitalize: true },
  { code: "de", label: "Deutsch", compact: false, comma: ",", period: ".", capitalize: true },
  { code: "ru", label: "Русский", compact: false, comma: ",", period: ".", capitalize: true },
];

/** Base (English) word list — the classic lorem ipsum vocabulary. */
const BASE_WORDS = (
  "lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod " +
  "tempor incididunt ut labore et dolore magna aliqua enim ad minim veniam " +
  "quis nostrud exercitation ullamco laboris nisi aliquip ex ea commodo " +
  "consequat duis aute irure in reprehenderit voluptate velit esse cillum eu " +
  "fugiat nulla pariatur excepteur sint occaecat cupidatat non proident sunt " +
  "culpa qui officia deserunt mollit anim id est laborum vitae lacus nulla " +
  "facilisis cursus tincidunt viverra maecenas accumsan lobortis fermentum " +
  "posuere curabitur praesent sagittis interdum malesuada fames ante primis " +
  "faucibus orci luctus ultrices cubilia curae morbi leo risus varius " +
  "blandit turpis tristique egestas purus nunc vel volutpat dui ornare arcu " +
  "odio sem pharetra diam nisl suscipit urna porttitor rhoncus elementum " +
  "fringilla ullamcorper pellentesque gravida sociis natoque penatibus " +
  "magnis parturient montes nascetur ridiculus mus"
).split(" ");

const BASE_BANK: LoremWordBank = { words: BASE_WORDS };

export function getLoremLanguage(code: string): LoremLanguage {
  return (
    LOREM_LANGUAGES.find((language) => language.code === code) ??
    LOREM_LANGUAGES[0]
  );
}

const bankCache = new Map<string, Promise<LoremWordBank>>();

/**
 * Resolve the word list for a language. The base language is already in the
 * bundle; all others are fetched on demand from `public/lorem/<code>.json`
 * (relative to the document so file:// / Electron loads work too) and cached.
 */
export function loadLoremBank(code: string): Promise<LoremWordBank> {
  const language = getLoremLanguage(code);
  if (language.code === "en") return Promise.resolve(BASE_BANK);

  let pending = bankCache.get(language.code);
  if (!pending) {
    pending = fetch(`public/lorem/${language.code}.json`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((data: { words?: unknown }) => {
        const words = Array.isArray(data?.words)
          ? data.words.filter(
              (word): word is string =>
                typeof word === "string" && word.length > 0
            )
          : [];
        if (words.length === 0) throw new Error("empty word list");
        return { words };
      })
      .catch((error) => {
        // eslint-disable-next-line no-console
        console.warn(
          `[lorem] could not load "${language.code}", falling back to en:`,
          error
        );
        return BASE_BANK;
      });
    bankCache.set(language.code, pending);
  }
  return pending;
}

/** Display width of a string in terminal cells. */
function measure(text: string): number {
  let width = 0;
  for (const glyph of graphemes(text)) width += cellWidth(glyph);
  return width;
}

/** Cut a string so its display width fits `width` cells. */
function truncateToWidth(text: string, width: number): string {
  let result = "";
  let used = 0;
  for (const glyph of graphemes(text)) {
    const glyphWidth = cellWidth(glyph);
    if (used + glyphWidth > width) break;
    result += glyph;
    used += glyphWidth;
  }
  return result;
}

/**
 * Generate `height` lines of lorem ipsum text, each wrapped to `width` cells
 * and space-padded to the full width so it fills the dragged rectangle.
 */
export function generateLoremLines(
  language: LoremLanguage,
  bank: LoremWordBank,
  width: number,
  height: number,
  random: () => number = Math.random
): string[] {
  const lines: string[] = [];
  if (width < 1 || height < 1) return lines;

  const words = bank.words.length > 0 ? bank.words : BASE_WORDS;
  let line = "";
  let lineWidth = 0;
  let pending: string | null = null;

  let sentenceWords = 0;
  let sentenceLength = 0;
  let capitalizeNext = true;

  const nextToken = () => {
    let word = words[Math.floor(random() * words.length)];
    if (language.capitalize && capitalizeNext) {
      word = word.charAt(0).toUpperCase() + word.slice(1);
    }
    capitalizeNext = false;
    sentenceWords++;
    if (sentenceLength === 0) {
      sentenceLength = 3 + Math.floor(random() * 6);
    }
    if (sentenceWords >= sentenceLength) {
      word += language.period;
      sentenceWords = 0;
      sentenceLength = 0;
      capitalizeNext = true;
    } else if (random() < 0.15) {
      word += language.comma;
    }
    return word;
  };

  while (lines.length < height) {
    const token = pending ?? nextToken();
    pending = null;
    const prefix = line.length > 0 && !language.compact ? " " : "";
    const tokenWidth = measure(prefix + token);

    if (lineWidth > 0 && lineWidth + tokenWidth > width) {
      // Wrap: finish this line and retry the word on the next one.
      lines.push(line + " ".repeat(Math.max(0, width - lineWidth)));
      line = "";
      lineWidth = 0;
      pending = token;
      continue;
    }

    let placed = token;
    let placedPrefix = prefix;
    let placedWidth = tokenWidth;
    if (lineWidth === 0 && placedWidth > width) {
      // A single word is wider than the region: cut it to fit.
      placed = truncateToWidth(token, width);
      placedWidth = measure(placed);
      placedPrefix = "";
      if (placedWidth === 0) {
        // Not even one glyph fits (e.g. a wide glyph in a one-cell column).
        while (lines.length < height) lines.push(" ".repeat(width));
        break;
      }
    }

    line += placedPrefix + placed;
    lineWidth += placedWidth;
  }

  return lines;
}
