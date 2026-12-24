import { Box } from "#asciiflow/client/common";
import { Vector } from "#asciiflow/client/vector";
import { IModifierKeys } from "#asciiflow/client/store";

/**
 * Common interface for different drawing functions, e.g. box, line, etc.
 */
export interface IDrawFunction {
  /**
   *  Start of drawing.
   */
  start(position: Vector, modifierKeys: IModifierKeys): void;
  /**
   * Drawing move.
   */
  move(position: Vector, modifierKeys: IModifierKeys): void;
  /**
   * End of drawing.
   */
  end(): void;
  /**
   * Cursor for given cell.
   */
  getCursor(position: Vector, modifierKeys: IModifierKeys): string;
  /**
   * Handle the key with given value being pressed.
   */
  handleKey(value: string, modifierKeys: IModifierKeys): void;

  /**
   * When exiting the tool.
   */
  cleanup(): void;

  /**
   * Take over a selection left behind by the previous tool, so switching modes
   * keeps the same cursor position highlighted.
   */
  adoptSelection?(selection: Box): void;

  /**
   * The drawing was re-flowed (font switch changed the character widths):
   * resync whatever the tool remembers about the caret / selection.
   */
  onReflow?(): void;
}

export abstract class AbstractDrawFunction implements IDrawFunction {
  start(position: Vector, modifierKeys: IModifierKeys): void {}
  move(position: Vector, modifierKeys: IModifierKeys): void {}
  end(): void {}
  getCursor(position: Vector, modifierKeys: IModifierKeys): string {
    return "default";
  }
  handleKey(value: string, modifierKeys: IModifierKeys): void {}
  cleanup(): void {}
}
