/**
 * Text templates for the text tool's "template" mode.
 *
 * A template is a rectangular block of equal-width rows: it is stamped into the
 * canvas cell grid with `writeText`, so every row of a template must measure
 * the same number of cells (the spec guards this).
 */

import { cellWidth, graphemes } from "#asciiflow/client/width";

export type TemplateGroupId = "form" | "layout" | "data";

/** How a template block can be stretched horizontally before it is committed. */
export interface TemplateResize {
  /** Shortest width (in cells) the block can be dragged down to. */
  minWidth: number;
  /**
   * Column whose glyph repeats when the block is widened: inserting a copy of
   * that glyph at the column keeps every row aligned. One column per row, or a
   * single column for every row. Not used by bar templates (see `bar`).
   */
  columns?: number | number[];
}

/**
 * A bar (progress bar) is resized by its ratio, not by repeating a glyph: the
 * filled part and the empty part are both recomputed so the fill stays true to
 * the ratio the label shows.
 */
export interface TemplateBar {
  fill: string;
  empty: string;
  /** Filled fraction of the bar, 0..1. */
  ratio: number;
  /** Text after the closing bracket (e.g. " 50%"). */
  suffix?: string;
}

/** One fill of the track: a single line, a double line, or a half shade. */
export interface TemplateScrollbarStyle {
  id: string;
  label: string;
  track: string;
  thumb: string;
}

/** A horizontal or vertical scrollbar with a draggable thumb. */
export interface TemplateScrollbar {
  orientation: "horizontal" | "vertical";
  track: string;
  thumb: string;
  /** Glyph at the start / end of the track (◄ ► or ▲ ▼). */
  start: string;
  end: string;
  /** Thumb position along the free track, 0..1. */
  position: number;
  /** Thumb length as a fraction of the track, 0..1. */
  length: number;
  /** Fill variants; the first one matches `track` / `thumb` / `text`. */
  styles: TemplateScrollbarStyle[];
}

const SCROLLBAR_STYLES_H: TemplateScrollbarStyle[] = [
  { id: "single", label: "single", track: "\u2500", thumb: "\u2588" },
  { id: "double", label: "double", track: "\u2550", thumb: "\u2588" },
  { id: "shade", label: "shade", track: "\u2591", thumb: "\u2588" },
];

const SCROLLBAR_STYLES_V: TemplateScrollbarStyle[] = [
  { id: "single", label: "single", track: "\u2502", thumb: "\u2588" },
  { id: "double", label: "double", track: "\u2551", thumb: "\u2588" },
  { id: "shade", label: "shade", track: "\u2591", thumb: "\u2588" },
];

/** A bullet list whose items are editable and whose row count can be dragged. */
export interface TemplateList {
  bullet: string;
  /** Rows the list starts with. */
  initial: number;
  /** Prefix of a generated item's text ("item "). */
  prefix: string;
}

/** A slider: a track with one knob that a drag moves along it. */
export interface TemplateSlider {
  track: string;
  knob: string;
  /** Where the knob starts, 0..1 along the track. */
  ratio: number;
}

/**
 * An editable text region inside a block (a label, or a placeholder run that is
 * filled with `_` until the user types).
 */
export interface TemplateField {
  /** Row of the region inside the block. */
  row: number;
  /** First column of the region. Ignored when `after` is set. */
  start?: number;
  /** Start right after this field ends, plus `gap` cells. */
  after?: number;
  /** Cells between field `after` and this region. */
  gap?: number;
  /** Region length in cells. Ignored when `tail` or `grow` is set. */
  length: number;
  /**
   * When set, the region runs to the row's last `tail` glyphs (counted in
   * glyphs, so a two-cell glyph in the tail keeps its width).
   */
  tail?: number;
  /**
   * When set, typing past `length` makes the region grow and push the rest of
   * the row right, until only `minTail` cells are left after it.
   */
  grow?: boolean;
  /** Cells that must stay after a growing region. */
  minTail?: number;
  /**
   * When set, the region (and the whole block) grows to the right into the
   * blank cells after it, up to the width the caller allows through `maxWidth`.
   */
  extend?: boolean;
  /** When set, the block width follows the region's text (a self-sizing field). */
  fit?: boolean;
  /** Glyph the region is padded with after the text ends. */
  fill: string;
  /** Text the region starts with (empty for placeholders). */
  initial?: string;
}

