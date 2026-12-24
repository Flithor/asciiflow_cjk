import { getBoxStyle } from "#asciiflow/client/box_style";
import { Box } from "#asciiflow/client/common";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { Layer } from "#asciiflow/client/layer";
import { snap } from "#asciiflow/client/snap";
import { store } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";
import { cellWidth } from "#asciiflow/client/width";

export class DrawBox extends AbstractDrawFunction {
  private startPosition: Vector;

  start(position: Vector) {
    this.startPosition = position;
  }

  move(position: Vector) {
    const layer = new Layer();
    const box = new Box(this.startPosition, position);
    const characters = getBoxStyle(store.boxStyle).chars;

    // Full-width fonts draw box glyphs across two cells, so align the box to the
    // step of the line glyph: consecutive `─` tile instead of each one erasing
    // the previous glyph's continuation cell.
    const step = cellWidth(characters.lineHorizontal);
    const left = box.left();
    const right = left + Math.trunc((box.right() - left) / step) * step;
    const top = box.top();
    const bottom = box.bottom();

    if (right != left) {
      for (let x = left; x <= right; x += step) {
        layer.set(new Vector(x, top), characters.lineHorizontal);
        layer.set(new Vector(x, bottom), characters.lineHorizontal);
      }
    }
    if (top != bottom) {
      for (let y = top; y <= bottom; y++) {
        layer.set(new Vector(left, y), characters.lineVertical);
        layer.set(new Vector(right, y), characters.lineVertical);
      }
    }

    if (left != right && top != bottom) {
      layer.set(new Vector(left, top), characters.cornerTopLeft);
      layer.set(new Vector(right, top), characters.cornerTopRight);
      layer.set(new Vector(right, bottom), characters.cornerBottomRight);
      layer.set(new Vector(left, bottom), characters.cornerBottomLeft);
    }

    // Connect the box to any adjacent lines/boxes (and tidy the junctions),
    // the same way the line tool snaps.
    layer.setFrom(snap(layer, store.currentCanvas.committed));

    store.currentCanvas.setScratchLayer(layer);
  }

  end() {
    store.currentCanvas.commitScratch();
  }

  getCursor() {
    return "crosshair";
  }
}
