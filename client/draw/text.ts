import { Box } from "#asciiflow/client/common";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import {
  armWeight,
  connects,
  isBoxDrawing,
  lineGlyphForWeight,
} from "#asciiflow/client/characters";
import { Direction } from "#asciiflow/client/direction";
import { Layer, LayerView } from "#asciiflow/client/layer";
import { store, IModifierKeys } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";
import { writeText } from "#asciiflow/client/text_utils";
import { cellWidth, TRAIL } from "#asciiflow/client/width";

export class DrawText extends AbstractDrawFunction {
  public currentPosition: Vector;
  private textLayer = new Layer();
  private newLineAlignment: Vector;
  private editStart: Vector;

  private lead(p: Vector) {
    const view = new LayerView([store.currentCanvas.committed, this.textLayer]);
    return view.get(p) === TRAIL ? p.left() : p;
  }

  start(position: Vector) {
    this.newLineAlignment = this.lead(position);
    this.place(this.newLineAlignment);
  }

  private place(position: Vector) {
    if (this.textLayer.size() && !this.editStart) {
      this.editStart = this.currentPosition;
    }
    this.currentPosition = position;
    if (this.textLayer.size()) store.currentCanvas.setScratchLayer(this.textLayer);
    store.currentCanvas.setSelection(this.caret(position));
  }

  /**
   * The caret is a one-cell highlight, except on a full-width glyph: there it
   * spans the whole glyph, so the highlight never covers only its left half.
   */
  private caret(position: Vector) {
    const view = new LayerView([store.currentCanvas.committed, this.textLayer]);
    return cellWidth(view.get(position)) === 2
      ? new Box(position, position.right())
      : new Box(position, position);
  }

  getCursor() {
    return "text";
  }

  /** One glyph to the right (steps over the continuation cell of a wide glyph). */
  private stepRight(position: Vector) {
    const next = position.right();
    return this.lead(next).x !== next.x ? next.right() : next;
  }

  /**
   * Whether a cell holds a character of the text run: a glyph, but not a blank
   * cell and not part of a box/line (those delimit a run, they are structure).
   */
  private isGlyph(position: Vector) {
    const value = new LayerView([store.currentCanvas.committed, this.textLayer]).get(
      position
    );
    return !!value && value !== TRAIL && value !== " " && !isBoxDrawing(value);
  }

  /** Start of the run of characters before the caret on this row. */
  private runStart(from: Vector) {
    let p = from;
    for (let guard = 0; guard < 10000; guard++) {
      const previous = this.lead(p.left());
      if (!this.isGlyph(previous)) return p;
      p = previous;
    }
    return p;
  }

  /**
   * End of the run of characters at or after the caret on this row: the cell
   * right after the last character of the run.
   */
  private runEnd(from: Vector) {
    let p = from;
    let last: Vector = null;
    for (let guard = 0; guard < 10000; guard++) {
      const next = this.stepRight(p);
      if (!this.isGlyph(next)) break;
      last = next;
      p = next;
    }
    return last ? this.stepRight(last) : from;
  }

  /** Switching into the text tool: keep the highlighted box as the caret. */
  adoptSelection(selection: Box) {
    this.start(selection.topLeft());
  }

  /** The drawing was re-flowed (font switch): re-derive the caret box. */
  onReflow() {
    if (this.currentPosition) this.place(this.currentPosition);
  }

  insert(value: string) {
    if (!this.currentPosition) return;
    const start = this.lead(this.currentPosition);
    this.place(writeText(this.textLayer, value, start, true));
  }

  /**
   * The box glyph the row implies under `position`: a cell squeezed between two
   * horizontally connected box glyphs comments out the line that ran there. A
   * commented cell is not stored anywhere — any text over it (typed, pasted or
   * copied) implies the line by its row context alone. Null when the row has no
   * such line.
   */
  private impliedBoxGlyph(position: Vector): string | null {
    const view = new LayerView([store.currentCanvas.committed, this.textLayer]);
    const nearestBox = (step: 1 | -1) => {
      for (let x = position.x + step, guard = 0; guard < 400; x += step, guard++) {
        const value = view.get(new Vector(x, position.y));
        if (isBoxDrawing(value)) return value;
      }
      return null;
    };
    const left = nearestBox(-1);
    const right = nearestBox(1);
    if (!left || !right) return null;
    const weight = armWeight(left, Direction.RIGHT);
    if (weight == null || !connects(right, Direction.LEFT)) return null;
    return lineGlyphForWeight(weight, true);
  }

