import { cellWidth, TRAIL } from "#asciiflow/client/width";
import { getBoxStyle } from "#asciiflow/client/box_style";
import {
  armWeight,
  connect,
  connectable,
  connects,
  disconnect,
  isArrow,
  isBoxDrawing,
  isCornerGlyph,
  isHorizontalLine,
  isStraightLine,
  isVerticalLine,
  styleOf,
} from "#asciiflow/client/characters";
import { Box } from "#asciiflow/client/common";
import { KEY_BACKSPACE, KEY_DELETE, UNICODE } from "#asciiflow/client/constants";
import { Direction } from "#asciiflow/client/direction";
import {
  boundingBox,
  BoxAttachment,
  cellsInBox,
  detectLineTip,
  detectWord,
  findBox,
  moveBoxWithAttachments,
  moveCells,
  traceBoxAttachments,
  traceLineFromTip,
} from "#asciiflow/client/draw/entity";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import {
  DrawMove,
  moveLineScratch,
  traceLineCells,
} from "#asciiflow/client/draw/move";
import { line } from "#asciiflow/client/draw/utils";
import {
  Layer,
  LayerView,
  adjacentCell,
  glyphLead,
} from "#asciiflow/client/layer";
import { snap } from "#asciiflow/client/snap";
import { IModifierKeys, store } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";

/**
 * Entity-aware selection / move tool.
 *
 * Grab rules (no modifier):
 *  - a box's empty interior   → move the whole box and its contents; attached
 *                               lines stay connected and reflow
 *  - a box border / line      → resize / move that line (DrawMove), as before
 *  - a free line tip          → extend / retract the line along its axis
 *  - a word (run of text)     → move the word
 *  - empty space              → rubber-band select
 *
 *  - shift-click an entity    → add it to the current selection (multi-select)
 */
export class DrawSelect extends AbstractDrawFunction {
  /** Bounding box of the current selection — kept for the view and copy/paste. */
  public selectBox: Box;

  /** Exact cells making up the current selection (what actually moves). */
  private selectedCells: Vector[] = [];

  // Rubber-band selection.
  private selecting = false;
  private selectAnchor: Vector;

  // Active move drag.
  private dragStart: Vector;
  private dragEnd: Vector;

  // Sub-tools / sub-modes.
  private moveTool: DrawMove;

  // Dragging a line tip: reshape the line like the line tool (free 2D + corners).
  private lineReshape: {
    cells: Vector[];
    anchor: Vector;
    isArrow: boolean;
    horizontalSegment: boolean;
    moved: boolean;
  };

  // When the selection is a single box, we move it with line reflow.
  private activeBox: Box;
  private attachments: BoxAttachment[] = [];

  // A press on a corner / junction / crossing. Not yet known whether the user
  // will click (select the whole box) or drag (adjust the adjacent border), so
  // the decision is deferred until the pointer moves or is released.
  private cornerPress: {
    start: Vector;
    lead: Vector;
    box: Box | null;
    /** A box corner resizes in both axes; a junction/crossing in drag axis. */
    twoD: boolean;
    /** Adjacent straight borders (for a corner resize). */
    vert: Vector | null;
    horiz: Vector | null;
    vertCells: Vector[] | null;
    horizCells: Vector[] | null;
    moved: boolean;
  } | null = null;

  // A press while Shift is held. Shift enters "selection only" mode: the press
  // must not drag a border or reshape a line. A click still adds the entity to
  // the selection, while a drag becomes a rubber-band instead.
  private shiftPress: {
    start: Vector;
    cells: Vector[] | null;
  } | null = null;

