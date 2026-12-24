import {
  ARROWS,
  ArmWeight,
  BoxStyleId,
  getBoxStyle,
  STYLE_WEIGHT,
} from "#asciiflow/client/box_style";
import { Direction } from "#asciiflow/client/direction";

/**
 * Box-drawing glyph registry.
 *
 * A cell connects to its neighbours with one stroke weight per side (light,
 * heavy or double). Most glyphs use the same weight on every side, but Unicode
 * also ships mixed glyphs (e.g. ╫ = double vertical + light horizontal, ╞ =
 * light vertical + double right, ┳ = heavy down + light horizontal), so a
 * double border crossed or joined by a single line gets the right connector
 * instead of falling back to a single-style junction.
 *
 * Every glyph is described by a 4-character signature in the order
 * up, down, left, right: `l` light, `h` heavy, `d` double, `.` no arm.
 */

type ArmMap = Map<Direction, ArmWeight>;

const ORDER = [
  Direction.UP,
  Direction.DOWN,
  Direction.LEFT,
  Direction.RIGHT,
];

const WEIGHT_CHAR: Record<ArmWeight, string> = {
  light: "l",
  heavy: "h",
  double: "d",
};
const CHAR_WEIGHT: Record<string, ArmWeight> = {
  l: "light",
  h: "heavy",
  d: "double",
};

function parseSignature(signature: string): ArmMap {
  const arms: ArmMap = new Map();
  ORDER.forEach((direction, i) => {
    const weight = CHAR_WEIGHT[signature[i]];
    if (weight) arms.set(direction, weight);
  });
  return arms;
}

function signatureOf(arms: ArmMap): string {
  return ORDER.map((direction) => {
    const weight = arms.get(direction);
    return weight ? WEIGHT_CHAR[weight] : ".";
  }).join("");
}

interface IGlyphInfo {
  arms: ArmMap;
  /** Set for arrow heads: the direction the line attaches from. */
  arrow?: Direction;
  /** Set for rounded corners (╭ ╮ ╯ ╰). */
  rounded?: boolean;
  /** Set for dashed lines (┄ ┅ ┆ ┇ ┈ ┉ ┊ ┋): the style that draws them. */
  dashedStyle?: BoxStyleId;
}

const GLYPH_INFO = new Map<string, IGlyphInfo>();
/** Signature → the canonical (non-rounded) glyph with those arms. */
const GLYPH_BY_ARMS = new Map<string, string>();
/** Signature → the rounded corner glyph with those arms. */
const ROUNDED_BY_ARMS = new Map<string, string>();

// [glyph, signature]. Order: up, down, left, right.
const GLYPHS: Array<[string, string]> = [
  // ─── light (single) ──────────────────────────────────────────────────────
  ["─", "..ll"],
  ["│", "ll.."],
  ["┌", ".l.l"],
  ["┐", ".ll."],
  ["└", "l..l"],
  ["┘", "l.l."],
  ["├", "ll.l"],
  ["┤", "lll."],
  ["┬", ".lll"],
  ["┴", "l.ll"],
  ["┼", "llll"],

  // ─── heavy ───────────────────────────────────────────────────────────────
  ["━", "..hh"],
  ["┃", "hh.."],
  ["┏", ".h.h"],
  ["┓", ".hh."],
  ["┗", "h..h"],
  ["┛", "h.h."],
  ["┣", "hh.h"],
  ["┫", "hhh."],
  ["┳", ".hhh"],
  ["┻", "h.hh"],
  ["╋", "hhhh"],

  // ─── double ──────────────────────────────────────────────────────────────
  ["═", "..dd"],
  ["║", "dd.."],
  ["╔", ".d.d"],
  ["╗", ".dd."],
  ["╚", "d..d"],
  ["╝", "d.d."],
  ["╠", "dd.d"],
  ["╣", "ddd."],
  ["╦", ".ddd"],
  ["╩", "d.dd"],
  ["╬", "dddd"],

  // ─── light + heavy corners ───────────────────────────────────────────────
  ["┍", ".l.h"],
  ["┎", ".h.l"],
  ["┑", ".lh."],
  ["┒", ".hl."],
  ["┕", "l..h"],
  ["┖", "h..l"],
  ["┙", "l.h."],
  ["┚", "h.l."],

  // ─── light + heavy T junctions ───────────────────────────────────────────
  ["┝", "ll.h"],
  ["┞", "hl.l"],
  ["┟", "lh.l"],
  ["┠", "hh.l"],
  ["┡", "hl.h"],
  ["┢", "lh.h"],
  ["┥", "llh."],
  ["┦", "hll."],
  ["┧", "lhl."],
  ["┨", "hhl."],
  ["┩", "hlh."],
  ["┪", "lhh."],
  ["┭", ".lhl"],
  ["┮", ".llh"],
  ["┯", ".lhh"],
  ["┰", ".hll"],
  ["┱", ".hhl"],
  ["┲", ".hlh"],
  ["┵", "l.hl"],
  ["┶", "l.lh"],
  ["┷", "l.hh"],
  ["┸", "h.ll"],
  ["┹", "h.hl"],
  ["┺", "h.lh"],

  // ─── light + heavy crossings ─────────────────────────────────────────────
  ["┽", "llhl"],
  ["┾", "lllh"],
  ["┿", "llhh"],
  ["╀", "hlll"],
  ["╁", "lhll"],
  ["╂", "hhll"],
  ["╃", "hlhl"],
  ["╄", "hllh"],
  ["╅", "lhhl"],
  ["╆", "lhlh"],
  ["╇", "hlhh"],
  ["╈", "lhhh"],
  ["╉", "hhhl"],
  ["╊", "hhlh"],

  // ─── light + double corners ──────────────────────────────────────────────
  ["╒", ".l.d"],
  ["╓", ".d.l"],
  ["╕", ".ld."],
  ["╖", ".dl."],
  ["╘", "l..d"],
  ["╙", "d..l"],
  ["╛", "l.d."],
  ["╜", "d.l."],

  // ─── light + double T junctions ──────────────────────────────────────────
  ["╞", "ll.d"],
  ["╟", "dd.l"],
  ["╡", "lld."],
  ["╢", "ddl."],
  ["╤", ".ldd"],
  ["╥", ".dll"],
  ["╧", "l.dd"],
  ["╨", "d.ll"],

  // ─── light + double crossings ────────────────────────────────────────────
  ["╪", "lldd"],
  ["╫", "ddll"],
];