/** Clickable ▲ / ▼ cells that step a numeric field. */
export interface TemplateStepper {
  /** Index of the field the stepper changes. */
  field: number;
  up: string;
  down: string;
  step: number;
}

export interface FieldBound {
  start: number;
  length: number;
}

/** The first `length` glyphs of a string (glyphs, not UTF-16 units). */
export function clipGlyphs(value: string, length: number): string {
  return glyphsOf(value).slice(0, Math.max(0, length)).join("");
}

/** The first glyphs of a string that fit inside `cells` cells. */
export function clipCells(value: string, cells: number): string {
  const out: string[] = [];
  let used = 0;
  for (const glyph of glyphsOf(value)) {
    const width = cellWidth(glyph);
    if (used + width > cells) break;
    out.push(glyph);
    used += width;
  }
  return out.join("");
}

/** Glyph count of a string. */
export function glyphCount(value: string): number {
  return glyphsOf(value).length;
}

/** Cell width of a glyph list. */
function cellsOf(glyphs: string[]): number {
  return glyphs.reduce((sum, glyph) => sum + cellWidth(glyph), 0);
}

/** The glyphs of a row that lie in the given cell range. */
function sliceCells(glyphs: string[], from: number, to: number): string[] {
  const out: string[] = [];
  let cell = 0;
  for (const glyph of glyphs) {
    if (cell >= from && cell < to) out.push(glyph);
    cell += cellWidth(glyph);
  }
  return out;
}

/**
 * Where each editable region sits at a block width. Regions with `after` follow
 * the region they name, so a growing label shifts the placeholder after it.
 */
export function fieldBounds(
  template: TextTemplate,
  width: number,
  values?: string[],
  maxWidth: number = width
): FieldBound[] {
  const bounds: FieldBound[] = [];
  (template.fields ?? []).forEach((field, index) => {
    const previous = field.after !== undefined ? bounds[field.after] : undefined;
    const start =
      previous !== undefined
        ? previous.start + previous.length + (field.gap ?? 0)
        : field.start ?? 0;
    const value = values?.[index] ?? field.initial ?? "";
    const cells = cellsOf(glyphsOf(value));
    let length: number;
    if (field.extend) {
      const limit = Math.max(width, maxWidth);
      length = Math.min(
        Math.max(cells, field.length),
        Math.max(field.length, limit - start)
      );
    } else if (field.fit) {
      length = Math.max(field.length, cells);
    } else if (field.grow) {
      const max = Math.max(field.length, width - start - (field.minTail ?? 0));
      length = Math.min(Math.max(cells, field.length), max);
    } else if (field.tail !== undefined) {
      const row = glyphsOf(template.text.split("\n")[field.row] ?? "");
      const tailCells = cellsOf(row.slice(Math.max(0, row.length - field.tail)));
      length = Math.max(0, width - start - tailCells);
    } else {
      length = field.length;
    }
    bounds.push({ start, length });
  });
  return bounds;
}