  /**
   * Erase the glyph at `position`.
   *
   * Text typed in this session lives in the text layer, which overlays the
   * committed layer: removing it simply reveals what was underneath, so a
   * border the text was typed over comes back.
   *
   * Box-drawing glyphs (制表符) are structure and are never erased by backspace
   * or delete. The only way to hide one is to cover it with a blank (typing a
   * space); that blank is a comment and deleting it restores the glyph. Any
   * other blank is a real erase. Text that sits on a commented line (pasted or
   * committed earlier) restores the implied line when erased.
   */
  /**
   * Write a restored line glyph at `position`. A full-width character owned two
   * cells: when the (half-width) line glyph only covers one cell it has to be
   * written twice to close the line; a full-width line glyph covers both cells
   * by itself.
   */
  private restoreLine(position: Vector, glyph: string, overWide: boolean) {
    this.textLayer.set(position, glyph);
    if (overWide && cellWidth(glyph) === 1) {
      this.textLayer.set(position.right(), glyph);
    }
  }

  private erase(p: Vector) {
    const typed = this.textLayer.get(p);
    const committed = store.currentCanvas.committed.get(p);
    const boxUnder = !!committed && isBoxDrawing(committed);

    // Blank cell in the text layer (a typed space or an earlier erase).
    if (typed === " " || typed === "") {
      if (boxUnder) {
        // Comment over a committed box glyph: removing it restores it.
        this.textLayer.delete(p);
      } else {
        const implied = this.impliedBoxGlyph(p);
        if (implied) this.textLayer.set(p, implied);
      }
      return;
    }

    // Text typed in this session: drop it and reveal what was underneath.
    if (typed != null) {
      this.textLayer.delete(p);
      return;
    }

    // Box-drawing structure is protected from backspace / delete.
    if (boxUnder || committed === TRAIL) return;

    if (committed != null && committed !== " ") {
      // Committed text: the row may imply a commented line under it.
      const implied = this.impliedBoxGlyph(p);
      if (implied) {
        this.restoreLine(p, implied, cellWidth(committed) === 2);
      } else {
        this.textLayer.set(p, " ");
      }
      return;
    }

    // Nothing here: a blank in the middle of a line still un-comments it.
    const implied = this.impliedBoxGlyph(p);
    if (implied) this.textLayer.set(p, implied);
  }

  handleKey(value: string, modifiers: IModifierKeys) {
    let p = this.currentPosition;
    if (!p) return;
    p = this.lead(p);
    switch (value) {
      case "<enter>":
        if (modifiers.shift || modifiers.ctrl || modifiers.meta) {
          p = this.lead(new Vector(this.newLineAlignment.x, p.y + 1));
        } else {
          this.commit();
        }
        break;
      case "<backspace>":
      case "<delete>":
        if (value === "<backspace>") p = this.lead(p.left());
        this.erase(p);
        break;
      case "<left>":
        p = this.lead(p.left());
        break;
      case "<right>":
        p = this.stepRight(p);
        break;
      case "<home>":
        p = this.runStart(p);
        break;
      case "<end>":
        p = this.runEnd(p);
        break;
      case "<up>":
        p = this.lead(p.up());
        break;
      case "<down>":
        p = this.lead(p.down());
        break;
      default:
        // Other control keys (e.g. "<escape>") are not text: typing them in
        // would print the token itself.
        if (value.length > 1 && value.startsWith("<") && value.endsWith(">")) {
          return;
        }
        return this.insert(value);
    }
    this.place(p);
  }

  commit() {
    if (this.textLayer.size()) store.currentCanvas.commitScratch();
    this.editStart = null;
    this.textLayer = new Layer();
  }

  restoreCursor() {
    const selection = store.currentCanvas.selection;
    if (this.currentPosition && selection && selection.start.equals(selection.end)) {
      this.start(selection.start);
    }
  }

  discard() {
    this.textLayer = new Layer();
    store.currentCanvas.clearScratch();
    if (this.editStart) this.start(this.editStart);
    this.editStart = null;
  }

  cleanup() {
    this.commit();
    this.currentPosition = null;
  }
}