  start(position: Vector, modifierKeys: IModifierKeys) {
    const committed = store.currentCanvas.committed;
    const valueAt = (p: Vector) => committed.get(p);
    const lead = glyphLead(position, valueAt);
    const value = committed.get(lead);
    this.cornerPress = null;
    this.shiftPress = null;

    // Shift: pure selection mode. Defer the click-vs-drag decision to end()/
    // move() so Shift-dragging over a border never drags it.
    if (modifierKeys.shift) {
      this.shiftPress = {
        start: position,
        cells: this.entityAt(committed, lead),
      };
      return;
    }

    // Corner / junction / crossing (e.g. a box corner or a `┼` crossing):
    // a single click selects the whole box, while dragging from it adjusts the
    // adjacent border. This wins over moving an existing selection so a corner
    // drag always resizes instead of translating the box.
    if (isBoxDrawing(value) && !isArrow(value) && !isStraightLine(value)) {
      const twoD = isCornerGlyph(value);
      const vert = isVerticalLine(value)
        ? lead
        : this.findLinkedBorder(
            committed,
            lead,
            value,
            Direction.UP,
            Direction.DOWN,
            isVerticalLine
          );
      const horiz = isHorizontalLine(value)
        ? lead
        : this.findLinkedBorder(
            committed,
            lead,
            value,
            Direction.LEFT,
            Direction.RIGHT,
            isHorizontalLine
          );
      this.cornerPress = {
        start: position,
        lead,
        box: findBox(committed, lead),
        twoD,
        vert,
        horiz,
        vertCells: twoD && vert ? traceLineCells(committed, vert) : null,
        horizCells: twoD && horiz ? traceLineCells(committed, horiz) : null,
        moved: false,
      };
      this.moveTool = null;
      return;
    }

    // A straight border of a closed box stays resizable even when that box is
    // selected — otherwise dragging its edge would translate the selection by
    // plain cell steps instead of moving the border (breaking full-width glyph
    // alignment and attachments). Free lines inside a selection still move.
    if (
      isBoxDrawing(value) &&
      !isArrow(value) &&
      isStraightLine(value) &&
      findBox(committed, lead)
    ) {
      this.clearSelectionState();
      this.moveTool = new DrawMove();
      this.moveTool.start(lead);
      return;
    }

    // Drag the existing selection if grabbing inside it.
    if (
      this.selectedCells.length > 0 &&
      this.inSelection(position)
    ) {
      this.beginDrag(position);
      return;
    }

    // Free line tip → reshape the line from its anchor (like the line tool).
    const tip = detectLineTip(committed, position);
    if (tip) {
      const { cells, anchor } = traceLineFromTip(
        committed,
        tip.tip,
        tip.bodyDir
      );
      this.lineReshape = {
        cells,
        anchor,
        isArrow: tip.arrow != null,
        horizontalSegment: tip.axis === "horizontal",
        moved: false,
      };
      return;
    }

    // Word (text) → move it.
    const word = detectWord(committed, lead);
    if (word) {
      this.setSelection(word);
      this.beginDrag(position);
      return;
    }

    // A straight box edge or free line → resize / move that line.
    if (isBoxDrawing(value)) {
      this.moveTool = new DrawMove();
      this.moveTool.start(lead);
      return;
    }

    // Empty interior of a box → move the whole box and its contents.
    const box = findBox(committed, position);
    if (box) {
      // Select whole glyphs even before the first move: the right border of a
      // full-width box owns its continuation cell, which `findBox` does not
      // include.
      this.setSelection(
        cellsInBox(committed, this.coverWideGlyphs(box, committed))
      );
      this.activeBox = box;
      this.beginDrag(position);
      return;
    }

    // Empty space → rubber-band select.
    this.startSelect(position);
  }

  move(position: Vector, modifierKeys: IModifierKeys = {}) {
    if (this.lineReshape != null) {
      this.reshapeTip(position, modifierKeys);
    } else if (this.shiftPress != null) {
      // Shift + drag → rubber-band selection from the press point.
      if (position.equals(this.shiftPress.start)) {
        return;
      }
      const anchor = this.shiftPress.start;
      this.shiftPress = null;
      this.startSelect(anchor);
      this.moveSelect(position);
    } else if (this.cornerPress != null) {
      // A box corner resizes freely in both axes; other junctions/crossings
      // move the border along the drag axis. A click (never moved) is resolved
      // in end().
      if (this.cornerPress.twoD) {
        if (position.equals(this.cornerPress.start)) {
          return;
        }
        this.cornerPress.moved = true;
        store.currentCanvas.setScratchLayer(this.cornerDragScratch(position));
      } else {
        if (this.moveTool == null) {
          if (position.equals(this.cornerPress.start)) {
            return;
          }
          this.startBorderDrag(position);
        }
        if (this.moveTool != null) {
          this.moveTool.move(position);
        }
      }
    } else if (this.dragStart != null) {
      this.moveDrag(position);
    } else if (this.moveTool != null) {
      this.moveTool.move(position);
    } else if (this.selecting) {
      this.moveSelect(position);
    }
  }

