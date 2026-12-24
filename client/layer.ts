import { cellWidth, TRAIL } from "#asciiflow/client/width";
import {
  armWeight,
  connects,
  isArrow,
  isBoxDrawing,
  lineGlyphForWeight,
} from "#asciiflow/client/characters";
import { Direction } from "#asciiflow/client/direction";
import { LegacyRenderLayer } from "#asciiflow/client/render_layer";
import { layerToText, textToLayer } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";

export interface ILayerView {
  get(position: Vector): string;
  keys(): Vector[];
  entries(): [Vector, string][];
}

/**
 * Neighbouring cell in `direction` for the variable-width grid.
 *
 * A wide glyph (CJK ideograph, full-width box drawing in CJK fonts, emoji) owns
 * its cell plus the following TRAIL cell. Stepping one cell to the right would
 * land on that TRAIL, so grid walkers use this helper instead of
 * `position.add(direction)`. Vertical neighbours stay in the same column.
 */
export function adjacentCell(
  position: Vector,
  direction: Direction,
  valueAt: (position: Vector) => string | null
): Vector {
  if (direction === Direction.RIGHT) {
    const value = valueAt(position);
    const width = value && value !== TRAIL ? cellWidth(value) : 1;
    return new Vector(position.x + width, position.y);
  }
  if (direction === Direction.LEFT) {
    const left = position.left();
    return valueAt(left) === TRAIL ? left.left() : left;
  }
  return position.add(direction);
}

/** Lead cell of the glyph occupying `position` (TRAIL resolves to its left). */
export function glyphLead(
  position: Vector,
  valueAt: (position: Vector) => string | null
): Vector {
  return valueAt(position) === TRAIL ? position.left() : position;
}

/** A box-drawing glyph that continues horizontally (─, corners, tees, ┼). */
function isHorizontalBox(value: string): boolean {
  return (
    isBoxDrawing(value) &&
    !isArrow(value) &&
    (connects(value, Direction.LEFT) || connects(value, Direction.RIGHT))
  );
}

/**
 * Re-flow a layer after the character width classification changed (font
 * switch).
 *
 * Text glyphs:
 *  - wide → half: the freed continuation cell becomes a blank placeholder, so
 *    the rest of the row keeps its columns;
 *  - half → wide: the rest of the row is pushed right (an adjacent blank
 *    placeholder is absorbed instead).
 *
 * Box-drawing glyphs keep diagrams continuous:
 *  - wide → half: a glyph that connects to the right fills its freed cell with
 *    a horizontal line (─), so the line keeps its length instead of a hole;
 *    other glyphs leave a blank placeholder;
 *  - half → wide: a vertical (│-like) glyph pushes non-blank content to its
 *    right, while a run of horizontal glyphs is re-tiled on the two-cell grid
 *    — first and last glyph (the corners) are kept, surplus glyphs removed.
 *    A border pushed out by the text in one row keeps that column for the whole
 *    box: all rows and the horizontal edges stretch to it, so the rectangle
 *    stays aligned instead of turning ragged.
 */
