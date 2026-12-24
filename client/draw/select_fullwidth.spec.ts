// Must be first import: shims localStorage and window for Node.js.
import "#asciiflow/testing/test_setup";

// Select-tool drag behaviour when box-drawing glyphs are full-width (two cells,
// as rendered by CJK monospace fonts). The Node tests have no canvas, so we
// install a fake measuring context that reports box glyphs / CJK as wide.
import {
  DrawingId,
  store,
  ToolMode,
  useAppStore,
} from "#asciiflow/client/store/index";
import { updateWidthMetrics, cellWidth } from "#asciiflow/client/width";
import { textToLayer } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";
import { assert } from "chai";

function installFakeCanvas() {
  const widthOf = (value: string) => {
    if (value === "中") return 16;
    if (value === "0") return 8;
    if (value && /[\u2500-\u257f\u2580-\u259f]/.test(value)) return 16;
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

const selectTool = store.selectTool;

function reset() {
  const tool = selectTool as any;
  tool.selectedCells = [];
  tool.selectBox = undefined;
  tool.dragStart = null;
  tool.moveTool = null;
  tool.cornerPress = null;
  tool.shiftPress = null;
  tool.lineReshape = null;
  tool.selecting = false;
  tool.activeBox = null;
  tool.attachments = [];
  store.currentCanvas.committed = textToLayer("");
  store.currentCanvas.clearScratch();
  store.currentCanvas.clearSelection();
  localStorage.clear();
  useAppStore.setState(
    {
      route: DrawingId.local(null),
      selectedToolMode: ToolMode.SELECT,
      boxStyle: "unicode",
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

function drawBox(start: Vector, end: Vector) {
  useAppStore.setState({ selectedToolMode: ToolMode.BOX });
  const boxTool = store.currentTool;
  boxTool.start(start, {});
  boxTool.move(end, {});
  boxTool.end();
}

function arrowLine() {
  useAppStore.setState({ selectedToolMode: ToolMode.ARROWS });
  const arrowTool = store.currentTool;
  arrowTool.start(new Vector(0, 0), {});
  arrowTool.move(new Vector(8, 0), {});
  arrowTool.end();
  useAppStore.setState({ selectedToolMode: ToolMode.SELECT });
  return selectTool;
}

describe("DrawSelect with full-width glyphs", () => {
  beforeEach(reset);

  it("measures box drawing as two cells wide", () => {
    assert.equal(cellWidth("─"), 2);
    assert.equal(cellWidth("中"), 2);
  });

  it("draws a box on the glyph grid", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    const c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(0, 0)), "┌");
    assert.equal(c.get(new Vector(10, 0)), "┐");
    assert.equal(c.get(new Vector(10, 3)), "│");
    assert.equal(c.get(new Vector(10, 6)), "┘");
  });

  it("moving a vertical border snaps to a whole glyph step", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    useAppStore.setState({ selectedToolMode: ToolMode.SELECT });
    selectTool.start(new Vector(10, 3), {});
    selectTool.move(new Vector(11, 3), {});
    selectTool.end();
    const c = store.currentCanvas.committed;
    // Snapped two cells right and the top/bottom borders stretched to follow.
    assert.equal(c.get(new Vector(12, 0)), "┐");
    assert.equal(c.get(new Vector(12, 3)), "│");
    assert.equal(c.get(new Vector(12, 6)), "┘");
    assert.equal(c.get(new Vector(10, 0)), "─");
    assert.equal(c.get(new Vector(10, 6)), "─");
    assert.isNull(c.get(new Vector(10, 3)));
    assert.equal(c.get(new Vector(0, 0)), "┌");
    assert.equal(c.get(new Vector(0, 6)), "└");
  });

  it("dragging a horizontal border vertically keeps vertical borders continuous", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    selectTool.start(new Vector(4, 0), {}); // top border
    selectTool.move(new Vector(4, 2), {}); // drag down two rows
    selectTool.end();
    const c = store.currentCanvas.committed;
    assert.isNull(c.get(new Vector(0, 0)));
    assert.equal(c.get(new Vector(0, 2)), "┌"); // top edge moved to row 2
    assert.equal(c.get(new Vector(10, 2)), "┐");
    assert.equal(c.get(new Vector(0, 3)), "│"); // no gap below the moved corner
    assert.equal(c.get(new Vector(0, 4)), "│");
    assert.equal(c.get(new Vector(0, 6)), "└");
    assert.equal(c.get(new Vector(4, 2)), "─"); // top edge stays continuous
  });

  it("clicking a corner selects the whole box", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    useAppStore.setState({ selectedToolMode: ToolMode.SELECT });
    selectTool.start(new Vector(0, 0), {});
    selectTool.end();
    const sel = (selectTool as any).selectBox;
    assert.isOk(sel);
    assert.equal(sel.left(), 0);
    assert.equal(sel.top(), 0);
    assert.equal(sel.bottom(), 6);
    assert.equal(sel.right(), 11); // includes the wide glyph's continuation cell
    assert.isAbove((selectTool as any).selectedCells.length, 0);
    assert.isOk(store.currentCanvas.selection);
  });

  it("dragging a corner vertically adjusts the horizontal border", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    useAppStore.setState({ selectedToolMode: ToolMode.SELECT });
    selectTool.start(new Vector(0, 0), {});
    selectTool.move(new Vector(0, 2), {});
    selectTool.end();
    const c = store.currentCanvas.committed;
    assert.isNull(c.get(new Vector(0, 0)));
    assert.equal(c.get(new Vector(0, 2)), "┌");
    assert.equal(c.get(new Vector(10, 2)), "┐");
    assert.equal(c.get(new Vector(0, 6)), "└");
    assert.equal(c.get(new Vector(4, 2)), "─");
  });

  it("dragging a corner sideways adjusts the vertical border", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    useAppStore.setState({ selectedToolMode: ToolMode.SELECT });
    selectTool.start(new Vector(0, 0), {});
    selectTool.move(new Vector(3, 0), {});
    selectTool.end();
    const c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(4, 0)), "┌"); // snapped to the glyph grid
    assert.equal(c.get(new Vector(4, 3)), "│");
    assert.equal(c.get(new Vector(4, 6)), "└");
    assert.equal(c.get(new Vector(10, 0)), "┐");
    assert.isNull(c.get(new Vector(0, 0)));
  });

  it("tip drag horizontally snaps to the glyph grid", () => {
    const tool = arrowLine();
    tool.start(new Vector(8, 0), {});
    tool.move(new Vector(11, 0), {});
    tool.end();
    const c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(10, 0)), "►");
    assert.equal(c.get(new Vector(8, 0)), "─");
    assert.isNull(c.get(new Vector(11, 0)));
  });

  it("tip drag diagonally stays aligned", () => {
    const tool = arrowLine();
    tool.start(new Vector(8, 0), {});
    tool.move(new Vector(9, 4), {});
    tool.end();
    const c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(8, 0)), "┐");
    assert.equal(c.get(new Vector(8, 2)), "│");
    assert.equal(c.get(new Vector(8, 4)), "▼");
    assert.equal(c.get(new Vector(6, 0)), "─");
    assert.isNull(c.get(new Vector(10, 0)));
  });

  it("dragging a corner diagonally resizes both axes", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    useAppStore.setState({ selectedToolMode: ToolMode.SELECT });
    selectTool.start(new Vector(0, 0), {});
    selectTool.move(new Vector(4, 4), {});
    selectTool.end();
    const c = store.currentCanvas.committed;
    assert.isNull(c.get(new Vector(0, 0)));
    assert.equal(c.get(new Vector(4, 4)), "┌");
    assert.equal(c.get(new Vector(10, 4)), "┐");
    assert.equal(c.get(new Vector(4, 6)), "└");
    assert.equal(c.get(new Vector(10, 6)), "┘");
    assert.equal(c.get(new Vector(6, 4)), "─");
  });

  it("dragging a selected box's border keeps full-width alignment", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    selectTool.start(new Vector(2, 2), {}); // click interior → select
    selectTool.end();
    selectTool.start(new Vector(10, 3), {}); // grab right border
    selectTool.move(new Vector(11, 3), {}); // drag right by one cell
    selectTool.end();
    const c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(12, 0)), "┐"); // snapped to a whole glyph
    assert.equal(c.get(new Vector(12, 3)), "│");
    assert.equal(c.get(new Vector(10, 0)), "─"); // border extended
    assert.equal(c.get(new Vector(0, 0)), "┌");
  });

  it("a selected box resizes when its corner is dragged", () => {
    drawBox(new Vector(0, 0), new Vector(10, 6));
    useAppStore.setState({ selectedToolMode: ToolMode.SELECT });
    selectTool.start(new Vector(0, 0), {}); // click corner → select box
    selectTool.end();
    selectTool.start(new Vector(0, 0), {}); // grab corner again
    selectTool.move(new Vector(0, 2), {}); // drag down → top border moves
    selectTool.end();
    const c = store.currentCanvas.committed;
    assert.isNull(c.get(new Vector(0, 0)));
    assert.equal(c.get(new Vector(0, 2)), "┌");
    assert.equal(c.get(new Vector(10, 2)), "┐");
    assert.equal(c.get(new Vector(0, 6)), "└");
  });
});