/** The block text with its editable regions filled from `values`. */
export function applyFields(
  template: TextTemplate,
  text: string,
  values?: string[],
  maxWidth: number = blockWidth(text)
): string {
  if (!template.fields || template.fields.length === 0) return text;
  const rows = text.split("\n");
  const width = blockWidth(text);
  const limit = Math.max(width, maxWidth);
  // The layout `text` was drawn with, and the layout the values ask for.
  const before = fieldBounds(template, width);
  const after = fieldBounds(template, width, values, limit);
  const selfSizing = template.fields.some((field) => field.fit);
  for (const rowIndex of new Set(template.fields.map((f) => f.row))) {
    const original = glyphsOf(rows[rowIndex] ?? "");
    const parts: string[] = [];
    let cursor = 0;
    template.fields.forEach((field, index) => {
      if (field.row !== rowIndex) return;
      const old = before[index];
      const bound = after[index];
      parts.push(sliceCells(original, cursor, old.start).join(""));
      if (bound.length > 0) {
        const value = glyphsOf(
          clipCells(values?.[index] ?? field.initial ?? "", bound.length)
        );
        while (cellsOf(value) < bound.length) value.push(field.fill);
        parts.push(value.join(""));
      }
      cursor = old.start + old.length;
    });
    parts.push(sliceCells(original, cursor, Number.MAX_SAFE_INTEGER).join(""));
    const row = glyphsOf(parts.join(""));
    // A self-sizing block is as wide as its content: neither trimmed nor padded.
    if (!selfSizing) {
      while (row.length > 0 && cellsOf(row) > limit) row.pop();
      while (cellsOf(row) < width) row.push(" ");
    }
    rows[rowIndex] = row.join("");
  }
  return rows.join("\n");
}

export interface TextTemplate {
  id: string;
  label: string;
  group: TemplateGroupId;
  /** One-line sample shown next to the label in the dropdown. */
  preview: string;
  /** The block itself: rows joined with "\n", all the same cell width. */
  text: string;
  /** Present when the block's width can be dragged while it is pending. */
  resize?: TemplateResize;
  /** Present when the block is a bar rendered from a fill ratio. */
  bar?: TemplateBar;
  /** Present when the block is a slider whose knob a drag moves. */
  slider?: TemplateSlider;
  /** Present when the block has ▲ / ▼ cells that step a numeric field. */
  stepper?: TemplateStepper;
  /** Present when the block is a scrollbar with a draggable thumb. */
  scrollbar?: TemplateScrollbar;
  /** Present when the block is a bullet list of `rows` items. */
  list?: TemplateList;
  /**
   * Present when clicking inside the pending block switches it: the block texts
   * it cycles through. `text` is the first state.
   */
  states?: string[];
  /** Text regions that can be typed into while the block is pending. */
  fields?: TemplateField[];
}

export const TEMPLATE_GROUPS: Array<{ id: TemplateGroupId; label: string }> = [
  { id: "form", label: "form controls" },
  { id: "layout", label: "layout" },
  { id: "data", label: "data" },
];

const block = (...lines: string[]) => lines.join("\n");

