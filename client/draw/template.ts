import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { isBoxDrawing } from "#asciiflow/client/characters";
import { Box } from "#asciiflow/client/common";
import {
  KEY_BACKSPACE,
  KEY_DELETE,
  KEY_ESCAPE,
  KEY_RETURN,
} from "#asciiflow/client/constants";
import { Layer } from "#asciiflow/client/layer";
import { IModifierKeys, store } from "#asciiflow/client/store";
import {
  applyFields,
  barAt,
  blockHeight,
  blockWidth,
  clipCells,
  clipGlyphs,
  fieldBounds,
  getTemplate,
  glyphCount,
  listFields,
  listText,
  scrollbarAt,
  scrollbarThumb,
  sliderAt,
  stateText,
  templateText,
  TemplateField,
  TextTemplate,
} from "#asciiflow/client/templates";
import { writeText } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";
import { cellWidth, graphemes, TRAIL } from "#asciiflow/client/width";

type Edge = "left" | "right";

/** Cell offsets in a block row that hold a glyph (spaces are transparent). */
function occupiedCells(line: string): Set<number> {
  const occupied = new Set<number>();
  let offset = 0;
  for (const glyph of graphemes(line)) {
    if (glyph !== " ") occupied.add(offset);
    offset += 1;
  }
  return occupied;
}

/**
 * Template tool: the text tool's "template" mode.
 *
 * A click stamps the selected template into the scratch layer — a pending text
 * block, not yet committed. Clicking somewhere else moves the block: the old
 * spot is restored simply because the block only ever lived in the scratch
 * layer. Enter commits it; escape or undo discards the pending block.
 *
 * While pending, a resizable block can be stretched horizontally by dragging
 * its left or right edge; it never gets narrower than the template's
 * `minWidth`. Interactive components react to a click inside the block instead
 * of moving: toggle / checkbox / radio switch state, a bar's fill follows a
 * drag and its label follows the fill, and a click on an editable region (a
 * label or a placeholder run) focuses it so typing rewrites its text within the
 * block's width. Stamping an insert for text: where the
 * block actually covers a text glyph, that glyph and the text after it on the
 * row are pushed right and end up flush against the block's right edge — the
 * gap they had is swallowed. A block dropped into free space moves nothing.
 * Blank cells and box-drawing glyphs（制表符）are simply overwritten.
 */
export class DrawTemplate extends AbstractDrawFunction {
  private anchor: Vector = null;
  private width = 0;
  // Width the block was stamped at, before any extension into blank cells.
  private baseWidth = 0;
  private pending = false;
  // Width last stamped per template: a new block of a template keeps the width
  // the user dragged it to, another template uses its own remembered width.
  private widths = new Map<string, number>();

  // Resize gesture: the block's anchor and right-edge column when the drag
  // started, so the drag is absolute rather than incremental.
  private dragEdge: Edge = null;
  private dragAnchor: Vector = null;
  private dragRight = 0;

  // Interactive state of the pending block: which switch state is shown, and
  // the bar's fill ratio (0..1).
  private state = 0;
  private ratio = 0;
  private barDrag = false;

  // Rows of a vertical block (a list's items or a vertical scrollbar's height).
  private rows = 0;
  // Scrollbar thumb, as fractions of the free track / of the track.
  private barPosition = 0;
  private barLength = 1;
  private rowsDrag = false;
  // A vertical block resized by its first row keeps its last row in place.
  private rowsTop = false;
  private thumbDrag: "start" | "end" | "move" = null;
  private thumbStart = 0;
  private thumbLen = 0;
  private thumbGrab = 0;
  // A one-cell thumb has no ends to tell apart: its side is picked on the
  // first drag, so it can grow either way.
  private thumbOpen = false;

  // Editable regions of the pending block (a list's items are generated).
  private fields: TemplateField[] = [];
  private fieldValues: string[] = [];
  private activeField = -1;
  private fieldSelected = false;

