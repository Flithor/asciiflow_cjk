import {
  DEFAULT_TEMPLATE_ID,
  TEMPLATES,
  TEMPLATE_GROUPS,
  applyFields,
  barAt,
  blockHeight,
  blockWidth,
  fieldBounds,
  getTemplate,
  listFields,
  listText,
  minStretchWidth,
  scrollbarAt,
  scrollbarThumb,
  sliderAt,
  templateText,
} from "#asciiflow/client/templates";
import { cellWidth, graphemes } from "#asciiflow/client/width";
import { expect } from "chai";

// Node has no canvas, so cellWidth uses the static East Asian Width fallback
// (the same widths the canvas uses for half-width mono fonts).
function rowWidth(row: string) {
  let width = 0;
  for (const glyph of graphemes(row)) width += cellWidth(glyph);
  return width;
}

function rowsWidth(text: string) {
  return text.split("\n").map(rowWidth);
}

describe("templates", () => {
  it("has unique ids and a known group", () => {
    const ids = TEMPLATES.map((template) => template.id);
    expect(new Set(ids).size).equals(ids.length);
    const groups = TEMPLATE_GROUPS.map((group) => group.id);
    for (const template of TEMPLATES) {
      expect(groups).to.include(template.group);
      expect(template.label).to.be.a("string").and.not.equal("");
      expect(template.preview).to.be.a("string").and.not.equal("");
    }
  });

  it("has a default template that exists", () => {
    expect(getTemplate(DEFAULT_TEMPLATE_ID)).to.not.equal(undefined);
    expect(DEFAULT_TEMPLATE_ID).equals(TEMPLATES[0].id);
  });

  it("stamps a rectangular block (every row the same cell width)", () => {
    for (const template of TEMPLATES) {
      const widths = rowsWidth(template.text);
      const first = widths[0];
      for (const [row, width] of widths.entries()) {
        expect(
          width,
          `${template.id} row ${row}: "${template.text.split("\n")[row]}"`
        ).equals(first);
      }
    }
  });

  it("uses single-cell glyphs only", () => {
    // Resize math counts glyphs, so a two-cell glyph would break the columns.
    for (const template of TEMPLATES) {
      for (const row of template.text.split("\n")) {
        expect(rowWidth(row), template.id).equals([...graphemes(row)].length);
      }
    }
  });

  it("keeps a resized block rectangular from minWidth upwards", () => {
    for (const template of TEMPLATES) {
      if (!template.resize) continue;
      const base = blockWidth(template.text);
      expect(template.resize.minWidth, template.id).to.be.at.most(base);
      expect(template.resize.minWidth, template.id).to.be.at.least(
        minStretchWidth(template)
      );
      for (const width of [template.resize.minWidth, base + 5, base + 40]) {
        const rendered = templateText(template, width);
        const widths = rowsWidth(rendered);
        expect(new Set(widths).size, `${template.id} @${width}`).equals(1);
        expect(widths[0], `${template.id} @${width}`).equals(
          Math.max(width, template.resize.minWidth)
        );
      }
    }
  });

  it("clamps a width below minWidth", () => {
    const field = getTemplate("text_field");
    expect(templateText(field, 1)).equals(
      templateText(field, field.resize.minWidth)
    );
    expect(templateText(field)).equals(field.text);
  });

  it("renders its editable fields from their initial values", () => {
    for (const template of TEMPLATES) {
      if (!template.fields) continue;
      expect(applyFields(template, template.text), template.id).equals(
        template.text
      );
      const width = blockWidth(template.text);
      fieldBounds(template, width).forEach((bound, index) => {
        expect(bound.length, template.id).to.be.greaterThan(0);
        expect(bound.start + bound.length, template.id).to.be.at.most(width);
        expect(template.fields[index].fill.length, template.id).equals(1);
      });
    }
  });

  it("sizes a number field to its digits", () => {
    const number = getTemplate("number");
    expect(applyFields(number, number.text)).equals(number.text);
    expect(applyFields(number, number.text, ["7"])).equals("[ 7 ▲▼ ]");
    expect(applyFields(number, number.text, ["5"])).equals("[ 5 ▲▼ ]");
    expect(applyFields(number, number.text, ["123456"])).equals(
      "[ 123456 ▲▼ ]"
    );
    expect(blockWidth(applyFields(number, number.text, ["7"]))).equals(8);
    expect(blockWidth(applyFields(number, number.text, ["123456"]))).equals(
      13
    );
  });

  it("grows a labelled field's label by pushing its placeholder", () => {
    const template = getTemplate("text_field_label");
    const width = blockWidth(template.text);
    // a 8-char label steals 4 cells from the placeholder
    expect(applyFields(template, template.text, ["username", ""])).equals(
      "username [__________]"
    );
    // the label stops when only `[_]` is left
    expect(applyFields(template, template.text, ["a".repeat(30), "x"])).equals(
      `${"a".repeat(width - 4)} [x]`
    );
    // a shorter label keeps the original layout
    expect(applyFields(template, template.text, ["id", ""])).equals(
      "id   [______________]"
    );
  });

  it("extends a trailing label into the space it is allowed", () => {
    const template = getTemplate("checkbox");
    const width = blockWidth(template.text);
    const value = "a".repeat(16);
    // room for 10 more cells: the whole label fits
    expect(applyFields(template, template.text, [value], width + 10)).equals(
      "[x] " + value
    );
    // only 2 more cells: the label is cut where the block has to stop
    expect(applyFields(template, template.text, [value], width + 2)).equals(
      "[x] " + value.slice(0, 8)
    );
  });

  it("keeps field regions inside the block when resized", () => {
    for (const template of TEMPLATES) {
      if (!template.fields || !template.resize) continue;
      for (const width of [
        template.resize.minWidth,
        blockWidth(template.text) + 8,
      ]) {
        const text = applyFields(template, templateText(template, width));
        expect(blockWidth(text), `${template.id} @${width}`).equals(
          Math.max(width, template.resize.minWidth)
        );
        expect(new Set(rowsWidth(text)).size, template.id).equals(1);
      }
    }
  });

  it("keeps every switch state rectangular and the same width", () => {
    for (const template of TEMPLATES) {
      if (!template.states) continue;
      expect(template.states[0], template.id).equals(template.text);
      const width = blockWidth(template.text);
      for (const state of template.states) {
        expect(new Set(rowsWidth(state)).size, template.id).equals(1);
        expect(blockWidth(state), template.id).equals(width);
      }
    }
  });

  it("keeps the bar label the same width while dragging", () => {
    const bar = getTemplate("progress");
    const width = blockWidth(bar.text);
    for (const ratio of [0, 0.05, 0.5, 0.75, 1]) {
      const text = barAt(bar, ratio);
      expect(blockWidth(text), `ratio ${ratio}`).equals(width);
      expect(text.endsWith("%"), `ratio ${ratio}`).equals(true);
    }
    expect(barAt(bar, 0.25)).equals("[████░░░░░░░░░░░░] 25%");
    expect(barAt(bar, 1)).equals("[████████████████]100%");
  });

  it("renders a list and the scrollbar thumbs", () => {
    const list = getTemplate("list");
    expect(listText(list, list.list.initial)).equals(list.text);
    const fields = listFields(list, 4);
    expect(fields.length).equals(4);
    expect(
      applyFields({ ...list, fields }, listText(list, 4), [
        "one",
        "two",
        "three",
        "four",
      ])
    ).equals("• one   \n• two   \n• three \n• four  ");

    const horizontal = getTemplate("scrollbar_h");
    expect(
      scrollbarAt(
        horizontal,
        blockWidth(horizontal.text),
        0,
        horizontal.scrollbar.position,
        horizontal.scrollbar.length
      )
    ).equals(horizontal.text);
    const vertical = getTemplate("scrollbar_v");
    expect(
      scrollbarAt(
        vertical,
        0,
        blockHeight(vertical.text),
        vertical.scrollbar.position,
        vertical.scrollbar.length
      )
    ).equals(vertical.text);
    // thumb geometry: half the track, at the two ends of the free run
    expect(scrollbarThumb(horizontal.scrollbar, 10, 0, 0.5)).deep.equals({
      start: 0,
      length: 5,
    });
    expect(scrollbarThumb(horizontal.scrollbar, 10, 1, 0.5)).deep.equals({
      start: 5,
      length: 5,
    });
  });

  it("cycles the scrollbar fill styles without moving the thumb", () => {
    const horizontal = getTemplate("scrollbar_h");
    const width = blockWidth(horizontal.text);
    const styles = horizontal.scrollbar.styles;
    expect(styles.map((style) => style.label)).deep.equals([
      "single",
      "double",
      "shade",
    ]);
    const texts = styles.map((_, index) =>
      scrollbarAt(
        horizontal,
        width,
        0,
        horizontal.scrollbar.position,
        horizontal.scrollbar.length,
        index
      )
    );
    expect(texts[0]).equals(horizontal.text);
    expect(texts[1]).equals("◄══████══════►");
    expect(texts[2]).equals("◄░░████░░░░░░►");
    // every style keeps the block size
    for (const text of texts) expect(blockWidth(text)).equals(width);
    // the thumb stays where it was
    for (const text of texts) expect(text.split(horizontal.scrollbar.thumb).length - 1).equals(4);

    const vertical = getTemplate("scrollbar_v");
    const rows = (style: number) =>
      scrollbarAt(
        vertical,
        0,
        blockHeight(vertical.text),
        vertical.scrollbar.position,
        vertical.scrollbar.length,
        style
      ).split("\n");
    expect(rows(0)).deep.equals(vertical.text.split("\n"));
    expect(rows(1)[1]).equals("║");
    expect(rows(2)[1]).equals("░");
    for (const style of [0, 1, 2]) {
      expect(rows(style).length).equals(blockHeight(vertical.text));
    }
  });

  it("moves the slider knob along its track", () => {
    const slider = getTemplate("slider");
    const width = blockWidth(slider.text);
    // the declared text is the knob at its initial ratio
    expect(sliderAt(slider, slider.slider.ratio), slider.id).equals(slider.text);
    for (const ratio of [0, 0.5, 1]) {
      const text = sliderAt(slider, ratio, width);
      expect(blockWidth(text), `ratio ${ratio}`).equals(width);
      const knob = [...text].indexOf(slider.slider.knob);
      expect(knob, `ratio ${ratio}`).equals(Math.round(ratio * (width - 1)));
      expect([...text].filter((g) => g === slider.slider.knob).length).equals(1);
    }
    // resizing keeps the ratio and the width
    expect(blockWidth(sliderAt(slider, 0.5, width + 6))).equals(width + 6);
  });

  it("resizes bars by their ratio", () => {
    for (const template of TEMPLATES) {
      if (!template.bar) continue;
      const base = blockWidth(template.text);
      // The declared text must be what the ratio renders at the base width.
      expect(templateText(template, base), template.id).equals(template.text);
      for (const width of [template.resize.minWidth, base + 10]) {
        const text = templateText(template, width);
        expect(blockWidth(text), `${template.id} @${width}`).equals(
          Math.max(width, template.resize.minWidth)
        );
        const inner = text.slice(1, text.indexOf("]"));
        const filled = [...inner].filter(
          (glyph) => glyph === template.bar.fill
        ).length;
        expect(filled, `${template.id} @${width}`).equals(
          Math.round(inner.length * template.bar.ratio)
        );
      }
    }
  });
});
