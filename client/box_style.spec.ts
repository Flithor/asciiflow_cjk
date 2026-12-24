// Must be first import: shims localStorage and window for Node.js.
import "#asciiflow/testing/test_setup";

import { BoxStyleId } from "#asciiflow/client/box_style";
import {
  asciiGlyph,
  connect,
  cornerGlyph,
  disconnect,
  lineGlyph,
  normalizeGlyph,
  styleOf,
} from "#asciiflow/client/characters";
import { Direction } from "#asciiflow/client/direction";
import { DrawingId, store, ToolMode, useAppStore } from "#asciiflow/client/store/index";
import { textToLayer } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";
import { assert } from "chai";

function reset(boxStyle: BoxStyleId = "unicode") {
  localStorage.clear();
  useAppStore.setState(
    {
      route: DrawingId.local(null),
      selectedToolMode: ToolMode.BOX,
      freeformCharacter: "x",
      textMode: "input",
      loremLanguage: "en",
      boxStyle,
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

describe("box drawing styles", () => {
  beforeEach(() => reset());

  it("draws a box in the selected style", () => {
    reset("double");
    const tool = store.currentTool; // box tool
    tool.start(new Vector(0, 0), {});
    tool.move(new Vector(2, 2), {});
    tool.end();
    const c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(0, 0)), "╔");
    assert.equal(c.get(new Vector(1, 0)), "═");
    assert.equal(c.get(new Vector(2, 0)), "╗");
    assert.equal(c.get(new Vector(0, 1)), "║");
    assert.equal(c.get(new Vector(2, 2)), "╝");
  });

  it("draws rounded corners and heavy lines", () => {
    reset("rounded");
    const tool = store.currentTool;
    tool.start(new Vector(0, 0), {});
    tool.move(new Vector(2, 2), {});
    tool.end();
    let c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(0, 0)), "╭");
    assert.equal(c.get(new Vector(2, 0)), "╮");
    assert.equal(c.get(new Vector(0, 2)), "╰");
    assert.equal(c.get(new Vector(2, 2)), "╯");
    assert.equal(c.get(new Vector(1, 0)), "─");

    reset("heavy");
    const heavyTool = store.currentTool;
    heavyTool.start(new Vector(0, 0), {});
    heavyTool.move(new Vector(2, 2), {});
    heavyTool.end();
    c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(0, 0)), "┏");
    assert.equal(c.get(new Vector(1, 0)), "━");
  });

  it("connects and disconnects glyphs in their own style", () => {
    assert.equal(connect("║", [Direction.LEFT]), "╣");
    assert.equal(connect("═", [Direction.UP]), "╩");
    assert.equal(disconnect("╬", [Direction.DOWN]), "╦");
    assert.equal(disconnect("╦", [Direction.DOWN]), "═");
    assert.equal(connect("╭", [Direction.UP]), "├");
    assert.equal(lineGlyph("heavy", true), "━");
    assert.equal(cornerGlyph("rounded", Direction.RIGHT, Direction.DOWN), "╭");
  });

  it("builds mixed connector glyphs for different stroke weights", () => {
    // A single horizontal line crossing a double vertical border.
    assert.equal(connect("─", Direction.UP, "double"), "╨");
    assert.equal(connect("║", Direction.LEFT, "light"), "╢");
    // A heavy horizontal line T-joining a single vertical border.
    assert.equal(connect("│", Direction.RIGHT, "heavy"), "┝");
    // Normalising keeps the per-side weights and rounded corners.
    assert.equal(normalizeGlyph("╫", [Direction.UP, Direction.LEFT]), "╜");
    assert.equal(
      normalizeGlyph("╭", [Direction.DOWN, Direction.RIGHT]),
      "╭"
    );
  });

  it("supports triple-dash and quadruple-dash styles in both weights", () => {
    reset("triple-dash");
    store.lineTool.start(new Vector(0, 0), {});
    store.lineTool.move(new Vector(3, 0), {});
    store.lineTool.end();
    let c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(0, 0)), "┄");
    assert.equal(c.get(new Vector(3, 0)), "┄");

    reset("quad-dash-heavy");
    store.lineTool.start(new Vector(0, 0), {});
    store.lineTool.move(new Vector(0, 3), {});
    store.lineTool.end();
    c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(0, 0)), "┋");
    assert.equal(c.get(new Vector(0, 3)), "┋");

    // Dashed glyphs share the solid line weights when connecting.
    assert.equal(styleOf("┄"), "triple-dash");
    assert.equal(styleOf("┉"), "quad-dash-heavy");
    assert.equal(connect("┄", Direction.UP), "┴");
    assert.equal(connect("┅", Direction.UP), "┻");
    assert.equal(normalizeGlyph("┄", [Direction.LEFT, Direction.RIGHT]), "┄");
    assert.equal(asciiGlyph("┋"), "|");
  });

  it("snaps a double line onto a double box edge", () => {
    reset("double");
    store.currentCanvas.committed = textToLayer("╔═╗\n║ ║\n╚═╝");
    store.lineTool.start(new Vector(5, 1), {});
    store.lineTool.move(new Vector(3, 1), {});
    store.lineTool.end();
    const c = store.currentCanvas.committed;
    assert.equal(c.get(new Vector(2, 1)), "╣");
    assert.equal(c.get(new Vector(3, 1)), "═");
  });
});