  /**
   * Click: switch a component, grab an edge to resize, drag a bar, or place (or
   * move) the pending block.
   */
  start(position: Vector) {
    if (this.pending) {
      const edge = this.edgeAt(position);
      if (edge) {
        this.dragEdge = edge;
        this.dragAnchor = this.anchor;
        this.dragRight = this.anchor.x + this.width - 1;
        return;
      }
      const template = getTemplate(store.templateId);
      if (template && this.insideBlock(position)) {
        // The last bullet of a list and the caps of a vertical scrollbar
        // resize it; the bullets above are inert so a stray click can never
        // drop items off the end.
        if (template.list && position.x === this.anchor.x) {
          if (position.y !== this.anchor.y + this.rows - 1) return;
          this.rowsDrag = true;
          this.rowsTop = false;
          this.dragRows(template, position);
          return;
        }
        if (
          template.scrollbar?.orientation === "vertical" &&
          (position.y === this.anchor.y ||
            position.y === this.anchor.y + this.rows - 1)
        ) {
          this.rowsDrag = true;
          this.rowsTop = position.y === this.anchor.y;
          this.dragRows(template, position);
          return;
        }
        if (template.scrollbar) {
          const thumb = this.thumbAt(template, position);
          if (thumb) {
            this.thumbDrag = thumb;
            this.grabThumb(template, position);
            this.dragThumb(template, position);
            return;
          }
          // A click on the bare track switches the fill style.
          if (
            this.trackAt(template, position) &&
            template.scrollbar.styles.length > 1
          ) {
            this.state =
              (this.state + 1) % template.scrollbar.styles.length;
            this.place(this.anchor, this.baseWidth);
            return;
          }
        }
        const step = this.stepperAt(template, position);
        if (step !== 0) {
          this.stepValue(template, step);
          return;
        }
        const field = this.fieldAt(template, position);
        if (field >= 0) {
          // Focus the region: the next keystrokes rewrite its text.
          this.activeField = field;
          this.fieldSelected = true;
          this.refreshSelection();
          return;
        }
        if (template.bar && this.insideBar(template, position)) {
          this.barDrag = true;
          this.dragValue(template, position);
          return;
        }
        if (template.slider) {
          this.barDrag = true;
          this.dragValue(template, position);
          return;
        }
        if (template.states && template.states.length > 1) {
          this.state = (this.state + 1) % template.states.length;
          this.place(this.anchor, this.baseWidth);
          return;
        }
      }
    }
    // Moving an existing block keeps what was typed / switched / dragged into
    // it; only a brand-new block starts from the template defaults.
    const moving = this.pending;
    this.dragEdge = null;
    this.barDrag = false;
    this.rowsDrag = false;
    this.thumbDrag = null;
    if (!moving) this.resetInteraction();
    this.place(position, this.preferredWidth());
    // A component with a single region is ready to type into at once. A number
    // stays that way when it is moved, so digits keep editing it.
    const template = getTemplate(store.templateId);
    const single = this.fields.length === 1;
    if (single && (!moving || template?.stepper)) {
      this.activeField = 0;
      this.fieldSelected = true;
      this.refreshSelection();
    } else if (moving) {
      // Landing elsewhere drops the field focus but keeps its text.
      this.activeField = -1;
      this.fieldSelected = false;
      this.refreshSelection();
    }
  }

  move(position: Vector) {
    if (this.dragEdge) {
      const template = getTemplate(store.templateId);
      if (!template || !template.resize) return;
      const minWidth = template.resize.minWidth;
      if (this.dragEdge === "right") {
        this.place(
          this.dragAnchor,
          Math.max(position.x - this.dragAnchor.x + 1, minWidth)
        );
      } else {
        const right = this.dragRight;
        const left = Math.min(position.x, right - minWidth + 1);
        this.place(new Vector(left, this.dragAnchor.y), right - left + 1);
      }
    } else if (this.barDrag) {
      const template = getTemplate(store.templateId);
      if (template && (template.bar || template.slider)) {
        this.dragValue(template, position);
      }
    } else if (this.rowsDrag) {
      const template = getTemplate(store.templateId);
      if (template) this.dragRows(template, position);
    } else if (this.thumbDrag) {
      const template = getTemplate(store.templateId);
      if (template?.scrollbar) this.dragThumb(template, position);
    }
  }

