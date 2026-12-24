import "#asciiflow/client/ui/theme.css";
import * as React from "react";
import styles from "#asciiflow/client/app.module.css";
import {
  Controller,
  InputController,
  isInputTarget,
} from "#asciiflow/client/controller";
import { Toolbar } from "#asciiflow/client/toolbar";
import { DrawingId, store, ToolMode, useAppStore } from "#asciiflow/client/store";
import { renderedVersion, screenToCell, View } from "#asciiflow/client/view";
import { initFont } from "#asciiflow/client/font";

import { HashRouter, Route, useParams } from "react-router-dom";
import * as ReactDOM from "react-dom";
import { Vector } from "#asciiflow/client/vector";
import { layerToText, textToLayer } from "#asciiflow/client/text_utils";
import { CHAR_PIXELS_H, CHAR_PIXELS_V } from "#asciiflow/client/constants";

const controller = new Controller();
const inputController = new InputController(controller);

export interface IRouteProps {
  local: string;
  share: string;
}

export const App = () => {
  const routeProps = useParams<IRouteProps>();
  const darkMode = useAppStore((s) => s.darkMode);

  // Sync route params into the store.
  React.useEffect(() => {
    store.setRoute(
      routeProps.share
        ? DrawingId.share(decodeURIComponent(routeProps.share))
        : DrawingId.local(routeProps.local || null)
    );
  }, [routeProps.share, routeProps.local]);

  return (
    <div className={[styles.app, darkMode ? "dark" : ""].join(" ")}>
      <Toolbar />
      <View
        {...inputController.getHandlerProps()}
      />
    </div>
  );
};

async function render() {
  ReactDOM.render(
    <HashRouter>
      <Route exact path="/" component={App} />
      <Route path="/local/:local" component={App} />
      <Route path="/share/:share" component={App} />
    </HashRouter>,
    document.getElementById("root")
  );
}

// Expose a test bridge for e2e tests to query store and render state.
(window as any).__asciiflow__ = {
  getCommittedText: () => layerToText(store.currentCanvas.committed),
  getCombinedText: () => layerToText(store.currentCanvas.combined),
  getSelection: () => {
    const selection = store.currentCanvas.selection;
    return selection
      ? { left: selection.left(), right: selection.right(), top: selection.top(), bottom: selection.bottom() }
      : null;
  },
  getRenderedVersion: () => renderedVersion,
  getToolMode: () => store.toolMode(),
  getDarkMode: () => store.darkMode,
  getCommittedSize: () => store.currentCanvas.committed.size(),
  setDarkMode: (v: boolean) => store.setDarkMode(v),
  getZoom: () => store.currentCanvas.zoom,
  getOffset: () => ({ x: store.currentCanvas.offset.x, y: store.currentCanvas.offset.y }),
  getCellSize: () => ({ w: CHAR_PIXELS_H, h: CHAR_PIXELS_V }),
};

// tslint:disable-next-line: no-console
initFont(useAppStore.getState().fontFamily)
  .then(() => render())
  .catch((e) => console.log(e));

const root = document.getElementById("root");
root.addEventListener("keypress", (e) => controller.handleKeyPress(e));
root.addEventListener("keydown", (e) => controller.handleKeyDown(e));
root.addEventListener("keyup", (e) => controller.handleKeyUp(e));

// Register wheel handler with { passive: false } so preventDefault() can
// suppress browser page zoom on Ctrl+scroll / pinch-to-zoom.
root.addEventListener(
  "wheel",
  (e) => inputController.handleWheel(e),
  { passive: false }
);

// Keep pre-edit text in the browser until the IME commits it.
let composing = false;
function acceptInput(value: string) {
  if (!value) return;
  if (store.currentTool === store.textTool) store.textTool.insert(value);
  if (store.currentTool === store.templateTool) store.templateTool.insert(value);
  if (store.currentTool === store.freeformTool) store.freeformTool.handleKey(value);
}

function nativeClipboard(event: ClipboardEvent) {
  return isInputTarget(event) && event.target !== document.getElementById("text-ime");
}

root.addEventListener("compositionstart", (e) => {
  if ((e.target as HTMLElement).id === "text-ime") composing = true;
});
root.addEventListener("compositionend", (e) => {
  const input = e.target as HTMLTextAreaElement;
  if (input.id !== "text-ime") return;
  composing = false;
  input.value = "";
  acceptInput(e.data);
});
root.addEventListener("input", (e) => {
  const input = e.target as HTMLTextAreaElement;
  if (input.id !== "text-ime" || composing || (e as InputEvent).isComposing) return;
  if ((e as InputEvent).inputType !== "insertFromComposition") acceptInput(input.value);
  input.value = "";
});

// Use native copy/cut events so the browser handles clipboard permissions.
// This works across Chrome, Safari, and Firefox (including macOS).
document.addEventListener("copy", (e) => {
  if (nativeClipboard(e)) return;
  if (store.selectTool.selectBox) {
    e.preventDefault();
    const copiedText = layerToText(
      store.currentCanvas.committed,
      store.selectTool.selectBox
    );
    e.clipboardData.setData("text/plain", copiedText);
  }
});

document.addEventListener("cut", (e) => {
  if (nativeClipboard(e)) return;
  if (store.selectTool.selectBox) {
    e.preventDefault();
    const copiedText = layerToText(
      store.currentCanvas.committed,
      store.selectTool.selectBox
    );
    e.clipboardData.setData("text/plain", copiedText);
    // Perform the cut (erase selected content).
    store.selectTool.cutSelection();
  }
});

document.addEventListener("paste", (e) => {
  if (nativeClipboard(e)) return;
  e.preventDefault();
  const clipboardText = e.clipboardData.getData("text");
  const textToolMode = store.toolMode() === ToolMode.TEXT;

  // Text input mode takes single-line text at the caret. A paste that carries
  // line breaks is a block paste, which the select tool owns.
  if (textToolMode && store.currentTool === store.textTool) {
    if (!store.textTool.currentPosition || /[\r\n]/.test(clipboardText)) return;
    // Commit the paste as its own undo step (so undo/redo treats it as one
    // operation), but keep the caret: backspace / delete still reach the
    // pasted characters because erasing committed text masks it in the text
    // layer again.
    store.textTool.insert(clipboardText);
    store.textTool.commit();
    return;
  }

  // Template mode pastes into the focused editable region only, clipped to the
  // region's width (the tool's insert does both).
  if (textToolMode && store.currentTool === store.templateTool) {
    store.templateTool.insert(clipboardText);
    return;
  }

  // Pasting a whole block is a select-tool gesture.
  if (store.toolMode() !== ToolMode.SELECT) return;

  // Default to the center of the screen.
  var position = screenToCell(new Vector(window.innerWidth / 2, window.innerHeight / 2));
  // Use the select tool position if set.
  if (store.selectTool.selectBox) {
    position = store.selectTool.selectBox.topLeft();
  }
  const pastedLayer = textToLayer(clipboardText, position);
  store.currentTool.cleanup();
  store.currentCanvas.setScratchLayer(pastedLayer);
  store.currentCanvas.commitScratch();
});