// Rounded corners share the light-corner arm sets with ┌ ┐ └ ┘.
const ROUNDED_CORNERS: Array<[string, string]> = [
  ["╭", ".l.l"],
  ["╮", ".ll."],
  ["╰", "l..l"],
  ["╯", "l.l."],
];

// Dashed lines: two dash patterns (triple / quadruple) in two weights. They
// share the straight-line arm sets of ─ ━ │ ┃, so they snap and connect like
// solid lines of the same weight; they are not registered as the canonical
// glyph for those arms (junctions are always solid — Unicode has no dashed
// corners or junctions).
const DASHED_LINES: Array<[string, string, BoxStyleId]> = [
  ["┄", "..ll", "triple-dash"],
  ["┆", "ll..", "triple-dash"],
  ["┅", "..hh", "triple-dash-heavy"],
  ["┇", "hh..", "triple-dash-heavy"],
  ["┈", "..ll", "quad-dash"],
  ["┊", "ll..", "quad-dash"],
  ["┉", "..hh", "quad-dash-heavy"],
  ["┋", "hh..", "quad-dash-heavy"],
];

for (const [glyph, signature] of GLYPHS) {
  const arms = parseSignature(signature);
  GLYPH_INFO.set(glyph, { arms });
  GLYPH_BY_ARMS.set(signatureOf(arms), glyph);
}
for (const [glyph, signature] of ROUNDED_CORNERS) {
  const arms = parseSignature(signature);
  GLYPH_INFO.set(glyph, { arms, rounded: true });
  ROUNDED_BY_ARMS.set(signatureOf(arms), glyph);
}
for (const [glyph, signature, style] of DASHED_LINES) {
  GLYPH_INFO.set(glyph, { arms: parseSignature(signature), dashedStyle: style });
}

// Arrows are shared by every style and point away from the line behind them:
// the stored direction is where the line attaches.
const ARROW_DIRECTIONS: Array<[string, Direction]> = [
  [ARROWS.arrowLeft, Direction.RIGHT],
  [ARROWS.arrowRight, Direction.LEFT],
  [ARROWS.arrowUp, Direction.DOWN],
  [ARROWS.arrowDown, Direction.UP],
];
for (const [glyph, direction] of ARROW_DIRECTIONS) {
  GLYPH_INFO.set(glyph, {
    arms: new Map([[direction, "light"]]),
    arrow: direction,
  });
}

export const BOX_DRAWING_VALUES = new Set(GLYPH_INFO.keys());

/** Every box-drawing glyph except the arrow heads. */
export const BOX_GLYPH_VALUES = new Set(
  [...GLYPH_INFO.entries()]
    .filter(([, info]) => !info.arrow)
    .map(([glyph]) => glyph)
);

const ARROW_VALUES = new Set(ARROW_DIRECTIONS.map(([glyph]) => glyph));

