import { Direction } from "#asciiflow/client/direction";

/**
 * Box-drawing character styles.
 *
 * Every style defines the same roles (corners, straight lines, junctions) with
 * different glyphs. Drawing tools create new glyphs in the style picked in the
 * toolbar; existing glyphs keep their own style when lines connect to them.
 */

export interface ICharacterSet {
  cornerTopLeft: string;
  cornerTopRight: string;
  cornerBottomRight: string;
  cornerBottomLeft: string;
  arrowLeft: string;
  arrowRight: string;
  arrowUp: string;
  arrowDown: string;
  lineVertical: string;
  lineHorizontal: string;
  junctionDown: string;
  junctionUp: string;
  junctionLeft: string;
  junctionRight: string;
  junctionAll: string;
}

/** Arrows are shared by every box-drawing style. */
export const ARROWS = {
  arrowLeft: "◄",
  arrowRight: "►",
  arrowUp: "▲",
  arrowDown: "▼",
};

export const UNICODE: ICharacterSet = {
  cornerTopLeft: "┌",
  cornerTopRight: "┐",
  cornerBottomRight: "┘",
  cornerBottomLeft: "└",
  ...ARROWS,
  lineVertical: "│",
  lineHorizontal: "─",
  junctionDown: "┬",
  junctionUp: "┴",
  junctionLeft: "┤",
  junctionRight: "├",
  junctionAll: "┼",
};

export const ASCII: ICharacterSet = {
  cornerTopLeft: "+",
  cornerTopRight: "+",
  cornerBottomRight: "+",
  cornerBottomLeft: "+",
  arrowLeft: "<",
  arrowRight: ">",
  arrowUp: "^",
  arrowDown: "v",
  lineVertical: "|",
  lineHorizontal: "-",
  junctionDown: "+",
  junctionUp: "+",
  junctionLeft: "+",
  junctionRight: "+",
  junctionAll: "+",
};

export type BoxStyleId =
  | "unicode"
  | "rounded"
  | "double"
  | "heavy"
  | "triple-dash"
  | "triple-dash-heavy"
  | "quad-dash"
  | "quad-dash-heavy";

/**
 * Stroke weight of a single box-drawing arm. Mixed glyphs (e.g. ╫, ╞, ┳)
 * combine arms of different weights, so a cell tracks its weight per side.
 */
export type ArmWeight = "light" | "heavy" | "double";

export const STYLE_WEIGHT: Record<BoxStyleId, ArmWeight> = {
  unicode: "light",
  rounded: "light",
  double: "double",
  heavy: "heavy",
  "triple-dash": "light",
  "triple-dash-heavy": "heavy",
  "quad-dash": "light",
  "quad-dash-heavy": "heavy",
};

/** Heavy-line glyphs: reused by the heavy style and the heavy dashed styles. */
const HEAVY: ICharacterSet = {
  ...UNICODE,
  cornerTopLeft: "┏",
  cornerTopRight: "┓",
  cornerBottomRight: "┛",
  cornerBottomLeft: "┗",
  lineVertical: "┃",
  lineHorizontal: "━",
  junctionDown: "┳",
  junctionUp: "┻",
  junctionLeft: "┫",
  junctionRight: "┣",
  junctionAll: "╋",
};

export interface BoxStyle {
  id: BoxStyleId;
  label: string;
  /** True for the dashed variants (shown as their own group in the picker). */
  dashed?: boolean;
  /** The glyphs used when this style creates new cells. */
  chars: ICharacterSet;
}

export const BOX_STYLES: BoxStyle[] = [
  { id: "unicode", label: "single", chars: UNICODE },
  {
    id: "rounded",
    label: "rounded",
    chars: {
      ...UNICODE,
      cornerTopLeft: "╭",
      cornerTopRight: "╮",
      cornerBottomRight: "╯",
      cornerBottomLeft: "╰",
    },
  },
  {
    id: "double",
    label: "double",
    chars: {
      ...UNICODE,
      cornerTopLeft: "╔",
      cornerTopRight: "╗",
      cornerBottomRight: "╝",
      cornerBottomLeft: "╚",
      lineVertical: "║",
      lineHorizontal: "═",
      junctionDown: "╦",
      junctionUp: "╩",
      junctionLeft: "╣",
      junctionRight: "╠",
      junctionAll: "╬",
    },
  },
  {
    id: "heavy",
    label: "heavy",
    chars: HEAVY,
  },
  {
    id: "triple-dash",
    label: "triple",
    dashed: true,
    chars: { ...UNICODE, lineHorizontal: "┄", lineVertical: "┆" },
  },
  {
    id: "triple-dash-heavy",
    label: "triple heavy",
    dashed: true,
    chars: { ...HEAVY, lineHorizontal: "┅", lineVertical: "┇" },
  },
  {
    id: "quad-dash",
    label: "quad",
    dashed: true,
    chars: { ...UNICODE, lineHorizontal: "┈", lineVertical: "┊" },
  },
  {
    id: "quad-dash-heavy",
    label: "quad heavy",
    dashed: true,
    chars: { ...HEAVY, lineHorizontal: "┉", lineVertical: "┋" },
  },
];

export function getBoxStyle(id: string | null | undefined): BoxStyle {
  return BOX_STYLES.find((style) => style.id === id) ?? BOX_STYLES[0];
}

/** Box roles (everything but the arrows) and the directions they connect. */
export const BOX_ROLES: Array<{
  key: keyof ICharacterSet;
  directions: Direction[];
}> = [
  { key: "cornerTopLeft", directions: [Direction.DOWN, Direction.RIGHT] },
  { key: "cornerTopRight", directions: [Direction.DOWN, Direction.LEFT] },
  { key: "cornerBottomRight", directions: [Direction.UP, Direction.LEFT] },
  { key: "cornerBottomLeft", directions: [Direction.UP, Direction.RIGHT] },
  { key: "lineHorizontal", directions: [Direction.LEFT, Direction.RIGHT] },
  { key: "lineVertical", directions: [Direction.UP, Direction.DOWN] },
  {
    key: "junctionDown",
    directions: [Direction.DOWN, Direction.LEFT, Direction.RIGHT],
  },
  {
    key: "junctionUp",
    directions: [Direction.UP, Direction.LEFT, Direction.RIGHT],
  },
  {
    key: "junctionLeft",
    directions: [Direction.UP, Direction.DOWN, Direction.LEFT],
  },
  {
    key: "junctionRight",
    directions: [Direction.UP, Direction.DOWN, Direction.RIGHT],
  },
  {
    key: "junctionAll",
    directions: [
      Direction.UP,
      Direction.DOWN,
      Direction.LEFT,
      Direction.RIGHT,
    ],
  },
];

/** The canonical direction-set key used by connection lookups. */
export function directionKey(directions: Direction[]): string {
  return [Direction.UP, Direction.DOWN, Direction.LEFT, Direction.RIGHT]
    .map((d) => (directions.indexOf(d) >= 0 ? "1" : "0"))
    .join("");
}
