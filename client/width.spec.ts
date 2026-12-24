import { cellWidth, graphemes } from "#asciiflow/client/width";
import { expect } from "chai";

// These tests run in Node without a canvas, so cellWidth falls back to the
// static East Asian Width ranges. Browser measurement is covered by e2e tests.
describe("width", () => {
  it("keeps ASCII one cell wide", () => {
    expect(cellWidth("a")).equals(1);
    expect(cellWidth("0")).equals(1);
    expect(cellWidth("@")).equals(1);
    expect(cellWidth("<")).equals(1);
    expect(cellWidth("\u0000")).equals(1);
  });

  it("keeps structural glyphs one cell wide", () => {
    expect(cellWidth("\u2500")).equals(1); // ─
    expect(cellWidth("\u2502")).equals(1); // │
    expect(cellWidth("\u253c")).equals(1); // ┼
    expect(cellWidth("\u25c4")).equals(1); // ◄
    expect(cellWidth("\u25b2")).equals(1); // ▲
    expect(cellWidth("\u2588")).equals(1); // █
  });

  it("marks full-width ideographs as two cells", () => {
    expect(cellWidth("中")).equals(2);
    expect(cellWidth("你")).equals(2);
    expect(cellWidth("。")).equals(2);
  });

  it("marks emoji presentation as two cells", () => {
    expect(cellWidth("\u{1f600}")).equals(2); // 😀
  });

  it("returns one cell for empty input", () => {
    expect(cellWidth("")).equals(1);
  });

  it("treats a combining sequence as one grapheme", () => {
    const clusters = [...graphemes("e\u0301")];
    expect(clusters).deep.equals(["e\u0301"]);
    expect(cellWidth(clusters[0])).equals(1);
  });
});
