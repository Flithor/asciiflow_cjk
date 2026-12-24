import {
  generateLoremLines,
  getLoremLanguage,
} from "#asciiflow/client/lorem";
import { cellWidth, graphemes } from "#asciiflow/client/width";
import { expect } from "chai";

function measure(text: string) {
  let width = 0;
  for (const glyph of graphemes(text)) width += cellWidth(glyph);
  return width;
}

const BANK = {
  words: ["lorem", "ipsum", "dolor", "sit", "amet", "consectetur"],
};

const CJK_BANK = {
  words: ["文字", "内容", "示例", "排版", "设计"],
};

describe("lorem", () => {
  it("fills the requested number of lines, each padded to the width", () => {
    const lines = generateLoremLines(
      getLoremLanguage("en"),
      BANK,
      12,
      4,
      () => 0.5
    );
    expect(lines.length).equals(4);
    for (const line of lines) {
      expect(measure(line)).equals(12);
    }
  });

  it("wraps words at word boundaries when they fit", () => {
    const lines = generateLoremLines(
      getLoremLanguage("en"),
      BANK,
      12,
      3,
      () => 0.5
    );
    for (const line of lines) {
      // No word is cut in half by the wrap.
      expect(measure(line.trim())).to.be.at.most(12);
      expect(line.trim().startsWith(" ")).equals(false);
    }
  });

  it("joins compact CJK words without spaces and pads in cells", () => {
    const lines = generateLoremLines(
      getLoremLanguage("zh"),
      CJK_BANK,
      10,
      3,
      () => 0.5
    );
    expect(lines.length).equals(3);
    for (const line of lines) {
      expect(measure(line)).equals(10);
      expect(line.startsWith(" ")).equals(false);
    }
    // A CJK glyph is two cells wide, so at most five glyphs fit on a line.
    expect([...lines[0].trim()].length).to.be.at.most(5);
  });

  it("truncates a word that is wider than the whole region", () => {
    const lines = generateLoremLines(
      getLoremLanguage("zh"),
      CJK_BANK,
      3,
      2,
      () => 0.5
    );
    expect(lines.length).equals(2);
    for (const line of lines) {
      expect(measure(line)).equals(3);
    }
  });

  it("yields blank lines when not even one glyph fits", () => {
    const lines = generateLoremLines(
      getLoremLanguage("zh"),
      CJK_BANK,
      1,
      2,
      () => 0.5
    );
    expect(lines).deep.equals([" ", " "]);
  });

  it("falls back to English for unknown language codes", () => {
    expect(getLoremLanguage("xx").code).equals("en");
  });
});
