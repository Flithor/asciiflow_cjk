import { cellWidth, graphemes } from "#asciiflow/client/width";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { Layer } from "#asciiflow/client/layer";
import { store } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";

/**
 * The freeform brush value that acts as an eraser: a plain space clears the
 * cells it passes over (including a wide glyph's continuation cell) instead of
 * stamping a visible character.
 */
export const ERASER_CHARACTER = " ";

/** Whether the freeform brush is currently in eraser mode. */
export function isEraserCharacter(value: string): boolean {
  return value === ERASER_CHARACTER;
}

export class DrawFreeform extends AbstractDrawFunction {
  private currentLayer: Layer;

  start(position: Vector) {
    this.currentLayer = new Layer();
    this.stamp(position);
    store.currentCanvas.setScratchLayer(this.currentLayer);
  }

  move(position: Vector) {
    // Keep adjacent pointer events from splitting the previous stamp.
    if (!this.isEraser() &&
        cellWidth(store.freeformCharacter) === 2 &&
        (this.currentLayer.has(position) || this.currentLayer.has(position.right()))) {
      return;
    }
    // Copy the stamps collected so far. Do NOT use `Layer.apply` here: it treats
    // an erase as a deletion, so cloning through it would drop every cell the
    // stroke has already erased (only the last cell would survive). An eraser
    // stroke must keep the whole erased path.
    const next = new Layer();
    next.map = new Map(this.currentLayer.map);
    this.currentLayer = next;
    this.stamp(position);
    store.currentCanvas.setScratchLayer(this.currentLayer);
  }

  end() {
    store.currentCanvas.commitScratch();
  }

  getCursor(position: Vector) {
    return "crosshair";
  }

  handleKey(value: string) {
    if (value && !/[\x00-\x1f\x7f]/.test(value) &&
        graphemes(value).next().value === value) {
      store.setFreeformCharacter(value);
    }
  }

  private isEraser(): boolean {
    return isEraserCharacter(store.freeformCharacter);
  }

  private stamp(position: Vector) {
    // The eraser clears the cell (empty value → deleted from the layer on
    // commit, and its wide-glyph partner is cleared with it).
    this.currentLayer.set(
      position,
      this.isEraser() ? "" : store.freeformCharacter
    );
  }
}
