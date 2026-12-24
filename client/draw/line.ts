import { getBoxStyle } from "#asciiflow/client/box_style";
import {
  armWeight,
  connect,
  connectable,
  connects,
  disconnect,
} from "#asciiflow/client/characters";
import { Direction } from "#asciiflow/client/direction";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { line } from "#asciiflow/client/draw/utils";
import { Layer, LayerView, adjacentCell } from "#asciiflow/client/layer";
import { cellWidth } from "#asciiflow/client/width";
import { cellContext } from "#asciiflow/client/render_layer";
import { snap } from "#asciiflow/client/snap";
import { IModifierKeys, store } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";

export class DrawLine extends AbstractDrawFunction {
  private startPosition: Vector;
  private endPosition: Vector;

  constructor(private isArrow: boolean) {
    super();
  }

  start(position: Vector, modifierKeys: IModifierKeys) {
    this.startPosition = position;
    this.endPosition = position;
    this.draw(modifierKeys);
  }

  move(position: Vector, modifierKeys: IModifierKeys) {
    this.endPosition = position;
    this.draw(modifierKeys);
  }

  draw(modifierKeys: IModifierKeys) {
    if (!this.startPosition || !this.endPosition) {
      return;
    }
    const layer = new Layer();
    // Try to infer line orientation.
    const characters = getBoxStyle(store.boxStyle).chars;
    const startContext = cellContext(
      this.startPosition,
      store.currentCanvas.committed
    );
    const endContext = cellContext(
      this.endPosition,
      store.currentCanvas.committed
    );

    const horizontalStart =
      (startContext.up && startContext.down) ||
      (startContext.leftup && startContext.leftdown) ||
      (startContext.rightup && startContext.rightdown);

    const verticalEnd =
      (endContext.left && endContext.right) ||
      (endContext.leftup && endContext.rightup) ||
      (endContext.leftdown && endContext.rightdown);

    const horizontalFirst =
      (horizontalStart || verticalEnd) !==
      (modifierKeys.ctrl || modifierKeys.shift);

    // Full-width fonts draw the line glyphs across two cells: align the end to
    // that step so consecutive glyphs tile (a horizontal leg starts at
    // `start.x`). Vertical-only lines keep their column unchanged.
    const step = cellWidth(characters.lineHorizontal);
    const endPosition = new Vector(
      this.startPosition.x +
        Math.trunc((this.endPosition.x - this.startPosition.x) / step) * step,
      this.endPosition.y
    );

    layer.setFrom(
      line(this.startPosition, endPosition, horizontalFirst, characters)
    );

    if (this.isArrow) {
      layer.set(
        endPosition,
        (() => {
          if (endPosition.x === this.startPosition.x) {
            return endPosition.y < this.startPosition.y
              ? characters.arrowUp
              : characters.arrowDown;
          }
          if (endPosition.y === this.startPosition.y) {
            return endPosition.x < this.startPosition.x
              ? characters.arrowLeft
              : characters.arrowRight;
          }
          if (horizontalFirst) {
            return endPosition.y < this.startPosition.y
              ? characters.arrowUp
              : characters.arrowDown;
          } else {
            return endPosition.x > this.startPosition.x
              ? characters.arrowRight
              : characters.arrowLeft;
          }
        })()
      );
    }
    // Start or end characters may not just be lines, if adjacent cells have any incoming connections
    // then we connect to them, and then remove any unnecessary connections (if possible).
    const combined = new LayerView([store.currentCanvas.committed, layer]);
    const combinedAt = (position: Vector) => combined.get(position);
    for (const position of this.isArrow
      ? [this.startPosition]
      : [this.startPosition, endPosition]) {
      const incomingConnections = Direction.ALL.filter(
        (direction) =>
          connects(
            combined.get(adjacentCell(position, direction, combinedAt)),
            direction.opposite()
          ) && connectable(layer.get(position), direction)
      );
      let value = layer.get(position);
      for (const direction of incomingConnections) {
        const neighbour = combined.get(
          adjacentCell(position, direction, combinedAt)
        );
        value = connect(
          value,
          direction,
          armWeight(neighbour, direction.opposite()) ?? undefined
        );
      }
      layer.set(
        position,
        disconnect(
          value,
          Direction.ALL.filter(
            (direction) => !incomingConnections.includes(direction)
          )
        )
      );
    }

    layer.setFrom(snap(layer, store.currentCanvas.committed));

    store.currentCanvas.setScratchLayer(layer);
  }

  end() {
    store.currentCanvas.commitScratch();
    this.startPosition = null;
    this.endPosition = null;
  }

  handleKey(_: string, modifierKeys: IModifierKeys) {
    this.draw(modifierKeys);
  }

  getCursor() {
    return "crosshair";
  }
}