function defaultWeight(info: IGlyphInfo): ArmWeight {
  const weights = new Set(info.arms.values());
  if (weights.size === 1) {
    return [...weights][0];
  }
  return "light";
}

/** Strongest weight present on a glyph (double > heavy > light). */
function dominantWeight(arms: ArmMap): ArmWeight {
  const weights = new Set(arms.values());
  if (weights.has("double")) return "double";
  if (weights.has("heavy")) return "heavy";
  return "light";
}

function styleFromWeights(arms: ArmMap): BoxStyleId {
  const weight = dominantWeight(arms);
  return weight === "double"
    ? "double"
    : weight === "heavy"
    ? "heavy"
    : "unicode";
}

/** The style of a box-drawing glyph, or null for anything else. */
export function styleOf(value: string): BoxStyleId | null {
  const info = GLYPH_INFO.get(value);
  if (!info) return null;
  if (info.dashedStyle) return info.dashedStyle;
  if (info.rounded) return "rounded";
  if (info.arrow) return "unicode";
  return styleFromWeights(info.arms);
}

/**
 * The stroke weight of a glyph's arm in `direction`, or null when the glyph
 * has no arm there. Used for drawing corners and lines in the style of the
 * glyph next to them.
 */
export function armWeight(
  value: string,
  direction: Direction
): ArmWeight | null {
  return GLYPH_INFO.get(value)?.arms.get(direction) ?? null;
}

export function connectsDown(value: string): boolean {
  return !!GLYPH_INFO.get(value)?.arms.has(Direction.DOWN);
}

export function connectsUp(value: string): boolean {
  return !!GLYPH_INFO.get(value)?.arms.has(Direction.UP);
}

export function connectsLeft(value: string): boolean {
  return !!GLYPH_INFO.get(value)?.arms.has(Direction.LEFT);
}

export function connectsRight(value: string): boolean {
  return !!GLYPH_INFO.get(value)?.arms.has(Direction.RIGHT);
}

export function isBoxDrawing(value: string): boolean {
  return GLYPH_INFO.has(value);
}

export function isArrow(value: string): boolean {
  return ARROW_VALUES.has(value);
}

export function connects(value: string, direction: Direction): boolean {
  return !!GLYPH_INFO.get(value)?.arms.has(direction);
}

export function connectable(value: string, direction: Direction): boolean {
  const info = GLYPH_INFO.get(value);
  if (!info) return false;
  if (info.arrow) return info.arms.has(direction);
  return true;
}

export function connections(value: string): Set<Direction> {
  const arms = GLYPH_INFO.get(value)?.arms;
  return arms ? new Set(arms.keys()) : new Set();
}

/** A plain horizontal line glyph (any style). */
export function isHorizontalLine(value: string): boolean {
  const info = GLYPH_INFO.get(value);
  return (
    !!info &&
    !info.arrow &&
    info.arms.size === 2 &&
    info.arms.has(Direction.LEFT) &&
    info.arms.has(Direction.RIGHT)
  );
}

/** A plain vertical line glyph (any style). */
export function isVerticalLine(value: string): boolean {
  const info = GLYPH_INFO.get(value);
  return (
    !!info &&
    !info.arrow &&
    info.arms.size === 2 &&
    info.arms.has(Direction.UP) &&
    info.arms.has(Direction.DOWN)
  );
}

export function isStraightLine(value: string): boolean {
  return isHorizontalLine(value) || isVerticalLine(value);
}

/** A straight line glyph running along `direction` (any style). */
export function isStraightAlong(value: string, direction: Direction): boolean {
  return direction === Direction.LEFT || direction === Direction.RIGHT
    ? isHorizontalLine(value)
    : isVerticalLine(value);
}

/** A corner glyph: connects one horizontal and one vertical direction (any style). */
export function isCornerGlyph(value: string): boolean {
  const info = GLYPH_INFO.get(value);
  if (!info || info.arrow || info.arms.size !== 2) return false;
  const horizontal =
    info.arms.has(Direction.LEFT) || info.arms.has(Direction.RIGHT);
  const vertical =
    info.arms.has(Direction.UP) || info.arms.has(Direction.DOWN);
  return horizontal && vertical;
}

const LINE_BY_WEIGHT: Record<ArmWeight, [string, string]> = {
  light: ["─", "│"],
  heavy: ["━", "┃"],
  double: ["═", "║"],
};

/** The straight line glyph of `weight` for the given orientation. */
export function lineGlyphForWeight(
  weight: ArmWeight,
  horizontal: boolean
): string {
  return LINE_BY_WEIGHT[weight][horizontal ? 0 : 1];
}

