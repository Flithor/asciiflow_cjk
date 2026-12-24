// Must be first import: shims localStorage and window for Node.js.
import "#asciiflow/testing/test_setup";

import { assert } from "chai";
import { KEY_BACKSPACE } from "#asciiflow/client/constants";
import {
  DrawingId,
  store,
  ToolMode,
  useAppStore,
} from "#asciiflow/client/store/index";
import { layerToText, textToLayer } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";

// Typed text is an overlay (the scratch layer) on top of the committed drawing,
// so editing it must never rewrite what is underneath: deleting a character has
// to reveal the cell it covered again.
const tool = store.textTool;

function reset() {
  tool.cleanup();
  localStorage.clear();
  useAppStore.setState(
    {
      route: DrawingId.local(null),
      selectedToolMode: ToolMode.TEXT,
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

function combined() {
  return layerToText(store.currentCanvas.combined);
}

function committed() {
  return layerToText(store.currentCanvas.committed);
}

describe("DrawText", () => {
  beforeEach(reset);

  it("restores the covered border when a typed character is deleted", () => {
    setCommitted("┌───┐", "│   │", "└───┘");
    tool.start(new Vector(1, 0)); // a '─' on the top border
    tool.insert("a");
    assert.equal(combined().split("\n")[0], "┌a──┐");

    tool.handleKey(KEY_BACKSPACE, {});
    assert.equal(combined(), committed());
    assert.equal(committed().split("\n")[0], "┌───┐");
  });

  it("restores the covered border after a full-width character is deleted", () => {
    setCommitted("┌───┐", "│   │", "└───┘");
    tool.start(new Vector(1, 0));
    tool.insert("中");
    // The full-width glyph covers two cells of the border while it is typed.
    assert.isTrue(combined().split("\n")[0].startsWith("┌中"));

    tool.handleKey(KEY_BACKSPACE, {});
    assert.equal(combined(), committed());
    assert.equal(committed().split("\n")[0], "┌───┐");
  });

  it("leaves the committed drawing untouched when text is typed and deleted", () => {
    setCommitted("┌───┐", "│   │", "└───┘");
    const before = committed();
    tool.start(new Vector(1, 1));
    tool.insert("hi");
    tool.handleKey(KEY_BACKSPACE, {});
    tool.handleKey(KEY_BACKSPACE, {});
    tool.handleKey("<enter>", {});
    assert.equal(committed(), before);
    assert.equal(combined(), before);
  });

  it("highlights a whole full-width glyph at the caret", () => {
    setCommitted("中ab");
    tool.start(new Vector(1, 0)); // TRAIL snaps back to the caret on 中
    const selection = store.currentCanvas.selection;
    assert.equal(selection.left(), 0);
    assert.equal(selection.right(), 1);

    tool.handleKey("<right>", {}); // onto 'a', a half-width glyph
    const next = store.currentCanvas.selection;
    assert.equal(next.left(), 2);
    assert.equal(next.right(), 2);
  });

  it("erases a committed character under the caret", () => {
    setCommitted("abcd");
    tool.start(new Vector(2, 0)); // caret on 'c'
    tool.handleKey(KEY_BACKSPACE, {});
    tool.handleKey("<enter>", {});
    assert.equal(committed(), "a cd");
  });

  it("protects box-drawing glyphs from backspace and delete", () => {
    setCommitted("┌───┐", "│   │", "└───┘");
    tool.start(new Vector(2, 0)); // caret on a '─'
    tool.handleKey(KEY_BACKSPACE, {});
    tool.handleKey("<delete>", {});
    tool.handleKey("<enter>", {});
    assert.equal(committed().split("\n")[0], "┌───┐");
  });

  it("restores a full-width character's line with two half-width glyphs", () => {
    setCommitted("┌─中─┐");
    tool.start(new Vector(4, 0)); // caret on the '─' right of 中
    tool.handleKey(KEY_BACKSPACE, {});
    // 中 owned two cells, so the half-width '─' has to fill both.
    assert.equal(combined(), "┌────┐");
  });

  it("restores the line a row implies when committed text on it is erased", () => {
    setCommitted("┌─ab─┐");
    tool.start(new Vector(3, 0)); // caret on 'b'
    tool.handleKey(KEY_BACKSPACE, {}); // erases 'a', which sits on the line
    assert.equal(combined(), "┌──b─┐");
    tool.handleKey("<enter>", {});
    assert.equal(committed(), "┌──b─┐");
  });

  it("treats a space over a box glyph as a comment that can be removed", () => {
    setCommitted("┌─┐");
    tool.start(new Vector(1, 0));
    tool.insert(" ");
    assert.equal(combined(), "┌ ┐");
    tool.handleKey(KEY_BACKSPACE, {});
    assert.equal(combined(), "┌─┐");
  });

  it("treats a space over a character as a real erase", () => {
    setCommitted("ab");
    tool.start(new Vector(0, 0));
    tool.insert(" ");
    assert.equal(combined().trim(), "b");
    tool.handleKey(KEY_BACKSPACE, {});
    assert.equal(combined().trim(), "b");
  });

  it("home and end jump to the ends of the text run", () => {
    setCommitted("abcdef");
    tool.start(new Vector(3, 0)); // caret on 'd'
    tool.handleKey("<home>", {});
    assert.equal(store.currentCanvas.selection.left(), 0);
    tool.handleKey("<end>", {});
    assert.equal(store.currentCanvas.selection.left(), 6); // right after 'f'
  });

  it("stops a run at box-drawing structure", () => {
    setCommitted("┌abc┐");
    tool.start(new Vector(2, 0)); // caret on 'b'
    tool.handleKey("<home>", {});
    assert.equal(store.currentCanvas.selection.left(), 1);
    tool.handleKey("<end>", {});
    assert.equal(store.currentCanvas.selection.left(), 4); // the '┐' cell
  });

  it("does not run past the end of the row content", () => {
    setCommitted("ab");
    tool.start(new Vector(2, 0)); // blank cell right after 'b'
    tool.handleKey("<end>", {});
    assert.equal(store.currentCanvas.selection.left(), 2);
    tool.handleKey("<home>", {});
    assert.equal(store.currentCanvas.selection.left(), 0);
  });

  it("hands the caret over to the select tool and back", () => {
    setCommitted("abcd");
    store.setToolMode(ToolMode.TEXT);
    tool.start(new Vector(1, 0)); // caret on 'b'
    assert.equal(store.currentCanvas.selection.left(), 1);

    store.setToolMode(ToolMode.SELECT);
    assert.equal(store.selectTool.selectBox.left(), 1);
    assert.equal(store.currentCanvas.selection.left(), 1);

    store.setToolMode(ToolMode.TEXT);
    assert.equal(store.currentCanvas.selection.left(), 1);
  });

  it("does not toggle a blanked cell back to its committed glyph", () => {
    setCommitted("ab");
    tool.start(new Vector(0, 0));
    tool.handleKey("<delete>", {});
    assert.equal(combined().trim(), "b");
    // Erasing an already blanked cell must leave it blank, not uncover 'a'.
    tool.handleKey("<delete>", {});
    assert.equal(combined().trim(), "b");
    tool.handleKey("<enter>", {});
    assert.equal(committed(), "b");
  });

  it("erases both cells of a committed full-width character", () => {
    setCommitted("中ab");
    tool.start(new Vector(2, 0)); // caret on 'a', right after 中
    tool.handleKey(KEY_BACKSPACE, {});
    tool.handleKey("<enter>", {});
    // Both cells of 中 are gone, so the remaining text starts at column 0.
    assert.equal(committed(), "ab");
  });
});
