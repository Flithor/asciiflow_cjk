import { Box } from "#asciiflow/client/common";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { Layer } from "#asciiflow/client/layer";
import {
  generateLoremLines,
  getLoremLanguage,
  loadLoremBank,
} from "#asciiflow/client/lorem";
import { store } from "#asciiflow/client/store";
import { writeText } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";

/**
 * Lorem ipsum text tool: drag out a rectangle and fill it with generated
 * placeholder text, wrapped to the rectangle's width and height.
 */
export class DrawLorem extends AbstractDrawFunction {
  private anchor: Vector;
  private fillBox: Box;

  start(position: Vector) {
    this.anchor = position;
    this.fillBox = new Box(position, position);
    store.currentCanvas.setSelection(this.fillBox);
  }

  move(position: Vector) {
    if (!this.anchor) return;
    this.fillBox = new Box(this.anchor, position);
    store.currentCanvas.setSelection(this.fillBox);
  }

  end() {
    const box = this.fillBox;
    this.anchor = null;
    this.fillBox = null;
    if (box) void this.fill(box);
  }

  private async fill(box: Box) {
    const language = getLoremLanguage(store.loremLanguage);
    const bank = await loadLoremBank(language.code);
    const width = box.right() - box.left() + 1;
    const height = box.bottom() - box.top() + 1;
    const lines = generateLoremLines(language, bank, width, height);
    const layer = new Layer();
    writeText(layer, lines.join("\n"), box.topLeft(), true);
    store.currentCanvas.setScratchLayer(layer);
    store.currentCanvas.commitScratch();
    store.currentCanvas.setSelection(box);
  }

  getCursor() {
    return "crosshair";
  }

  adoptSelection(selection: Box) {
    store.currentCanvas.setSelection(selection);
  }

  cleanup() {
    this.anchor = null;
    this.fillBox = null;
  }
}