export function reflowLayer(layer: Layer): void {
  const rows = new Map<number, Map<number, string>>();
  for (const [key, value] of layer.map) {
    const position = Vector.fromString(key);
    let row = rows.get(position.y);
    if (!row) {
      row = new Map();
      rows.set(position.y, row);
    }
    row.set(position.x, value);
  }
  // Box glyphs that become full-width are aligned to a shared two-cell grid so
  // every row of a box lands on the same columns (corners and sides agree).
  let gridOrigin = Infinity;
  for (const [, row] of rows) {
    for (const x of row.keys()) {
      if (x < gridOrigin) gridOrigin = x;
    }
  }
  const alignToGrid = (x: number) =>
    gridOrigin + 2 * Math.floor((x - gridOrigin) / 2);
  /** Smallest grid position at or after `x`. */
  const alignUp = (x: number) =>
    gridOrigin + 2 * Math.ceil((x - gridOrigin) / 2);

  type Token = { x: number; value: string; wasWide: boolean };
  const tokensByRow = new Map<number, Token[]>();
  for (const [y, row] of rows) {
    const xs = [...row.keys()].sort((a, b) => a - b);
    const tokens: Token[] = [];
    for (const x of xs) {
      const value = row.get(x);
      if (value === TRAIL) continue;
      tokens.push({ x, value, wasWide: row.get(x + 1) === TRAIL });
    }
    tokensByRow.set(y, tokens);
  }

  /**
   * Lay out one row. `borderColumns` maps an original vertical-border column to
   * the column every row of that box must use; `nextBorderColumns` collects the
   * columns this pass needs (the widest requirement wins).
   */
  const layoutRow = (
    y: number,
    tokens: Token[],
    borderColumns: Map<number, number>,
    nextBorderColumns: Map<number, number>,
    write: (x: number, y: number, value: string) => void
  ) => {
    const writeGlyph = (x: number, value: string) => {
      write(x, y, value);
      if (cellWidth(value) === 2) write(x + 1, y, TRAIL);
    };
    const recordBorder = (column: number, x: number) => {
      const previous = nextBorderColumns.get(column);
      if (previous === undefined || x > previous) {
        nextBorderColumns.set(column, x);
      }
    };
    let shift = 0;
    let previousEnd = -Infinity;
    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const value = token.value;
      const width = cellWidth(value);
      const box = isBoxDrawing(value) && !isArrow(value);

      // A blank placeholder that no longer fits is absorbed instead of pushed
      // (e.g. the placeholder left behind by an earlier wide → half switch).
      if (value === " " && previousEnd > token.x + shift) {
        continue;
      }

      if (width === 2 && isHorizontalBox(value)) {
        // Re-tile the contiguous run of horizontal box glyphs on the two-cell
        // grid: keep first and last glyph (the corners), drop the surplus.
        // The run spans from the left border column to the right border column
        // — including a column a box border was pushed out to by its content,
        // in which case the extra slots are filled with the run's inner glyph.
        let end = i;
        while (
          end + 1 < tokens.length &&
          tokens[end + 1].x === tokens[end].x + 1 &&
          isHorizontalBox(tokens[end + 1].value)
        ) {
          end++;
        }
        const lastToken = tokens[end];
        let startX = borderColumns.get(token.x) ?? alignToGrid(token.x);
        // Never overlap the glyph before the run — a wide character (text) that
        // ends right against it keeps its two cells, so the run moves out to
        // the next slot instead of eating its continuation cell.
        if (startX < previousEnd) {
          startX = alignUp(previousEnd);
        }
        const endX = Math.max(
          startX,
          borderColumns.get(lastToken.x) ?? alignToGrid(lastToken.x)
        );
        const slots = Math.floor((endX - startX) / 2);
        const inner =
          end - i >= 1
            ? tokens[i + 1].value
            : lineGlyphForWeight(
                armWeight(token.value, Direction.RIGHT) ?? "light",
                true
              );
        for (let k = 0; k <= slots; k++) {
          // First and last slot keep the run's end glyphs (the corners); a
          // single-slot run keeps the first one, so the corner is not replaced
          // by the glyph that follows it.
          const source =
            k === 0
              ? token.value
              : k === slots
              ? lastToken.value
              : i + k * 2 < end
              ? tokens[i + k * 2].value
              : inner;
          writeGlyph(startX + k * 2, source);
        }
        shift = Math.max(shift, startX - token.x);
        previousEnd = startX + slots * 2 + 2;
        i = end;
        continue;
      }

      let x = token.x + shift;
      if (width === 2 && box) {
        // Box glyphs stay on their own column grid; pushed text before them
        // must not drag a box border off the columns used by the other rows.
        // Only move right when the content actually collides with the border.
        x = borderColumns.get(token.x) ?? alignToGrid(token.x);
        if (x < previousEnd) {
          x = alignUp(previousEnd);
        }
        // A vertical border publishes the column it had to take, so every row
        // of the box (and its horizontal edges) stretches to match.
        if (!isHorizontalBox(value)) {
          recordBorder(token.x, x);
        }
      }
      if (x < previousEnd) {
        shift += previousEnd - x;
        x = previousEnd;
      }

      if (width === 2) {
        // Absorb an adjacent blank placeholder instead of pushing it along.
        const nextToken = tokens[i + 1];
        if (
          nextToken &&
          nextToken.value === " " &&
          nextToken.x + shift === x + 1
        ) {
          i++;
        }
        writeGlyph(x, value);
      } else {
        write(x, y, value);
        // Freed continuation cell: keep a horizontal line continuous, else
        // leave a blank placeholder so the rest of the row keeps its columns.
        // Nothing follows on the row → no placeholder, it would only widen the
        // drawing by a column that holds nothing.
        if (token.wasWide && tokens[i + 1]) {
          write(
            x + 1,
            y,
            box && connects(value, Direction.RIGHT)
              ? lineGlyphForWeight(
                  armWeight(value, Direction.RIGHT) ?? "light",
                  true
                )
              : " "
          );
        }
      }
      previousEnd = Math.max(previousEnd, x + width);
    }
  };

  // Iterate to a fixed point: the first pass discovers the column each border
  // needs, later passes lay every row out with those shared columns.
  let borderColumns = new Map<number, number>();
  let placements: Array<{ x: number; y: number; value: string }> = [];
  for (let pass = 0; pass < 4; pass++) {
    const nextBorderColumns = new Map<number, number>();
    const out: Array<{ x: number; y: number; value: string }> = [];
    const write = (x: number, y: number, value: string) =>
      out.push({ x, y, value });
    for (const [y, tokens] of tokensByRow) {
      layoutRow(y, tokens, borderColumns, nextBorderColumns, write);
    }
    const stable =
      nextBorderColumns.size === borderColumns.size &&
      [...nextBorderColumns].every(
        ([column, x]) => borderColumns.get(column) === x
      );
    placements = out;
    borderColumns = nextBorderColumns;
    if (stable) break;
  }

  const next = new Map<string, string>();
  for (const { x, y, value } of placements) {
    next.set(new Vector(x, y).toString(), value);
  }
  layer.map = next;
}

