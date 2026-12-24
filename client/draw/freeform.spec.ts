// Must be first import: shims localStorage and window for Node.js.
import "#asciiflow/testing/test_setup";

import {
  DrawingId,
  store,
  ToolMode,
  useAppStore,
} from "#asciiflow/client/store/index";
import { layerToText, textToLayer } from "#asciiflow/client/text_utils";
import { updateWidthMetrics } from "#asciiflow/client/width";
import { Layer } from "#asciiflow/client/layer";
import { Vector } from "#asciiflow/client/vector";
import { assert } from "chai";

// Fake measuring context: box-drawing / CJK glyphs are two cells wide, ASCII
// and the space eraser stay one cell (so the "abcde" cases below are unaffected).
function installFakeCanvas() {
  const widthOf = (value: string) => {
    if (value === "中") return 16;
    if (value === "0") return 8;
    if (value && /[\u4e00-\u9fff]/.test(value)) return 16;
    return 8;
  };
  const ctx = {
    _font: "",
    set font(v: string) {
      this._font = v;
    },
    get font() {
      return this._font;
    },
    measureText(value: string) {
      return {
        width: widthOf(value),
        actualBoundingBoxAscent: 12,
        actualBoundingBoxDescent: 2,
      };
    },
  };
  (globalThis as any).document = {
    createElement(_tag: string) {
      return { getContext: () => ctx };
    },
  };
}
installFakeCanvas();
updateWidthMetrics("16px FakeMono");

function reset() {
  localStorage.clear();
  useAppStore.setState(
    {
      route: DrawingId.local(null),
      selectedToolMode: ToolMode.FREEFORM,
      freeformCharacter: "x",
      altPressed: false,
      currentCursor: "default",
      modifierKeys: {},
      unicode: true,
      controlsOpen: true,
      fileControlsOpen: true,
      editControlsOpen: true,
      helpControlsOpen: true,
      exportConfig: {},
      localDrawingIds: [],
      darkMode: false,
      canvasVersion: 0,
    },
    true
  );
}

function setCommitted(...lines: string[]) {
  store.currentCanvas.committed = textToLayer(lines.join("\n"));
}

function text() {
  return layerToText(store.currentCanvas.committed);
}

describe("DrawFreeform", () => {
  beforeEach(reset);

  it("draws the brush character along the whole drag", () => {
    setCommitted("abcde");
    useAppStore.setState({ freeformCharacter: "#" });
    const tool = store.currentTool;
    tool.start(new Vector(1, 0), {});
    tool.move(new Vector(2, 0), {});
    tool.move(new Vector(3, 0), {});
    tool.end();
    assert.equal(text(), "a###e");
  });

  it("a space brush erases every cell along the drag", () => {
    setCommitted("abcde");
    useAppStore.setState({ freeformCharacter: " " });
    const tool = store.currentTool;
    tool.start(new Vector(1, 0), {});
    tool.move(new Vector(2, 0), {});
    tool.move(new Vector(3, 0), {});
    tool.end();
    const c = store.currentCanvas.committed;
    assert.isNull(c.get(new Vector(1, 0)));
    assert.isNull(c.get(new Vector(2, 0)));
    assert.isNull(c.get(new Vector(3, 0)));
    assert.equal(c.get(new Vector(0, 0)), "a");
    assert.equal(c.get(new Vector(4, 0)), "e");
  });

  it("a space eraser clears a wide glyph and its continuation cell", () => {
    const layer = new Layer();
    layer.set(new Vector(0, 0), "中");
    store.currentCanvas.committed = layer;
    useAppStore.setState({ freeformCharacter: " " });
    const tool = store.currentTool;
    tool.start(new Vector(0, 0), {});
    tool.end();
    const c = store.currentCanvas.committed;
    assert.isNull(c.get(new Vector(0, 0)));
    assert.isNull(c.get(new Vector(1, 0)));
  });
});
