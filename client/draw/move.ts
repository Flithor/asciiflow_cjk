import {
  connects,
  isArrow,
  isHorizontalLine,
  isStraightAlong,
  isVerticalLine,
  lineGlyph,
  styleOf,
} from "#asciiflow/client/characters";
import { isSpecial } from "#asciiflow/client/constants";
import { Direction } from "#asciiflow/client/direction";
import { AbstractDrawFunction } from "#asciiflow/client/draw/function";
import { Layer, adjacentCell, glyphLead } from "#asciiflow/client/layer";
import { store } from "#asciiflow/client/store";
import { Vector } from "#asciiflow/client/vector";
import { cellWidth } from "#asciiflow/client/width";

export class DrawMove extends AbstractDrawFunction {
  private trace: ILineTrace;

  start(position: Vector) {
    const committed = store.currentCanvas.committed;
    const lead = glyphLead(position, (p) => committed.get(p));
    const value = committed.get(lead);
    if (!isHorizontalLine(value) && !isVerticalLine(value)) {
      return;
    }

    this.trace = traceLine(committed, lead);
    this.move(lead);
  }

  move(position: Vector) {
    if (this.trace == null) {
      return;
    }
    const committed = store.currentCanvas.committed;
    store.currentCanvas.setScratchLayer(
      buildMoveLayer(committed, this.trace, position)
    );
  }

  end() {
    store.currentCanvas.commitScratch();
  }

  getCursor(position: Vector) {
    const committed = store.currentCanvas.committed;
    const lead = glyphLead(position, (p) => committed.get(p));
    const value = committed.get(lead);
    if (isHorizontalLine(value)) {
      return "ns-resize";
    }
    if (isVerticalLine(value)) {
      return "ew-resize";
    }
    if (isSpecial(value)) {
      return "move";
    } else {
      return "default";
    }
  }

  handleKey(value: string) {}
}

/**
 * Scratch layer that moves the straight line under `position` on `layer` to
 * `target`. Returns null when `position` is not on a straight line. Used both by
 * DrawMove and by the select tool to resize a corner (two lines moved in turn).
 */
export function moveLineScratch(
  layer: Layer,
  position: Vector,
  target: Vector
): Layer | null {
  const lead = glyphLead(position, (p) => layer.get(p));
  const value = layer.get(lead);
  if (!isHorizontalLine(value) && !isVerticalLine(value)) {
    return null;
  }
  return buildMoveLayer(layer, traceLine(layer, lead), target);
}

/** Cells of the straight line under `position` (or null when not a line). */
export function traceLineCells(
  layer: Layer,
  position: Vector
): Vector[] | null {
  const lead = glyphLead(position, (p) => layer.get(p));
  const value = layer.get(lead);
  if (!isHorizontalLine(value) && !isVerticalLine(value)) {
    return null;
  }
  return traceLine(layer, lead).positions;
}

/** Cells a glyph advances along `direction`: one row vertically, its width horizontally. */
function stepAlong(direction: Direction, glyph: string): number {
  return direction === Direction.LEFT || direction === Direction.RIGHT
    ? cellWidth(glyph)
    : 1;
}