  end() {
    this.dragEdge = null;
    this.barDrag = false;
    this.rowsDrag = false;
    this.thumbDrag = null;
  }

  /** Re-place the pending block where it is (the selected template changed). */
  onTemplateChange() {
    if (this.pending && this.anchor) {
      this.resetInteraction();
      this.place(this.anchor, this.preferredWidth());
    }
  }

  /** Back to a fresh component: first switch state, template bar / slider ratio. */
  private resetInteraction() {
    const template = getTemplate(store.templateId);
    this.state = 0;
    this.ratio = template?.bar?.ratio ?? template?.slider?.ratio ?? 0;
    this.barPosition = template?.scrollbar?.position ?? 0;
    this.barLength = template?.scrollbar?.length ?? 1;
    this.rows = template ? blockHeight(template.text) : 0;
    this.fields = this.fieldsFor(template);
    this.fieldValues = this.fields.map((field, index) =>
      field.initial ??
      (template?.list ? `${template.list.prefix}${index + 1}` : "")
    );
    this.activeField = -1;
    this.fieldSelected = false;
  }

  /** Editable regions of a template at the current row count. */
  private fieldsFor(template: TextTemplate): TemplateField[] {
    if (!template) return [];
    return template.list ? listFields(template, this.rows) : template.fields ?? [];
  }

  /** Resize a vertical block (list items / scrollbar height) to the pointer. */
  private dragRows(template: TextTemplate, position: Vector) {
    const bottom = this.anchor.y + Math.max(1, this.rows) - 1;
    const rows = Math.max(
      1,
      Math.min(99, (this.rowsTop ? bottom - position.y : position.y - this.anchor.y) + 1)
    );
    if (rows === this.rows) return;
    this.rows = rows;
    if (this.rowsTop) {
      this.anchor = new Vector(this.anchor.x, bottom - rows + 1);
    }
    this.fields = this.fieldsFor(template);
    while (this.fieldValues.length < this.fields.length) {
      const index = this.fieldValues.length;
      this.fieldValues.push(
        template.list ? `${template.list.prefix}${index + 1}` : ""
      );
    }
    this.fieldValues.length = Math.min(
      this.fieldValues.length,
      this.fields.length
    );
    this.place(this.anchor, this.baseWidth);
  }

  /** Track length of a scrollbar (the cells between its caps). */
  private thumbTrack(template: TextTemplate): number {
    const bar = template.scrollbar;
    if (!bar) return 0;
    const span = bar.orientation === "horizontal" ? this.width : this.rows;
    return Math.max(1, span - 2);
  }

  /** Cell of the scrollbar track under a position (0-based), or -1. */
  private thumbTick(template: TextTemplate, position: Vector): number {
    const bar = template.scrollbar;
    if (!bar) return -1;
    const tick =
      bar.orientation === "horizontal"
        ? position.x - (this.anchor.x + 1)
        : position.y - (this.anchor.y + 1);
    const track = this.thumbTrack(template);
    return tick >= 0 && tick < track ? tick : -1;
  }

  /** Which part of the thumb a cell grabs: its ends or its body. */
  private thumbAt(
    template: TextTemplate,
    position: Vector
  ): "start" | "end" | "move" | null {
    const bar = template.scrollbar;
    const tick = this.thumbTick(template, position);
    if (!bar || tick < 0) return null;
    const thumb = scrollbarThumb(
      bar,
      this.thumbTrack(template),
      this.barPosition,
      this.barLength
    );
    if (tick < thumb.start || tick >= thumb.start + thumb.length) return null;
    if (tick === thumb.start) return "start";
    if (tick === thumb.start + thumb.length - 1) return "end";
    return "move";
  }

  /** Whether a cell sits on the bare track (not on the thumb). */
  private trackAt(template: TextTemplate, position: Vector): boolean {
    return (
      this.thumbTick(template, position) >= 0 &&
      this.thumbAt(template, position) === null
    );
  }