/** The straight line glyph of `style` for the given orientation. */
export function lineGlyph(style: BoxStyleId, horizontal: boolean): string {
  const chars = getBoxStyle(style).chars;
  return horizontal ? chars.lineHorizontal : chars.lineVertical;
}

/** The corner glyph of `style` connecting a horizontal and a vertical direction. */
export function cornerGlyph(
  style: BoxStyleId,
  horizontal: Direction,
  vertical: Direction
): string {
  const chars = getBoxStyle(style).chars;
  if (horizontal === Direction.LEFT) {
    return vertical === Direction.UP
      ? chars.cornerBottomRight
      : chars.cornerTopRight;
  }
  return vertical === Direction.UP
    ? chars.cornerBottomLeft
    : chars.cornerTopLeft;
}

function glyphForArms(arms: ArmMap, preferRounded = false): string | null {
  if (arms.size < 2) return null;
  const signature = signatureOf(arms);
  if (preferRounded) {
    const rounded = ROUNDED_BY_ARMS.get(signature);
    if (rounded) return rounded;
  }
  return GLYPH_BY_ARMS.get(signature) ?? null;
}

/**
 * Normalise a glyph to connect exactly `dirs`, keeping the weight each arm
 * already had (new arms take the glyph's default weight). Returns null when
 * there is no clean glyph. The glyph is returned unchanged when its arms
 * already match, which keeps rounded corners as they are.
 */
export function normalizeGlyph(value: string, dirs: Direction[]): string | null {
  const info = GLYPH_INFO.get(value);
  if (!info || info.arrow || dirs.length < 2) return null;
  if (dirs.length === info.arms.size && dirs.every((d) => info.arms.has(d))) {
    return value;
  }
  const fallback = defaultWeight(info);
  const arms: ArmMap = new Map();
  for (const direction of dirs) {
    arms.set(direction, info.arms.get(direction) ?? fallback);
  }
  return glyphForArms(arms);
}

/** The uniform-weight glyph connecting exactly `dirs` in `style`. */
export function connectionGlyph(
  dirs: Direction[],
  style: BoxStyleId = "unicode"
): string | null {
  if (dirs.length < 2) return null;
  const weight = STYLE_WEIGHT[style] ?? "light";
  const arms: ArmMap = new Map();
  for (const direction of dirs) {
    arms.set(direction, weight);
  }
  return glyphForArms(arms);
}

export function connect(
  value: string,
  direction: Direction | Direction[],
  weight?: ArmWeight
): string {
  if (Array.isArray(direction)) {
    return direction.reduce(
      (value, direction) => connect(value, direction, weight),
      value
    );
  }
  if (connects(value, direction)) {
    return value;
  }
  const info = GLYPH_INFO.get(value);
  if (!info || info.arrow || !connectable(value, direction)) {
    throw new Error(`Can't connect ${value} in direction ${direction}`);
  }
  const arms: ArmMap = new Map(info.arms);
  arms.set(direction, weight ?? defaultWeight(info));
  let glyph = glyphForArms(arms);
  if (!glyph) {
    // Unicode has no glyph for every weight mix (e.g. double + heavy): fall
    // back to a junction in the glyph's own dominant weight.
    const uniform: ArmMap = new Map();
    const fallback = dominantWeight(info.arms);
    for (const d of arms.keys()) uniform.set(d, fallback);
    glyph = glyphForArms(uniform);
  }
  if (!glyph) {
    throw new Error(`Can't connect ${value} in direction ${direction}`);
  }
  return glyph;
}

export function disconnect(
  value: string,
  direction: Direction | Direction[]
): string {
  if (Array.isArray(direction)) {
    return direction.reduce(
      (value, direction) => disconnect(value, direction),
      value
    );
  }
  if (!connects(value, direction)) {
    return value;
  }
  const info = GLYPH_INFO.get(value);
  if (!info || info.arrow) return value;
  const arms: ArmMap = new Map(info.arms);
  arms.delete(direction);
  // There are a few cases where we just can't do this, and that has to be OK.
  if (arms.size < 2) return value;
  return glyphForArms(arms) ?? value;
}

/** The ASCII stand-in for a box-drawing glyph (for "basic" export). */
export function asciiGlyph(value: string): string | null {
  const info = GLYPH_INFO.get(value);
  if (!info) return null;
  if (info.arrow) {
    // The arrow glyph points the opposite way from its connection arm.
    switch (info.arrow) {
      case Direction.RIGHT:
        return "<";
      case Direction.LEFT:
        return ">";
      case Direction.DOWN:
        return "^";
      case Direction.UP:
        return "v";
    }
  }
  if (isHorizontalLine(value)) return "-";
  if (isVerticalLine(value)) return "|";
  return "+";
}