export const TEMPLATES: TextTemplate[] = [
  // ------------------------------------------------------------------ form
  {
    id: "text_field",
    label: "text field",
    resize: { minWidth: 5, columns: 1 },
    fields: [{ row: 0, start: 1, length: 0, tail: 1, fill: "_" }],
    group: "form",
    preview: "[______________]",
    text: "[______________]",
  },
  {
    id: "text_field_label",
    label: "labelled text field",
    resize: { minWidth: 12, columns: 6 },
    fields: [
      {
        row: 0,
        start: 0,
        length: 4,
        fill: " ",
        initial: "name",
        grow: true,
        minTail: 4,
      },
      { row: 0, after: 0, gap: 2, length: 0, tail: 1, fill: "_" },
    ],
    group: "form",
    preview: "name [______]",
    text: "name [______________]",
  },
  {
    id: "dropdown",
    label: "dropdown",
    resize: { minWidth: 5, columns: 1 },
    fields: [{ row: 0, start: 1, length: 0, tail: 2, fill: "_" }],
    group: "form",
    preview: "[______\u25bc]",
    text: "[______________\u25bc]",
  },
  {
    id: "search",
    label: "search field",
    resize: { minWidth: 8, columns: 4 },
    fields: [{ row: 0, start: 4, length: 0, tail: 2, fill: "_" }],
    group: "form",
    preview: "[ ? ______ ]",
    text: "[ ? ______________ ]",
  },
  {
    id: "password",
    label: "password field",
    resize: { minWidth: 6, columns: 2 },
    group: "form",
    preview: "[ ****** ]",
    text: "[ ************** ]",
  },
  {
    id: "password_visible",
    label: "password field (visible)",
    resize: { minWidth: 8, columns: 2 },
    fields: [{ row: 0, start: 2, length: 0, tail: 3, fill: "_" }],
    group: "form",
    preview: "[ ______ \u{1F441}]",
    text: "[ ______________ \u{1F441}]",
  },
  {
    id: "date",
    label: "date picker",
    resize: { minWidth: 16, columns: 12 },
    group: "form",
    preview: "[ 2026-12-24 \u25bc ]",
    text: "[ 2026-12-24 \u25bc ]",
  },
  {
    id: "number",
    label: "number input",
    fields: [{ row: 0, start: 2, length: 1, fit: true, fill: " ", initial: "42" }],
    stepper: { field: 0, up: "\u25b2", down: "\u25bc", step: 1 },
    group: "form",
    preview: "[ 42 \u25b2\u25bc ]",
    text: "[ 42 \u25b2\u25bc ]",
  },
  {
    id: "number_buttons",
    label: "number input (- +)",
    fields: [{ row: 0, start: 3, length: 1, fit: true, fill: " ", initial: "42" }],
    stepper: { field: 0, up: "+", down: "-", step: 1 },
    group: "form",
    preview: "[- 42 +]",
    text: "[- 42 +]",
  },
  {
    id: "toggle",
    label: "toggle switch",
    group: "form",
    preview: "[●    ] on",
    text: "[\u25cf    ]  on",
    states: ["[\u25cf    ]  on", "[    \u25cf] off"],
  },
  {
    id: "toggle_rounded",
    label: "toggle switch (rounded)",
    group: "form",
    preview: "(●   ) on",
    text: "(\u25cf   )  on",
    states: ["(\u25cf   )  on", "(   \u25cf) off"],
  },
  {
    id: "checkbox",
    label: "checkbox",
    group: "form",
    preview: "[x] option",
    text: "[x] option",
    states: ["[x] option", "[ ] option"],
    fields: [
      { row: 0, start: 4, length: 6, fill: " ", initial: "option", extend: true },
    ],
  },
  {
    id: "radio",
    label: "radio button",
    group: "form",
    preview: "(*) option",
    text: "(*) option",
    states: ["(*) option", "( ) option"],
    fields: [
      { row: 0, start: 4, length: 6, fill: " ", initial: "option", extend: true },
    ],
  },
  {
    id: "slider",
    label: "slider",
    resize: { minWidth: 5, columns: 3 },
    slider: { track: "\u2500", knob: "\u25cf", ratio: 0.125 },
    group: "form",
    preview: "──●────────",
    text: "──\u25cf──────────────",
  },
  {
    id: "progress",
    label: "progress bar",
    resize: { minWidth: 16 },
    bar: { fill: "\u2588", empty: "\u2591", ratio: 0.5, suffix: " 50%" },
    group: "form",
    preview: "[███░░░] 50%",
    text: "[\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591] 50%",
  },
  {
    id: "progress_plain",
    label: "progress bar (no label)",
    resize: { minWidth: 12 },
    bar: { fill: "\u2588", empty: "\u2591", ratio: 0.5 },
    group: "form",
    preview: "[███░░░]",
    text: "[\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2588\u2591\u2591\u2591\u2591\u2591\u2591\u2591\u2591]",
  },
  {
    id: "button",
    label: "button",
    group: "form",
    preview: "[ submit ]",
    text: "[ submit ]",
    fields: [{ row: 0, start: 2, length: 6, fill: " ", initial: "submit" }],
  },

  // ---------------------------------------------------------------- layout
  {
    id: "card",
    label: "card",
    resize: { minWidth: 12, columns: 15 },
    group: "layout",
    preview: "┌─ title ─┐",
    text: block(
      "┌────────────────┐",
      "│ title          │",
      "├────────────────┤",
      "│                │",
      "│                │",
      "└────────────────┘"
    ),
  },
  {
    id: "card_rounded",
    label: "card (rounded)",
    resize: { minWidth: 12, columns: 15 },
    group: "layout",
    preview: "╭─ title ─╮",
    text: block(
      "╭────────────────╮",
      "│ title          │",
      "├────────────────┤",
      "│                │",
      "│                │",
      "╰────────────────╯"
    ),
  },
  {
    id: "dialog",
    label: "dialog",
    resize: { minWidth: 19, columns: 17 },
    group: "layout",
    preview: "┌─ dialog ─┐",
    text: block(
      "┌──────────────────┐",
      "│  dialog title    │",
      "├──────────────────┤",
      "│  message body    │",
      "│                  │",
      "├──────────────────┤",
      "│  [OK]  [Cancel]  │",
      "└──────────────────┘"
    ),
  },
  {
    id: "section",
    label: "section box",
    resize: { minWidth: 13, columns: 15 },
    group: "layout",
    preview: "┌─ section ─┐",
    text: block(
      "┌─ section ──────┐",
      "│                │",
      "│                │",
      "└────────────────┘"
    ),
  },
  {
    id: "scrollbar_h",
    label: "scrollbar (horizontal)",
    resize: { minWidth: 6, columns: 1 },
    scrollbar: {
      orientation: "horizontal",
      track: "\u2500",
      thumb: "\u2588",
      start: "\u25c4",
      end: "\u25ba",
      position: 0.25,
      length: 0.3333,
      styles: SCROLLBAR_STYLES_H,
    },
    group: "layout",
    preview: "\u25c4\u2500\u2500\u2588\u2588\u2588\u2588\u2500\u2500\u2500\u2500\u2500\u2500\u25ba",
    text: "\u25c4\u2500\u2500\u2588\u2588\u2588\u2588\u2500\u2500\u2500\u2500\u2500\u2500\u25ba",
  },
  {
    id: "scrollbar_v",
    label: "scrollbar (vertical)",
    scrollbar: {
      orientation: "vertical",
      track: "\u2502",
      thumb: "\u2588",
      start: "\u25b2",
      end: "\u25bc",
      position: 0.25,
      length: 0.3333,
      styles: SCROLLBAR_STYLES_V,
    },
    group: "layout",
    preview: "\u25b2\u2502\u2588\u2588\u25bc",
    text: block(
      "\u25b2",
      "\u2502",
      "\u2502",
      "\u2588",
      "\u2588",
      "\u2588",
      "\u2588",
      "\u2502",
      "\u2502",
      "\u2502",
      "\u2502",
      "\u2502",
      "\u2502",
      "\u25bc"
    ),
  },

  // ------------------------------------------------------------------ data
  {
    id: "list",
    label: "bullet list",
    list: { bullet: "\u2022", prefix: "item ", initial: 3 },
    group: "data",
    preview: "\u2022 item 1",
    text: block("\u2022 item 1", "\u2022 item 2", "\u2022 item 3"),
  },
  {
    id: "tree",
    label: "tree",
    group: "data",
    preview: "├─ branch a",
    text: block(
      "root        ",
      "├─ branch a ",
      "│  ├─ leaf 1",
      "│  └─ leaf 2",
      "└─ branch b "
    ),
  },
  {
    id: "pagination",
    label: "pagination",
    group: "data",
    preview: "‹ 1 2 3 ... 9 ›",
    text: "\u2039 1 2 3 ... 9 \u203a",
  },
];

