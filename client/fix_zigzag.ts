import {
  connectsDown,
  connectsLeft,
  connectsRight,
  connectsUp,
  isArrow,
  isBoxDrawing,
} from "#asciiflow/client/characters";
import { ILayerView } from "#asciiflow/client/layer";
import { Vector } from "#asciiflow/client/vector";
import { cellWidth, TRAIL } from "#asciiflow/client/width";

/**
 * Repair "zigzag" box borders caused by character-width mismatches.
 *
 * A drawing authored for one set of character widths can end up with a box
 * whose vertical walls sit on different columns from row to row — most often a
 * right border that jumps a cell left or right on a row that was counted
 * assuming a character was half-width when it actually renders full-width (or
 * the other way round). The horizontal borders still line up, so the box looks
 * ragged.
 *
 * This pass:
 *   1. finds every straight horizontal border run (top/bottom edges and row
 *      dividers),
 *   2. groups runs that belong to the same box and derives the column its
 *      left / right walls are meant to share (the most common corner column),
 *   3. slides any stray vertical wall glyph back onto that shared column,
 *      without disturbing the row's content.
 *
 * The moves are returned rather than applied so the caller can commit them as
 * a single undoable edit.
 */

export interface ZigzagMove {
  from: Vector;
  to: Vector;
  value: string;
}

function isHorizontalBorder(value: string) {
  return (
    isBoxDrawing(value) &&
    !isArrow(value) &&
    (connectsLeft(value) || connectsRight(value))
  );
}

function isVerticalBorder(value: string) {
  return (
    isBoxDrawing(value) &&
    !isArrow(value) &&
    (connectsUp(value) || connectsDown(value))
  );
}

interface Token {
  x: number;
  value: string;
  width: number;
}

/** Non-blank glyphs grouped by row, sorted left to right. */
function tokenRows(layer: ILayerView): Map<number, Token[]> {
  const rows = new Map<number, Token[]>();
  for (const [key, value] of layer.entries()) {
    if (!value || value === TRAIL || value === " ") continue;
    let row = rows.get(key.y);
    if (!row) {
      row = [];
      rows.set(key.y, row);
    }
    row.push({ x: key.x, value, width: cellWidth(value) });
  }
  for (const row of rows.values()) row.sort((a, b) => a.x - b.x);
  return rows;
}

interface HorizontalRun {
  y: number;
  /** Lead column of the left corner glyph. */
  x0: number;
  /** Lead column of the right corner glyph. */
  x1: number;
}

/**
 * Maximal horizontal border runs. Consecutive glyphs must be touching (no blank
 * cell between them) and all connect left or right, so a full box edge —
 * corners included — comes back as one run.
 */
function horizontalRuns(rows: Map<number, Token[]>): HorizontalRun[] {
  const runs: HorizontalRun[] = [];
  for (const [y, tokens] of rows) {
    let i = 0;
    while (i < tokens.length) {
      if (!isHorizontalBorder(tokens[i].value)) {
        i++;
        continue;
      }
      let end = i;
      while (
        end + 1 < tokens.length &&
        isHorizontalBorder(tokens[end + 1].value) &&
        tokens[end + 1].x === tokens[end].x + tokens[end].width
      ) {
        end++;
      }
      // A lone corner or tee is not an edge; require a real span.
      if (tokens[end].x - tokens[i].x >= 2) {
        runs.push({ y, x0: tokens[i].x, x1: tokens[end].x });
      }
      i = end + 1;
    }
  }
  return runs;
}

/**
 * Group horizontal runs into boxes: runs whose corner columns agree (within
 * `tol`) belong to the same box, even when the box spans several rows.
 */
function groupRuns(runs: HorizontalRun[], tol: number): HorizontalRun[][] {
  const groups: HorizontalRun[][] = [];
  for (const run of runs) {
    const group = groups.find(
      (candidate) =>
        Math.abs(candidate[0].x0 - run.x0) <= tol &&
        Math.abs(candidate[0].x1 - run.x1) <= tol
    );
    if (group) group.push(run);
    else groups.push([run]);
  }
  for (const group of groups) group.sort((a, b) => a.y - b.y);
  return groups;
}

function mode(values: number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  let best = values[0];
  let bestCount = -1;
  for (const [value, count] of counts) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/** Whether placing `moving` at `targetX` would land on another glyph. */
function overlaps(tokens: Token[], moving: Token, targetX: number): boolean {
  const start = targetX;
  const end = targetX + moving.width;
  for (const token of tokens) {
    if (token === moving) continue;
    const tokenEnd = token.x + token.width;
    if (start < tokenEnd && token.x < end) return true;
  }
  return false;
}

const TOLERANCE = 2;

/**
 * Compute the wall moves needed to straighten every box in `layer`. Returns an
 * empty array when nothing is misaligned (the pass is idempotent).
 */
export function findZigzagFixes(layer: ILayerView): ZigzagMove[] {
  const rows = tokenRows(layer);
  const groups = groupRuns(horizontalRuns(rows), TOLERANCE);
  const moves: ZigzagMove[] = [];

  for (const group of groups) {
    if (group.length < 2) continue;
    const leftConsensus = mode(group.map((run) => run.x0));
    const rightConsensus = mode(group.map((run) => run.x1));

    for (let k = 0; k < group.length - 1; k++) {
      const upper = group[k];
      const lower = group[k + 1];
      // Rows strictly between two edges of the same box.
      for (let y = upper.y + 1; y < lower.y; y++) {
        const tokens = rows.get(y);
        if (!tokens) continue;
        const walls = tokens.filter((token) => isVerticalBorder(token.value));
        if (walls.length === 0) continue;

        const plan = (token: Token, target: number) => {
          if (token.x === target) return;
          if (Math.abs(token.x - target) > TOLERANCE) return;
          if (overlaps(tokens, token, target)) return;
          moves.push({
            from: new Vector(token.x, y),
            to: new Vector(target, y),
            value: token.value,
          });
        };

        const rightWall = walls[walls.length - 1];
        const leftWall = walls[0];
        plan(rightWall, rightConsensus);
        if (leftWall !== rightWall) plan(leftWall, leftConsensus);
      }
    }
  }

  return moves;
}
