import { cellWidth, graphemes } from "#asciiflow/client/width";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { Layer } from "#asciiflow/client/layer";
import { store } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";

export class DrawFreeform extends AbstractDrawFunction {
  private currentLayer: Layer;

  start(position: Vector) {
    this.currentLayer = new Layer();
    this.currentLayer.set(position, store.freeformCharacter);
    store.currentCanvas.setScratchLayer(this.currentLayer);
  }

  move(position: Vector) {
    // Keep adjacent pointer events from splitting the previous stamp.
    if (cellWidth(store.freeformCharacter) === 2 &&
        (this.currentLayer.has(position) || this.currentLayer.has(position.right()))) {
      return;
    }
    [this.currentLayer] = new Layer().apply(this.currentLayer);
    this.currentLayer.set(position, store.freeformCharacter);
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
}