  /** Remember where the thumb was grabbed, so a drag is absolute. */
  private grabThumb(template: TextTemplate, position: Vector) {
    const thumb = scrollbarThumb(
      template.scrollbar,
      this.thumbTrack(template),
      this.barPosition,
      this.barLength
    );
    this.thumbStart = thumb.start;
    this.thumbLen = thumb.length;
    this.thumbOpen = thumb.length === 1;
    const tick = this.thumbTick(template, position);
    this.thumbGrab =
      tick >= thumb.start && tick < thumb.start + thumb.length
        ? tick - thumb.start
        : Math.floor(thumb.length / 2);
  }

  /** Drag one end (or the body) of a scrollbar thumb. */
  private dragThumb(template: TextTemplate, position: Vector) {
    const track = this.thumbTrack(template);
    const tick = Math.max(0, Math.min(track - 1, this.thumbTick(template, position)));
    if (this.thumbOpen) {
      if (tick === this.thumbStart) return;
      this.thumbDrag = tick > this.thumbStart ? "end" : "start";
      this.thumbOpen = false;
    }
    let start = this.thumbStart;
    let length = this.thumbLen;
    if (this.thumbDrag === "start") {
      const end = this.thumbStart + this.thumbLen - 1;
      start = Math.min(tick, end);
      length = end - start + 1;
    } else if (this.thumbDrag === "end") {
      const end = Math.max(tick, this.thumbStart);
      start = this.thumbStart;
      length = end - start + 1;
    } else {
      start = Math.max(0, Math.min(track - length, tick - this.thumbGrab));
    }
    const free = Math.max(0, track - length);
    this.barLength = length / track;
    this.barPosition = free > 0 ? start / free : 0;
    this.place(this.anchor, this.baseWidth);
  }

  /** Which way a stepper cell steps (+1 / -1), or 0 when the cell is not one. */
  private stepperAt(template: TextTemplate, position: Vector): number {
    const stepper = template.stepper;
    if (!stepper || !this.anchor) return 0;
    const row = this.renderText(template, this.baseWidth).split("\n")[0];
    let cell = 0;
    for (const glyph of graphemes(row)) {
      if (this.anchor.x + cell === position.x) {
        if (glyph === stepper.up) return 1;
        if (glyph === stepper.down) return -1;
        return 0;
      }
      cell += cellWidth(glyph);
    }
    return 0;
  }

  /** Step the numeric field by one increment. */
  private stepValue(template: TextTemplate, direction: number) {
    const stepper = template.stepper;
    const current = parseInt(this.fieldValues[stepper.field] ?? "", 10);
    const next =
      (Number.isFinite(current) ? current : 0) + direction * (stepper.step ?? 1);
    this.fieldValues[stepper.field] = String(next);
    this.place(this.anchor, this.baseWidth);
  }

  /** Index of the editable region under a cell, or -1. */
  private fieldAt(template: TextTemplate, position: Vector): number {
    if (this.fields.length === 0 || !this.anchor) return -1;
    const bounds = fieldBounds(
      this.spec(template),
      this.baseWidth,
      this.fieldValues,
      this.width
    );
    for (let index = 0; index < this.fields.length; index++) {
      const field = this.fields[index];
      if (position.y !== this.anchor.y + field.row) continue;
      const { start, length } = bounds[index];
      const from = this.anchor.x + start;
      if (position.x >= from && position.x < from + length) return index;
    }
    return -1;
  }

  /** The template with the pending block's effective fields attached. */
  private spec(template: TextTemplate): TextTemplate {
    return { ...template, fields: this.fields };
  }