export const DEFAULT_TEMPLATE_ID = TEMPLATES[0].id;

export function getTemplate(id: string): TextTemplate | undefined {
  return TEMPLATES.find((template) => template.id === id);
}

// ---------------------------------------------------------------------------
// Block geometry
//
// Template glyphs are all one cell wide (the spec guards this), so a glyph
// index and a cell column are the same thing.
// ---------------------------------------------------------------------------

function glyphsOf(row: string): string[] {
  return [...graphemes(row)];
}

function rowWidth(row: string): number {
  return glyphsOf(row).reduce((sum, glyph) => sum + cellWidth(glyph), 0);
}

/** Width of a block in cells: the widest row. */
export function blockWidth(text: string): number {
  return text.split("\n").reduce((max, row) => Math.max(max, rowWidth(row)), 0);
}

/** Height of a block in rows. */
export function blockHeight(text: string): number {
  return text.split("\n").length;
}

/**
 * The block at a given width. Templates without a `resize` spec ignore the
 * width; bar templates re-derive fill and empty from their ratio; the rest
 * repeat the glyph at their stretch column. Everything clamps to `minWidth`
 * (and never below what the stretch runs can give up).
 */
export function templateText(template: TextTemplate, width?: number): string {
  const rows = template.text.split("\n");
  const base = blockWidth(template.text);
  if (!template.resize || width === undefined) return template.text;
  const target = Math.max(
    Math.round(width),
    template.resize.minWidth,
    minStretchWidth(template)
  );
  if (template.bar) return barText(template.bar, target);
  if (template.scrollbar) {
    return scrollbarAt(
      template,
      target,
      0,
      template.scrollbar.position,
      template.scrollbar.length
    );
  }
  if (template.states && template.states.length) {
    return template.states[0];
  }
  const delta = target - base;
  if (delta === 0) return template.text;
  return rows
    .map((row, index) => {
      const glyphs = glyphsOf(row);
      const column = stretchColumn(template, index, glyphs.length);
      if (delta > 0) {
        glyphs.splice(column, 0, ...new Array(delta).fill(glyphs[column]));
      } else {
        // Shrink inside the run of identical glyphs around the column, always
        // leaving at least one copy so a border or closing glyph survives.
        const run = stretchRun(glyphs, column);
        const remove = Math.min(-delta, run.length - 1);
        const from = Math.min(column, run.end + 1 - remove);
        glyphs.splice(from, remove);
      }
      return glyphs.join("");
    })
    .join("\n");
}