interface ILayerJSON {
  version: number;
  erased?: string[];
  x: number;
  y: number;
  text: string;
}
export class Layer implements ILayerView {
  public static serialize(value: Layer) {
    // Plain text loses explicit deletions in persisted undo/redo layers.
    const erased: string[] = [];
    for (const [key, glyph] of value.map) {
      if (glyph === "" || glyph === " ") erased.push(key);
    }
    // Most efficient format seems to be to just store the drawing as plain text with an offset.
    return JSON.stringify({
      version: 2,
      erased: erased.length ? erased : undefined,
      x: value
        .entries()
        .reduce((acc, [key]) => Math.min(acc, key.x), Number.MAX_SAFE_INTEGER),
      y: value
        .entries()
        .reduce((acc, [key]) => Math.min(acc, key.y), Number.MAX_SAFE_INTEGER),
      text: layerToText(value),
    } as ILayerJSON);
  }

  public static deserialize(value: string) {
    const object = JSON.parse(value) as ILayerJSON;
    // The original version of the serialized layer did not have a version number.
    if (!object.version) {
      const fixedLayer = new Layer();
      const legacyRenderedLayer = new LegacyRenderLayer(
        textToLayer(object.text, new Vector(object.x, object.y))
      );
      fixedLayer.setFrom(legacyRenderedLayer);
      return fixedLayer;
    }
    const layer = textToLayer(object.text, new Vector(object.x, object.y));
    for (const key of object.erased || []) layer.map.set(key, "");
    return layer;
  }

  public entries() {
    return this.keys().map((key) => [key, this.get(key)] as [Vector, string]);
  }
  public map = new Map<string, string>();

  public delete(position?: Vector) {
    const other = this.partner(position);
    if (other) this.map.delete(other.toString());
    this.map.delete(position.toString());
  }

  partner(position: Vector, value = this.get(position)) {
    if (value === TRAIL) return position.left();
    return cellWidth(value) === 2 ? position.right() : null;
  }

  public clear() {
    this.map.clear();
  }

  public set(position: Vector, value: string) {
    // Copying a lead cell already creates its continuation.
    if (value === TRAIL) return;
    const put = (p: Vector, v: string) => {
      const other = this.partner(p);
      if (other) this.map.set(other.toString(), "");
      this.map.set(p.toString(), v);
    };
    put(position, value);
    if (cellWidth(value) === 2) put(position.right(), TRAIL);
  }

  public setFrom(layer: ILayerView) {
    for (const [key, value] of layer.entries()) {
      this.set(key, value);
    }
  }

  public get(position: Vector) {
    const key = position.toString();
    return this.map.has(key) ? this.map.get(position.toString()) : null;
  }

  public has(position: Vector) {
    return this.map.has(position.toString());
  }

  public keys(): Vector[] {
    return [...this.map.keys()].map((key) => Vector.fromString(key));
  }

  public size() {
    return this.map.size;
  }

  /**
   * Applies another layer to this layer, and returns the new layer and a layer that can be applied to undo the operation.
   */
  public apply(otherLayer: Layer): [Layer, Layer] {
    const newLayer = new Layer();
    newLayer.map = new Map(this.map.entries());
    const undoLayer = new Layer();
    // Remove both halves of overwritten glyphs before placing any new ones.
    // Capture the original cells once, even for overlapping moves.
    const touched = new Set(otherLayer.map.keys());
    for (const key of otherLayer.map.keys()) {
      if (!this.map.has(key)) continue;
      const other = this.partner(Vector.fromString(key));
      if (other) touched.add(other.toString());
    }
    for (const key of touched) {
      const oldValue = this.map.get(key);
      const next = otherLayer.map.get(key);
      if (!next || next === " ") newLayer.map.delete(key);
      else newLayer.map.set(key, next);
      if (oldValue !== newLayer.map.get(key)) {
        undoLayer.map.set(key, oldValue || "");
      }
    }
    // Two different wide characters can share an unchanged continuation.
    for (const [key, value] of undoLayer.map) {
      if (cellWidth(value) === 2) {
        undoLayer.map.set(Vector.fromString(key).right().toString(), TRAIL);
      }
    }
    return [newLayer, undoLayer];
  }
}

export class LayerView implements ILayerView {
  public constructor(private layers: Layer[]) {}

  keys(): Vector[] {
    const keys = new Set<string>();
    for (const layer of this.layers) {
      [...layer.map.keys()].forEach((key) => keys.add(key));
    }
    return [...keys].map((key) => Vector.fromString(key));
  }

  get(position: Vector): string {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const layer = this.layers[i];
      if (layer.has(position)) {
        const val = layer.get(position);
        if (!val || val === " ") return null;
        const partner = layer.partner(position, val);
        if (partner) {
          for (let j = i + 1; j < this.layers.length; j++) {
            if (this.layers[j].has(partner)) return null;
          }
        }
        return val;
      }
    }
    return null;
  }

  public entries() {
    return this.keys().map((key) => [key, this.get(key)] as [Vector, string]);
  }
}