  /**
   * Typing (or pasting) into the focused region. The first keystroke of a fresh
   * focus replaces the region's text; later ones append, and nothing goes past
   * the region's width (a growing region pushes the rest of the row instead).
   * A pasted block is squashed onto one line: a region is a single line.
   */
  insert(value: string) {
    const template = getTemplate(store.templateId);
    if (!template || this.fields.length === 0 || !this.pending || this.activeField < 0) return;
    const line = value.replace(/[\r\n]+/g, " ");
    // A number takes digits only; anything else (letters, symbols) is ignored.
    const typed = template.stepper ? line.replace(/[^0-9]/g, "") : line;
    if (!typed) return;
    const current = this.fieldSelected
      ? ""
      : this.fieldValues[this.activeField] ?? "";
    const next = [...this.fieldValues];
    next[this.activeField] = current + typed;
    const spec = this.spec(template);
    const bound = fieldBounds(
      spec,
      this.baseWidth,
      next,
      this.extendLimit(spec, this.baseWidth, this.anchor, next)
    )[this.activeField];
    if (bound.length <= 0) return;
    this.fieldValues[this.activeField] = clipCells(
      next[this.activeField],
      bound.length
    );
    this.fieldSelected = false;
    this.place(this.anchor, this.baseWidth);
  }

  /** Backspace / delete inside the focused region. */
  private eraseField() {
    const template = getTemplate(store.templateId);
    if (!template || this.fields.length === 0 || !this.pending || this.activeField < 0) return;
    if (this.fieldSelected) {
      this.fieldSelected = false;
      this.fieldValues[this.activeField] = "";
    } else {
      const current = this.fieldValues[this.activeField] ?? "";
      this.fieldValues[this.activeField] = clipGlyphs(
        current,
        glyphCount(current) - 1
      );
    }
    this.place(this.anchor, this.baseWidth);
  }

  /** Highlight the focused region (or drop a highlight left over from it). */
  private refreshSelection() {
    const template = getTemplate(store.templateId);
    if (this.pending && this.anchor && this.fields.length > 0 && this.activeField >= 0) {
      const field = this.fields[this.activeField];
      const { start, length } = fieldBounds(
        this.spec(template),
        this.baseWidth,
        this.fieldValues,
        this.width
      )[this.activeField];
      if (length > 0) {
        const from = new Vector(
          this.anchor.x + start,
          this.anchor.y + field.row
        );
        store.currentCanvas.setSelection(
          new Box(from, new Vector(from.x + length - 1, from.y))
        );
        return;
      }
    }
    if (store.currentCanvas.selection) store.currentCanvas.clearSelection();
  }

  /** Whether a cell sits inside the pending block (edges handled separately). */
  private insideBlock(position: Vector): boolean {
    if (!this.anchor) return false;
    const template = getTemplate(store.templateId);
    if (!template) return false;
    const rows = blockHeight(this.renderText(template, this.width));
    return (
      position.y >= this.anchor.y &&
      position.y <= this.anchor.y + rows - 1 &&
      position.x >= this.anchor.x &&
      position.x <= this.anchor.x + this.width - 1
    );
  }

  /** Whether a cell is one of the bar's inner cells (not its label). */
  private insideBar(template: TextTemplate, position: Vector): boolean {
    const inner = this.barInner(template);
    return (
      position.x >= this.anchor.x + 1 &&
      position.x <= this.anchor.x + inner
    );
  }

  /** Length of the bar between its brackets. */
  private barInner(template: TextTemplate): number {
    const suffix = template.bar?.suffix ?? "";
    return Math.max(1, this.width - 2 - suffix.length);
  }

  /** Follow the pointer: the bar's fill / the slider's knob tracks its cell. */
  private dragValue(template: TextTemplate, position: Vector) {
    if (template.bar) {
      const inner = this.barInner(template);
      const filled = Math.max(0, Math.min(inner, position.x - this.anchor.x));
      this.ratio = filled / inner;
    } else if (template.slider) {
      const last = Math.max(1, this.width - 1);
      const knob = Math.max(0, Math.min(last, position.x - this.anchor.x));
      this.ratio = knob / last;
    }
    this.place(this.anchor, this.baseWidth);
  }

  /** The width to stamp a new block with: the adjusted one when it applies. */
  private preferredWidth() {
    const template = getTemplate(store.templateId);
    if (!template) return 0;
    return this.widths.get(template.id) ?? blockWidth(template.text);
  }