function buildMoveLayer(
  committed: Layer,
  trace: ILineTrace,
  position: Vector
): Layer {
  const layer = new Layer();
  // Find the min/max x/y that we can move to.
  const minX = Math.max(
    ...trace.attachments
      .filter((a) => a.direction === Direction.LEFT)
      .map((a) => a.end.x)
  );
  const maxX = Math.min(
    ...trace.attachments
      .filter((a) => a.direction === Direction.RIGHT)
      .map((a) => a.end.x)
  );
  const minY = Math.max(
    ...trace.attachments
      .filter((a) => a.direction === Direction.UP)
      .map((a) => a.end.y)
  );
  const maxY = Math.min(
    ...trace.attachments
      .filter((a) => a.direction === Direction.DOWN)
      .map((a) => a.end.y)
  );
  // Calculate the effective position after calculating bounds.
  const effectivePosition = new Vector(
    Math.min(Math.max(position.x, minX), maxX),
    Math.min(Math.max(position.y, minY), maxY)
  );
  // Work out which direction we're moving in.
  const moveDirection =
    trace.orientation === "vertical"
      ? effectivePosition.x < trace.positions[0].x
        ? Direction.LEFT
        : Direction.RIGHT
      : effectivePosition.y < trace.positions[0].y
      ? Direction.UP
      : Direction.DOWN;
  // How many cells we're moving. A wide glyph occupies two cells, so snap the
  // travel to whole glyph steps: a vertical border dragged sideways must land
  // back on the glyph grid instead of shifting by a single cell (which would
  // break the corners it connects to).
  const rawUnits = Math.abs(
    moveDirection === Direction.LEFT || moveDirection === Direction.RIGHT
      ? effectivePosition.x - trace.positions[0].x
      : effectivePosition.y - trace.positions[0].y
  );
  const step =
    trace.orientation === "vertical"
      ? cellWidth(committed.get(trace.positions[0]) ?? "")
      : 1;
  const moveUnits = Math.round(rawUnits / step) * step;
  if (moveUnits === 0) {
    return layer;
  }
  // Clear any attachments that are in the way.
  for (const attachment of trace.attachments) {
    if (attachment.direction === moveDirection) {
      const attStep = stepAlong(
        attachment.direction,
        committed.get(attachment.source) ?? ""
      );
      const glyphs = Math.round(moveUnits / attStep);
      for (let i = 0; i < glyphs; i++) {
        layer.set(
          attachment.source.add(attachment.direction.scale(i * attStep)),
          ""
        );
      }
    }
  }
  // Clear the line.
  for (const cell of trace.positions) {
    layer.set(cell, "");
  }
  // Move the line.
  for (const cell of trace.positions) {
    layer.set(
      cell.add(moveDirection.scale(moveUnits)),
      committed.get(cell)
    );
  }
  // Extend any attachments that need to be extended.
  const style = styleOf(committed.get(trace.positions[0])) ?? "unicode";
  for (const attachment of trace.attachments) {
    if (attachment.direction === moveDirection.opposite()) {
      const horizontal =
        attachment.direction === Direction.LEFT ||
        attachment.direction === Direction.RIGHT;
      const sourceValue = committed.get(attachment.source);
      const glyph = isStraightAlong(sourceValue, attachment.direction)
        ? sourceValue
        : lineGlyph(style, horizontal);
      const attStep = stepAlong(attachment.direction, glyph);
      const glyphs = Math.round(moveUnits / attStep);
      for (let i = 1; i <= glyphs; i++) {
        // TODO: Deal with arrows.
        layer.set(
          attachment.source.add(attachment.direction.scale(-i * attStep)),
          glyph
        );
      }
    }
  }
  return layer;
}

interface ILineAttachmentTrace {
  source: Vector;
  end: Vector;
  sourceValue: string;
  direction: Direction;
}
interface ILineTrace {
  orientation: "horizontal" | "vertical";
  positions: Vector[];
  attachments: ILineAttachmentTrace[];
}

function traceLine(layer: Layer, position: Vector): ILineTrace {
  const valueAt = (p: Vector) => layer.get(p);
  const value = layer.get(position);
  const horizontal = isHorizontalLine(value);
  if (!horizontal && !isVerticalLine(value)) {
    throw new Error(`Expected line, got ${value}`);
  }
  const directions = horizontal
    ? [Direction.LEFT, Direction.RIGHT]
    : [Direction.UP, Direction.DOWN];
  const attachmentDirections = horizontal
    ? [Direction.UP, Direction.DOWN]
    : [Direction.LEFT, Direction.RIGHT];

  const positions: Vector[] = [position];
  const attachments: ILineAttachmentTrace[] = [];
  for (const direction of directions) {
    let currentPosition = position;
    while (true) {
      const nextPosition = adjacentCell(currentPosition, direction, valueAt);
      if (
        !connects(layer.get(currentPosition), direction) ||
        !connects(layer.get(nextPosition), direction.opposite())
      ) {
        break;
      }
      currentPosition = nextPosition;
      positions.push(currentPosition);
    }
  }

  for (const currentPosition of [...positions]) {
    // Find any attachments. Step across wide glyphs so a horizontal/vertical
    // branch attaches to the adjacent glyph (not its continuation cell).
    for (const attachmentDirection of attachmentDirections) {
      const neighbour = adjacentCell(
        currentPosition,
        attachmentDirection,
        valueAt
      );
      if (
        connects(layer.get(currentPosition), attachmentDirection) &&
        connects(layer.get(neighbour), attachmentDirection.opposite())
      ) {
        attachments.push(
          traceAttachment(layer, neighbour, attachmentDirection)
        );
      }
      if (isArrow(layer.get(neighbour))) {
        const beyond = adjacentCell(neighbour, attachmentDirection, valueAt);
        if (connects(layer.get(beyond), attachmentDirection.opposite())) {
          positions.push(neighbour);
          attachments.push(
            traceAttachment(layer, beyond, attachmentDirection)
          );
        }
      }
    }
  }

  return {
    orientation: horizontal ? "horizontal" : "vertical",
    positions,
    attachments,
  };
}

function traceAttachment(
  layer: Layer,
  position: Vector,
  direction: Direction
): ILineAttachmentTrace {
  const sourceValue = layer.get(position);
  let tracePosition = position;
  while (true) {
    const nextPosition = adjacentCell(tracePosition, direction, (p) =>
      layer.get(p)
    );
    if (!isStraightAlong(layer.get(nextPosition), direction)) {
      break;
    }
    tracePosition = nextPosition;
  }
  return {
    source: position,
    end: tracePosition,
    sourceValue,
    direction,
  };
}
