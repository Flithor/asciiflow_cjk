import { Box } from "#asciiflow/client/common";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { Layer, LayerView } from "#asciiflow/client/layer";
import { store, IModifierKeys } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";
import { writeText } from "#asciiflow/client/text_utils";
import { TRAIL } from "#asciiflow/client/width";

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
    store.currentCanvas.setSelection(new Box(position, position));
  }

  getCursor() {
    return "text";
  }

  insert(value: string) {
    if (!this.currentPosition) return;
    const start = this.lead(this.currentPosition);
    this.place(writeText(this.textLayer, value, start, true));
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
        this.textLayer.set(p, " ");
        break;
      case "<left>":
        p = this.lead(p.left());
        break;
      case "<right>":
        p = p.right();
        if (this.lead(p).x !== p.x) p = p.right();
        break;
      case "<up>":
        p = this.lead(p.up());
        break;
      case "<down>":
        p = this.lead(p.down());
        break;
      default:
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