  /**
   * Rightmost width an extending component may take: as far as its values want
   * to go, limited by the first committed glyph to the right of the block.
   */
  private extendLimit(
    template: TextTemplate,
    width: number,
    position: Vector,
    values: string[]
  ): number {
    const fields = template.fields ?? [];
    if (!fields.some((field) => field.extend) || !position) return width;
    const bounds = fieldBounds(template, width, values);
    let wanted = width;
    fields.forEach((field, index) => {
      if (!field.extend) return;
      const value = values[index] ?? field.initial ?? "";
      wanted = Math.max(wanted, bounds[index].start + blockWidth(value));
    });
    if (wanted <= width) return width;
    const committed = store.currentCanvas.committed;
    const rows = blockHeight(template.text);
    let limit = wanted;
    for (let row = 0; row < rows; row++) {
      for (let x = position.x + width; x < position.x + limit; x++) {
        const value = committed.get(new Vector(x, position.y + row));
        if (value && value !== " ") {
          limit = x - position.x;
          break;
        }
      }
    }
    return limit;
  }

  private place(position: Vector, width: number) {
    const template = getTemplate(store.templateId);
    if (!template) {
      this.pending = false;
      this.anchor = null;
      this.width = 0;
      this.baseWidth = 0;
      if (store.currentCanvas.scratch.size()) store.currentCanvas.clearScratch();
      return;
    }
    const text = this.renderText(template, width, position);
    const cells = blockWidth(text);
    // Replaces the whole scratch layer, so the previous placement vanishes in
    // the same step the new one appears.
    store.currentCanvas.setScratchLayer(this.compose(text, position, cells));
    this.anchor = position;
    this.width = cells;
    this.baseWidth = width;
    this.widths.set(
      template.id,
      this.fields.some((field) => field.extend || field.fit) ? width : cells
    );
    this.pending = true;
    this.refreshSelection();
  }

  /** The block text for the pending block's current state / ratio / field text. */
  private renderText(
    template: TextTemplate,
    width: number,
    position: Vector = this.anchor
  ): string {
    let text: string;
    if (template.list) {
      text = listText(template, this.rows);
    } else if (template.scrollbar) {
      text = scrollbarAt(
        template,
        width,
        this.rows,
        this.barPosition,
        this.barLength,
        this.state
      );
    } else if (template.states && template.states.length > 0) {
      text = stateText(template, this.state);
    } else if (template.bar) {
      text = barAt(template, this.ratio, width);
    } else if (template.slider) {
      text = sliderAt(template, this.ratio, width);
    } else {
      text = templateText(template, width);
    }
    const spec = { ...template, text, fields: this.fields };
    return applyFields(
      spec,
      text,
      this.fieldValues,
      this.extendLimit(spec, width, position, this.fieldValues)
    );
  }

  /**
   * The pending block plus the committed text it pushes out of the way.
   *
   * Only text is pushed, and only from the first glyph the block really covers:
   * a block dropped into a blank gap leaves the content further right alone.
   * Blank cells and box-drawing glyphs（制表符）are left to be overwritten by the
   * block, so a diagram's borders stay where they are.
   *
   * The push lives in the scratch layer as well: the original cells are blanked
   * with a space (which erases on commit) and a copy of each glyph is written
   * to the right. Committed itself stays untouched, so moving or discarding the
   * block restores the drawing.
   */
  private compose(text: string, position: Vector, width: number): Layer {
    const layer = new Layer();
    const lines = text.split("\n");
    const committed = store.currentCanvas.committed;

    // Committed text glyphs on the rows the block covers, grouped by row.
    const byRow = new Map<number, Array<{ x: number; value: string }>>();
    for (const key of committed.keys()) {
      const row = key.y - position.y;
      if (row < 0 || row >= lines.length) continue;
      const value = committed.get(key);
      if (!value || value === " " || value === TRAIL) continue;
      if (isBoxDrawing(value)) continue;
      let entries = byRow.get(key.y);
      if (!entries) {
        entries = [];
        byRow.set(key.y, entries);
      }
      entries.push({ x: key.x, value });
    }

    const hidden: Vector[] = [];
    const pushed: Array<[Vector, string]> = [];
    for (const [y, entries] of byRow) {
      const occupied = occupiedCells(lines[y - position.y]);
      // First glyph the block would overwrite; everything from there on in the
      // row shifts by the block width so the text keeps its order.
      let from = Infinity;
      for (const entry of entries) {
        if (occupied.has(entry.x - position.x)) from = Math.min(from, entry.x);
      }
      if (from === Infinity) continue;
      // Flush against the block: the run starts right where the block ends, so
      // any gap the text had before the block is swallowed rather than carried
      // along.
      const shift = position.x + width - from;
      for (const entry of entries) {
        if (entry.x < from) continue;
        const key = new Vector(entry.x, y);
        hidden.push(key);
        pushed.push([new Vector(entry.x + shift, y), entry.value]);
      }
    }
    // Two passes, so a pushed glyph is not erased by the blanking of the cell
    // it lands on.
    for (const key of hidden) {
      layer.set(key, " ");
      const partner = committed.partner(key);
      if (partner) layer.set(partner, " ");
    }
    for (const [key, value] of pushed) layer.set(key, value);

    writeText(layer, text, position, false);
    return layer;
  }