  end() {
    if (this.lineReshape != null) {
      if (this.lineReshape.moved) {
        store.currentCanvas.commitScratch();
      } else {
        store.currentCanvas.clearScratch();
      }
      this.lineReshape = null;
    } else if (this.shiftPress != null) {
      // Shift-click (no drag): add the entity under the cursor to the selection.
      if (this.shiftPress.cells) {
        this.addToSelection(this.shiftPress.cells);
      }
      this.shiftPress = null;
    } else if (this.cornerPress != null) {
      if (this.cornerPress.twoD) {
        if (this.cornerPress.moved) {
          store.currentCanvas.commitScratch();
        } else if (this.cornerPress.box) {
          this.selectClosedBox(this.cornerPress.box);
        }
      } else if (this.moveTool != null) {
        this.moveTool.end();
        this.moveTool = null;
      } else if (this.cornerPress.box) {
        // A click (no drag) on a corner selects the whole box.
        this.selectClosedBox(this.cornerPress.box);
      }
      this.cornerPress = null;
    } else if (this.dragStart != null) {
      const delta = this.dragEnd.subtract(this.dragStart);
      const box = this.activeBox;
      store.currentCanvas.commitScratch();
      // Follow the content to its new home so it stays selected.
      if (box) {
        const moved = new Box(
          box.topLeft().add(delta),
          box.bottomRight().add(delta)
        );
        // The highlight covers whole glyphs, so a full-width border includes
        // its continuation cell on the right.
        const covered = this.coverWideGlyphs(
          moved,
          store.currentCanvas.committed
        );
        // Keep the whole rectangle highlighted (its content may not fill it),
        // and keep the cell list for cut/copy. Stay an active box for re-drags.
        this.selectedCells = cellsInBox(store.currentCanvas.committed, covered);
        this.selectBox = covered;
        this.activeBox = moved;
        store.currentCanvas.setSelection(covered);
      } else {
        this.setSelection(
          this.selectedCells.map((cell) => cell.add(delta)),
          /* keepScratch */ true
        );
      }
    } else if (this.moveTool != null) {
      this.moveTool.end();
      this.moveTool = null;
    } else if (this.selecting) {
      this.finishSelect();
    }
    this.dragStart = null;
    this.dragEnd = null;
    this.selecting = false;
  }

  /** Drop the selection (both the tool's record and the canvas highlight). */
  private clearSelectionState() {
    this.selectedCells = [];
    this.selectBox = undefined;
    this.activeBox = null;
    this.attachments = [];
    store.currentCanvas.clearSelection();
  }

  // -- corner click / border drag -------------------------------------------

  /**
   * Resize from a box corner: move the vertical border by the drag's x and the
   * horizontal border by the drag's y, so the corner follows the cursor in both
   * axes. Returns the combined scratch layer (a diff against committed).
   */
  private cornerDragScratch(target: Vector): Layer {
    const committed = store.currentCanvas.committed;
    store.currentCanvas.clearSelection();
    let working = committed;
    if (this.cornerPress.vert) {
      const first = moveLineScratch(working, this.cornerPress.vert, target);
      if (first && first.size() > 0) working = working.apply(first)[0];
    }
    if (this.cornerPress.horiz) {
      const cell = this.locateBorder(
        working,
        this.cornerPress.horizCells,
        isHorizontalLine
      );
      if (cell) {
        const second = moveLineScratch(working, cell, target);
        if (second && second.size() > 0) working = working.apply(second)[0];
      }
    }
    return diffLayer(committed, working);
  }

  /** Find a surviving cell of a traced border on the updated layer. */
  private locateBorder(
    layer: Layer,
    cells: Vector[] | null,
    predicate: (value: string) => boolean
  ): Vector | null {
    if (!cells) {
      return null;
    }
    const valueAt = (p: Vector) => layer.get(p);
    for (const cell of cells) {
      const lead = glyphLead(cell, valueAt);
      if (predicate(layer.get(lead) ?? "")) {
        return lead;
      }
    }
    return null;
  }

