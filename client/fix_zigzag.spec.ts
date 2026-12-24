import { findZigzagFixes } from "#asciiflow/client/fix_zigzag";
import { Layer } from "#asciiflow/client/layer";
import { layerToText, textToLayer } from "#asciiflow/client/text_utils";
import { Vector } from "#asciiflow/client/vector";
import { expect } from "chai";

function applyMoves(layer: Layer) {
  const scratch = new Layer();
  for (const move of findZigzagFixes(layer)) {
    scratch.set(move.from, " ");
    scratch.set(move.to, move.value);
  }
  return layer.apply(scratch)[0];
}

describe("fixZigzagEdges", () => {
  it("leaves an aligned box untouched", () => {
    const layer = textToLayer("┌───┐\n│ a │\n│ b │\n└───┘");
    expect(findZigzagFixes(layer)).to.have.lengthOf(0);
  });

  it("straightens a right border that drifted a column right", () => {
    // Row 2's right wall sits one column too far right, so the box is ragged.
    const layer = textToLayer("┌───┐\n│ a │\n│ b  │\n└───┘");
    const moves = findZigzagFixes(layer);
    expect(moves).to.have.lengthOf(1);
    expect(moves[0].from.x).equals(5);
    expect(moves[0].from.y).equals(2);
    expect(moves[0].to.x).equals(4);
    expect(moves[0].to.y).equals(2);
    expect(layerToText(applyMoves(layer))).equals(
      "┌───┐\n│ a │\n│ b │\n└───┘"
    );
  });

  it("straightens a right border that drifted a column left", () => {
    const layer = textToLayer("┌────┐\n│ a  │\n│ b │\n└────┘");
    const moves = findZigzagFixes(layer);
    expect(moves).to.have.lengthOf(1);
    expect(moves[0].from.x).equals(4);
    expect(moves[0].to.x).equals(5);
    expect(layerToText(applyMoves(layer))).equals(
      "┌────┐\n│ a  │\n│ b  │\n└────┘"
    );
  });

  it("straightens a misaligned left border", () => {
    // Row 2's left wall sits one column in; its right wall is already correct.
    const layer = textToLayer("┌───┐\n│ a │\n │ b│\n└───┘");
    const moves = findZigzagFixes(layer);
    expect(moves).to.have.lengthOf(1);
    expect(moves[0].from.x).equals(1);
    expect(moves[0].from.y).equals(2);
    expect(moves[0].to.x).equals(0);
    expect(layerToText(applyMoves(layer))).equals(
      "┌───┐\n│ a │\n│  b│\n└───┘"
    );
  });

  it("does not move a border onto row content", () => {
    // The right wall is too far right but the row is full of content; moving it
    // left would overwrite text, so the row is left as-is.
    const layer = textToLayer("┌──────┐\n│ a    │\n│ abcdef│\n└──────┘");
    expect(findZigzagFixes(layer)).to.have.lengthOf(0);
  });

  it("is idempotent once aligned", () => {
    const fixed = applyMoves(textToLayer("┌───┐\n│ a │\n│ b  │\n└───┘"));
    expect(findZigzagFixes(fixed)).to.have.lengthOf(0);
  });
});
