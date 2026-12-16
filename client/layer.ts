import { cellWidth, TRAIL } from "#asciiflow/client/width";
import { LegacyRenderLayer } from "#asciiflow/client/render_layer";
import { layerToText, textToLayer } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";

export interface ILayerView {
  get(position: Vector): string;
  keys(): Vector[];
  entries(): [Vector, string][];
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