  /**
   * Turn a corner press into a border drag: pick the straight border that runs
   * in the drag direction (drag horizontally adjusts a vertical border, drag
   * vertically adjusts a horizontal border) and hand off to DrawMove.
   */
  private startBorderDrag(target: Vector) {
    const committed = store.currentCanvas.committed;
    const { start, lead } = this.cornerPress;
    const value = committed.get(lead);
    const valueAt = (p: Vector) => committed.get(p);
    const dx = target.x - start.x;
    const dy = target.y - start.y;
    let borderStart: Vector | null = null;
    if (Math.abs(dx) >= Math.abs(dy)) {
      // Horizontal drag → move a vertical border.
      if (isVerticalLine(value)) {
        borderStart = lead;
      } else {
        borderStart = this.findLinkedBorder(
          committed,
          lead,
          value,
          Direction.UP,
          Direction.DOWN,
          isVerticalLine
        );
      }
    } else {
      // Vertical drag → move a horizontal border.
      if (isHorizontalLine(value)) {
        borderStart = lead;
      } else {
        borderStart = this.findLinkedBorder(
          committed,
          lead,
          value,
          Direction.LEFT,
          Direction.RIGHT,
          isHorizontalLine
        );
      }
    }
    if (borderStart) {
      // A border resize invalidates any box highlight that was following the
      // old outline.
      this.clearSelectionState();
      this.moveTool = new DrawMove();
      this.moveTool.start(borderStart);
      this.moveTool.move(target);
    }
  }

  private findLinkedBorder(
    committed: Layer,
    lead: Vector,
    value: string,
    dirA: Direction,
    dirB: Direction,
    predicate: (value: string) => boolean
  ): Vector | null {
    const valueAt = (p: Vector) => committed.get(p);
    for (const dir of [dirA, dirB]) {
      if (!connects(value, dir)) continue;
      const neighbour = adjacentCell(lead, dir, valueAt);
      if (predicate(committed.get(neighbour))) {
        return neighbour;
      }
    }
    return null;
  }

  /** Select every cell of a closed box (click on a corner or border). */
  private selectClosedBox(box: Box) {
    const committed = store.currentCanvas.committed;
    const covered = this.coverWideGlyphs(box, committed);
    this.selectedCells = cellsInBox(committed, covered);
    this.selectBox = covered;
    this.activeBox = covered;
    this.attachments = [];
    store.currentCanvas.setSelection(covered);
  }


  // -- selection helpers ----------------------------------------------------

  /** Resolve the entity under a position into a set of cells, if any. */
  private entityAt(committed: Layer, position: Vector): Vector[] | null {
    const word = detectWord(committed, position);
    if (word) {
      return word;
    }
    const box = findBox(committed, position);
    if (box) {
      return cellsInBox(committed, this.coverWideGlyphs(box, committed));
    }
    return null;
  }

  private setSelection(cells: Vector[], keepScratch = false) {
    this.selectedCells = dedupe(cells);
    this.selectBox = boundingBox(this.selectedCells);
    // Any selection that isn't an explicit single box falls back to block move.
    this.activeBox = null;
    if (!keepScratch) {
      store.currentCanvas.clearScratch();
    }
    store.currentCanvas.setSelection(this.selectBox);
  }

  private addToSelection(cells: Vector[]) {
    this.setSelection([...this.selectedCells, ...cells]);
  }

  private inSelection(position: Vector) {
    // Only when a selection is actually live (it gets cleared on undo/redo).
    return (
      this.selectBox != null &&
      store.currentCanvas.selection != null &&
      this.selectBox.contains(position)
    );
  }

  private startSelect(position: Vector) {
    this.selecting = true;
    this.selectAnchor = position;
    this.selectBox = this.coverWideGlyphs(
      new Box(position, position),
      store.currentCanvas.committed
    );
    this.selectedCells = [];
    this.activeBox = null;
    store.currentCanvas.setSelection(this.selectBox);
  }

  private moveSelect(position: Vector) {
    // Expand the rectangle so neither vertical edge cuts through a wide glyph.
    this.selectBox = this.coverWideGlyphs(
      new Box(this.selectAnchor, position),
      store.currentCanvas.committed
    );
    store.currentCanvas.setSelection(this.selectBox);
  }

  /**
   * Expand a rectangle so it covers whole glyphs: the right edge includes the
   * continuation cell of a full-width glyph (so the highlight aligns to the
   * glyph's real width), and the left edge backs up to the glyph's lead cell.
   */
  private coverWideGlyphs(box: Box, layer: Layer): Box {
    let left = box.left();
    let right = box.right();
    let changed = true;
    while (changed) {
      changed = false;
      for (let y = box.top(); y <= box.bottom(); y++) {
        if (layer.get(new Vector(left, y)) === TRAIL) {
          left--;
          changed = true;
        }
        if (cellWidth(layer.get(new Vector(right, y))) === 2) {
          right++;
          changed = true;
        }
      }
    }
    return new Box(new Vector(left, box.top()), new Vector(right, box.bottom()));
  }