function stretchColumn(
  template: TextTemplate,
  rowIndex: number,
  glyphCount: number
): number {
  const { columns } = template.resize;
  return Math.min(
    Array.isArray(columns) ? columns[rowIndex] : columns,
    glyphCount - 1
  );
}

/** A bar at `width`: `[fill...empty...]suffix`, filled by `ratio`. */
function barText(bar: TemplateBar, width: number, ratio = bar.ratio): string {
  const suffix = barSuffix(bar, ratio);
  const inner = Math.max(1, width - 2 - suffix.length);
  const filled = Math.max(
    0,
    Math.min(inner, Math.round(inner * Math.max(0, Math.min(1, ratio))))
  );
  return `[${bar.fill.repeat(filled)}${bar.empty.repeat(inner - filled)}]${suffix}`;
}

/** The label after the bar; its percentage follows the ratio, width unchanged. */
function barSuffix(bar: TemplateBar, ratio: number): string {
  if (!bar.suffix) return "";
  if (!/^\s*\d+%$/.test(bar.suffix)) return bar.suffix;
  // Keep the label the same width while the bar is dragged: right-align the
  // percentage in a three-digit field (" 50%", "100%", "  5%").
  const percent = Math.round(Math.max(0, Math.min(1, ratio)) * 100);
  return `${String(percent).padStart(3, " ")}%`;
}

/** Thumb geometry of a scrollbar on a track of `track` cells. */
export function scrollbarThumb(
  bar: TemplateScrollbar,
  track: number,
  position: number,
  length: number
): { start: number; length: number } {
  const len = Math.max(1, Math.min(track, Math.round(length * track)));
  const free = Math.max(0, track - len);
  const start = Math.max(0, Math.min(free, Math.round(position * free)));
  return { start, length: len };
}