  /** The resize handle under a cell, if the pending block has one there. */
  private edgeAt(position: Vector): Edge | null {
    if (!this.pending || !this.anchor) return null;
    const template = getTemplate(store.templateId);
    if (!template || !template.resize) return null;
    const rows = blockHeight(this.renderText(template, this.width));
    if (position.y < this.anchor.y || position.y > this.anchor.y + rows - 1) {
      return null;
    }
    if (position.x === this.anchor.x) return "left";
    if (position.x === this.anchor.x + this.width - 1) return "right";
    return null;
  }

  handleKey(value: string, modifiers: IModifierKeys) {
    if (value === KEY_RETURN) return this.commit();
    if (value === KEY_ESCAPE) return this.discard();
    if (value === KEY_BACKSPACE || value === KEY_DELETE) this.eraseField();
  }

  commit() {
    if (this.pending) store.currentCanvas.commitScratch();
    this.pending = false;
    this.anchor = null;
    this.dragEdge = null;
    this.activeField = -1;
    this.fieldSelected = false;
    if (store.currentCanvas.selection) store.currentCanvas.clearSelection();
  }

  /** Drop the pending block without committing (undo / escape). */
  discard() {
    this.pending = false;
    this.anchor = null;
    this.dragEdge = null;
    this.activeField = -1;
    this.fieldSelected = false;
    if (store.currentCanvas.scratch.size()) store.currentCanvas.clearScratch();
    if (store.currentCanvas.selection) store.currentCanvas.clearSelection();
  }

  /** Leaving the tool keeps whatever was placed, like the text tool does. */
  cleanup() {
    this.commit();
  }

  /** The font changed the cell widths: stamp the block again from the anchor. */
  onReflow() {
    if (this.pending && this.anchor) this.place(this.anchor, this.baseWidth);
  }

  getCursor(position: Vector) {
    if (this.edgeAt(position)) return "ew-resize";
    if (this.pending && this.anchor) {
      const template = getTemplate(store.templateId);
      if (template && this.insideBlock(position)) {
        if (template.list && position.x === this.anchor.x) {
          // Only the last bullet is a resize handle; the rest are inert.
          return position.y === this.anchor.y + this.rows - 1
            ? "ns-resize"
            : "default";
        }
        if (template.scrollbar?.orientation === "vertical") {
          if (
            position.y === this.anchor.y ||
            position.y === this.anchor.y + this.rows - 1
          ) {
            return "ns-resize";
          }
          if (this.thumbAt(template, position)) return "ns-resize";
        }
        if (this.fieldAt(template, position) >= 0) return "text";
        if (template.bar && this.insideBar(template, position)) {
          return "ew-resize";
        }
        if (template.slider) return "ew-resize";
        if (template.scrollbar && this.thumbAt(template, position)) {
          return "ew-resize";
        }
        if (template.scrollbar && this.trackAt(template, position)) {
          return "pointer";
        }
        if (this.stepperAt(template, position) !== 0) return "pointer";
        if (template.states && template.states.length > 1) return "pointer";
      }
    }
    return "copy";
  }
}