  private finishSelect() {
    this.selectedCells = cellsInBox(
      store.currentCanvas.committed,
      this.selectBox
    );
    // Treat the selection rectangle like a box: moving it reflows any lines
    // that cross its edge, and keeps the whole rectangle highlighted.
    this.activeBox = this.selectBox;
  }

  // -- move drag ------------------------------------------------------------

  private beginDrag(position: Vector) {
    this.dragStart = position;
    this.dragEnd = position;
    this.attachments = this.activeBox
      ? traceBoxAttachments(store.currentCanvas.committed, this.activeBox)
      : [];
  }

  private moveDrag(position: Vector) {
    this.dragEnd = position;
    const delta = this.dragEnd.subtract(this.dragStart);
    const committed = store.currentCanvas.committed;
    if (this.activeBox) {
      const scratch = moveBoxWithAttachments(
        committed,
        this.activeBox,
        this.attachments,
        delta
      );
      // Highlight whole glyphs at the new home: a full-width border includes
      // its continuation cell, so the selection aligns to the glyph's width.
      const covered = this.coverWideGlyphs(
        new Box(
          this.activeBox.topLeft().add(delta),
          this.activeBox.bottomRight().add(delta)
        ),
        scratch
      );
      store.currentCanvas.setScratchLayerWithSelection(scratch, covered);
    } else {
      const scratch = moveCells(committed, this.selectedCells, delta);
      store.currentCanvas.setScratchLayerWithSelection(
        scratch,
        boundingBox(this.selectedCells.map((cell) => cell.add(delta)))
      );
    }
  }

  // -- line tip reshape -----------------------------------------------------

  private reshapeTip(target: Vector, modifierKeys: IModifierKeys) {
    this.lineReshape.moved = true;
    const { cells, anchor, isArrow, horizontalSegment } = this.lineReshape;
    const committed = store.currentCanvas.committed;

    // A view of the canvas with the old line removed, so reconnection and
    // snapping don't latch onto the cells we're about to erase.
    const base = new Layer();
    base.map = new Map(committed.map);
    for (const cell of cells) {
      base.map.delete(cell.toString());
    }

    const layer = new Layer();
    for (const cell of cells) {
      layer.set(cell, "");
    }

    // Leave the pivot along the line's existing axis, then bend toward the
    // cursor — Alt/Ctrl/Shift flips it. This matches what you expect when
    // "turning" a line, rather than the generic line-tool heuristic.
    const chars = getBoxStyle(
      styleOf(committed.get(cells[0])) ?? "unicode"
    ).chars;
    // Full-width fonts draw the horizontal glyph across two cells: snap the
    // cursor column onto the same grid as the anchor so consecutive `─` tile
    // instead of landing on a continuation cell.
    const step = cellWidth(chars.lineHorizontal);
    const snapped = new Vector(
      anchor.x + Math.trunc((target.x - anchor.x) / step) * step,
      target.y
    );
    if (!anchor.equals(snapped)) {
      const flip = Boolean(modifierKeys.ctrl || modifierKeys.shift);
      const horizontalFirst = horizontalSegment !== flip;

      layer.setFrom(line(anchor, snapped, horizontalFirst, chars));
      if (isArrow) {
        layer.set(snapped, arrowFor(anchor, snapped, horizontalFirst));
      }

      // Connect the endpoints to their neighbours, then trim stray connections.
      const combined = new LayerView([base, layer]);
      const combinedAt = (p: Vector) => combined.get(p);
      const ends = isArrow ? [anchor] : [anchor, snapped];
      for (const pos of ends) {
        const incoming = Direction.ALL.filter((d) => {
          const neighbour = adjacentCell(pos, d, combinedAt);
          return (
            connects(combined.get(neighbour), d.opposite()) &&
            connectable(layer.get(pos), d)
          );
        });
        let value = layer.get(pos);
        for (const d of incoming) {
          const neighbour = adjacentCell(pos, d, combinedAt);
          value = connect(
            value,
            d,
            armWeight(combined.get(neighbour), d.opposite()) ?? undefined
          );
        }
        layer.set(
          pos,
          disconnect(
            value,
            Direction.ALL.filter((d) => !incoming.includes(d))
          )
        );
      }
    }

    layer.setFrom(snap(layer, base));
    store.currentCanvas.setScratchLayer(layer);
    store.currentCanvas.clearSelection();
  }