/** A scrollbar block: `◄──██──►` or a column of `▲ │ █ ▼` rows. */
export function scrollbarAt(
  template: TextTemplate,
  width: number,
  height: number,
  position: number,
  length: number,
  style = 0
): string {
  const bar = template.scrollbar;
  if (!bar) return template.text;
  const fill = bar.styles[style] ?? bar;
  const horizontal = bar.orientation === "horizontal";
  const track = Math.max(1, (horizontal ? width : height) - 2);
  const thumb = scrollbarThumb(bar, track, position, length);
  if (horizontal) {
    return (
      bar.start +
      fill.track.repeat(thumb.start) +
      fill.thumb.repeat(thumb.length) +
      fill.track.repeat(Math.max(0, track - thumb.start - thumb.length)) +
      bar.end
    );
  }
  const rows = [bar.start];
  for (let i = 0; i < track; i++) {
    rows.push(
      i >= thumb.start && i < thumb.start + thumb.length
        ? fill.thumb
        : fill.track
    );
  }
  rows.push(bar.end);
  return rows.join("\n");
}

/** The list block with `count` default items. */
export function listText(template: TextTemplate, count: number): string {
  const list = template.list;
  if (!list) return template.text;
  const rows: string[] = [];
  for (let i = 0; i < count; i++) {
    rows.push(`${list.bullet} ${list.prefix}${i + 1}`);
  }
  return rows.join("\n");
}

/** Editable item regions of a list with `count` rows. */
export function listFields(
  template: TextTemplate,
  count: number
): TemplateField[] {
  const start = glyphCount(template.list?.bullet ?? "") + 1;
  return Array.from({ length: count }, (_, row) => ({
    row,
    start,
    length: 0,
    tail: 0,
    fill: " ",
    extend: true,
    initial: `${template.list.prefix}${row + 1}`,
  }));
}

/** A slider at `width`: the knob sits at `ratio` along the track. */
export function sliderAt(
  template: TextTemplate,
  ratio: number,
  width?: number
): string {
  if (!template.slider) return templateText(template, width);
  const base = blockWidth(template.text);
  const target = Math.max(
    Math.round(width ?? base),
    template.resize?.minWidth ?? 0,
    minStretchWidth(template)
  );
  const clamped = Math.max(0, Math.min(1, ratio));
  const knob = Math.round(clamped * (target - 1));
  return (
    template.slider.track.repeat(knob) +
    template.slider.knob +
    template.slider.track.repeat(Math.max(0, target - 1 - knob))
  );
}

/** A bar template at a live ratio (dragged); other templates ignore it. */
export function barAt(
  template: TextTemplate,
  ratio: number,
  width?: number
): string {
  if (!template.bar) return templateText(template, width);
  const base = blockWidth(template.text);
  const target = Math.max(
    Math.round(width ?? base),
    template.resize?.minWidth ?? 0,
    minStretchWidth(template)
  );
  return barText(template.bar, target, ratio);
}

/** The block text of a click-to-switch template state. */
export function stateText(template: TextTemplate, state: number): string {
  if (!template.states || template.states.length === 0) return template.text;
  const index =
    ((state % template.states.length) + template.states.length) %
    template.states.length;
  return template.states[index];
}

/** The run of identical glyphs around a column. */
function stretchRun(glyphs: string[], column: number) {
  const fill = glyphs[column];
  let start = column;
  while (start > 0 && glyphs[start - 1] === fill) start--;
  let end = column;
  while (end + 1 < glyphs.length && glyphs[end + 1] === fill) end++;
  return { start, end, length: end - start + 1 };
}

/**
 * Shortest width the rows can shrink to: each row has to keep one glyph of its
 * stretch run, so the tightest row sets the floor. A bar keeps one cell inside
 * its brackets. 
 */
export function minStretchWidth(template: TextTemplate): number {
  const base = blockWidth(template.text);
  if (!template.resize) return base;
  // A scrollbar keeps its two caps and at least one track cell.
  if (template.scrollbar) return 4;
  if (template.bar) return 2 + (template.bar.suffix ?? "").length + 1;
  let shrink = Infinity;
  for (const [index, row] of template.text.split("\n").entries()) {
    const glyphs = glyphsOf(row);
    const column = stretchColumn(template, index, glyphs.length);
    shrink = Math.min(shrink, stretchRun(glyphs, column).length - 1);
  }
  return base - shrink;
}
