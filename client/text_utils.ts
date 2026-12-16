import { cellWidth, graphemes, TRAIL } from "#asciiflow/client/width";
import { Box } from "#asciiflow/client/common";
import { ILayerView, Layer } from "#asciiflow/client/layer";
import { Vector } from "#asciiflow/client/vector";

export function layerToText(layer: ILayerView, box?: Box) {
  if (layer.keys().length === 0) {
    return "";
  }
  if (!box) {
    // Find the first/last cells in the diagram so we don't output everything.
    const start = new Vector(Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER);
    const end = new Vector(Number.MIN_SAFE_INTEGER, Number.MIN_SAFE_INTEGER);

    layer.keys().forEach((position) => {
      start.x = Math.min(start.x, position.x);
      start.y = Math.min(start.y, position.y);
      end.x = Math.max(end.x, position.x);
      end.y = Math.max(end.y, position.y);
    });
    box = new Box(start, end);
  }

  const lineArrays = [
    ...new Array(box.bottomRight().y - box.topLeft().y + 1),
  ].map((x) =>
    [...new Array(box.bottomRight().x - box.topLeft().x + 1)].fill(" ")
  ) as string[][];

  layer
    .entries()
    .filter(([key, value]) => box.contains(key) && !!value)
    .forEach(([key, value]) => {
      if (value === TRAIL) {
        value = "";
      } else if (value.charCodeAt(0) < 32 || value.charCodeAt(0) == 127) {
        // Every ascii value below 32 is control, and 127 is DEL.
        // Allow everything else and any unicode characters if they happen to be in the string.
        value = " ";
      }
      lineArrays[key.y - box.topLeft().y][key.x - box.topLeft().x] = value;
    });
  return lineArrays
    .map((lineValues) => lineValues.reduce((acc, curr) => acc + curr, ""))
    .join("\n");
}

/** Import skips blank cells. Typed spaces must overwrite existing content. */
export function writeText(layer: Layer, value: string, start: Vector, overwriteSpaces: boolean) {
  let p = start;
  const lines = value.replace(/\r\n?/g, "\n").split("\n");
  for (const [i, line] of lines.entries()) {
    if (i) p = new Vector(start.x, p.y + 1);
    for (const char of graphemes(line)) {
      const code = char.charCodeAt(0);
      const glyph = code < 32 || code === 127 ? " " : char;
      if (overwriteSpaces || glyph !== " ") layer.set(p, glyph);
      p = new Vector(p.x + cellWidth(glyph), p.y);
    }
  }
  return p;
}

export function textToLayer(value: string, offset = new Vector(0, 0)) {
  const layer = new Layer();
  writeText(layer, value, offset, false);
  return layer;
}