  // -- cursor ---------------------------------------------------------------

  getCursor(position: Vector, modifierKeys: IModifierKeys) {
    const committed = store.currentCanvas.committed;
    if (this.selectedCells.length > 0 && this.inSelection(position)) {
      return "move";
    }
    const lead = glyphLead(position, (p) => committed.get(p));
    const value = committed.get(lead);
    if (detectLineTip(committed, position)) {
      return "crosshair";
    }
    if (detectWord(committed, lead)) {
      return "move";
    }
    // Box border / line → resize cursor; empty interior of a box → move.
    if (isBoxDrawing(value)) {
      return new DrawMove().getCursor(lead);
    }
    if (findBox(committed, position)) {
      return "move";
    }
    return "default";
  }

  // -- clipboard / keyboard (used by app.tsx) -------------------------------

  /** Erases the selected content (called from the native cut event). */
  cutSelection() {
    if (this.selectedCells.length === 0) {
      return;
    }
    const layer = new Layer();
    for (const cell of this.selectedCells) {
      layer.set(cell, "");
    }
    layer.setFrom(snap(layer, store.currentCanvas.committed));
    store.currentCanvas.setScratchLayer(layer);
    store.currentCanvas.commitScratch();
  }

  handleKey(value: string) {
    if (value === KEY_BACKSPACE || value === KEY_DELETE) {
      this.cutSelection();
    }
  }

  /** Switching into the select tool: take over the highlighted box. */
  adoptSelection(selection: Box) {
    const committed = store.currentCanvas.committed;
    const box = this.coverWideGlyphs(selection, committed);
    this.selectBox = box;
    this.selectedCells = cellsInBox(committed, box);
    this.activeBox = box;
    this.attachments = [];
    store.currentCanvas.setSelection(box);
  }

  /** The drawing was re-flowed (font switch): refit the box we hold. */
  onReflow() {
    const selection = store.currentCanvas.selection;
    if (!this.selectBox || !selection) return;
    const committed = store.currentCanvas.committed;
    this.selectBox = selection;
    this.selectedCells = cellsInBox(committed, selection);
    this.activeBox = selection;
    this.attachments = [];
  }

  /** Switching away from the select tool — drop the selection and any state. */
  cleanup() {
    this.selectedCells = [];
    this.selectBox = undefined;
    this.activeBox = null;
    this.attachments = [];
    this.lineReshape = null;
    this.moveTool = null;
    this.cornerPress = null;
    this.shiftPress = null;
    this.dragStart = null;
    this.dragEnd = null;
    this.selecting = false;
    store.currentCanvas.clearSelection();
    store.currentCanvas.clearScratch();
  }
}

function arrowFor(start: Vector, end: Vector, horizontalFirst: boolean) {
  if (end.x === start.x) {
    return end.y < start.y ? UNICODE.arrowUp : UNICODE.arrowDown;
  }
  if (end.y === start.y) {
    return end.x < start.x ? UNICODE.arrowLeft : UNICODE.arrowRight;
  }
  if (horizontalFirst) {
    return end.y < start.y ? UNICODE.arrowUp : UNICODE.arrowDown;
  }
  return end.x > start.x ? UNICODE.arrowRight : UNICODE.arrowLeft;
}

/** Scratch layer holding the difference between `base` and `next`. */
function diffLayer(base: Layer, next: Layer): Layer {
  const diff = new Layer();
  const keys = new Set<string>([...base.map.keys(), ...next.map.keys()]);
  for (const key of keys) {
    const position = Vector.fromString(key);
    const before = base.get(position);
    const after = next.get(position);
    if (before === after) continue;
    // Continuation cells follow their lead glyph; skip them here.
    if (before === TRAIL || after === TRAIL) continue;
    diff.set(position, after ?? "");
  }
  return diff;
}

function dedupe(cells: Vector[]): Vector[] {
  const seen = new Set<string>();
  const result: Vector[] = [];
  for (const cell of cells) {
    const key = cell.toString();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(cell);
    }
  }
  return result;
}
