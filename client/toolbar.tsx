import { ASCII, UNICODE } from "#asciiflow/client/constants";
import { ExportPanel } from "#asciiflow/client/export";
import { BOX_STYLES, getBoxStyle } from "#asciiflow/client/box_style";
import { isEraserCharacter } from "#asciiflow/client/draw/freeform";
import { listMonospaceFonts } from "#asciiflow/client/font";
import { LOREM_LANGUAGES } from "#asciiflow/client/lorem";
import { TEMPLATES, TEMPLATE_GROUPS, getTemplate } from "#asciiflow/client/templates";
import { TextTemplate } from "#asciiflow/client/templates";
import { DrawingId, store, ToolMode, useAppStore } from "#asciiflow/client/store";
import { FontSelect, useMonospaceFonts } from "#asciiflow/client/ui/font_select";
import { DrawingStringifier } from "#asciiflow/client/store/drawing_stringifier";
import {
  Button,
  ControlledDialog,
  Kbd,
  TextField,
  Toast,
} from "#asciiflow/client/ui/components";
import styles from "#asciiflow/client/toolbar.module.css";
import * as React from "react";
import { useState, useRef, useEffect } from "react";
import { useHistory } from "react-router";

// ---------------------------------------------------------------------------
// Which panel owns the second row (singleton — only one at a time)
// ---------------------------------------------------------------------------

type PanelId = "file" | "export" | "help" | "view" | null;

// Module-level panel state so it survives React Router remounts.
let _currentPanel: PanelId = null;
const _panelListeners = new Set<(p: PanelId) => void>();
function usePanel(): [PanelId, (id: PanelId) => void] {
  const [panel, _setPanel] = useState<PanelId>(_currentPanel);
  useEffect(() => {
    const listener = (p: PanelId) => _setPanel(p);
    _panelListeners.add(listener);
    return () => { _panelListeners.delete(listener); };
  }, []);
  const setPanel = (id: PanelId) => {
    _currentPanel = id;
    _panelListeners.forEach((l) => l(id));
  };
  return [panel, setPanel];
}

// ---------------------------------------------------------------------------
// Tool definitions
// ---------------------------------------------------------------------------

const TOOLS: Array<{
  mode: ToolMode;
  label: string;
  testId: string;
  shortcut: string;
  color: string;
}> = [
  { mode: ToolMode.BOX, label: "box", testId: "tool-boxes", shortcut: "1", color: "var(--color-cyan)" },
  { mode: ToolMode.SELECT, label: "select", testId: "tool-select---move", shortcut: "2", color: "var(--color-success)" },
  { mode: ToolMode.FREEFORM, label: "draw", testId: "tool-freeform", shortcut: "3", color: "var(--color-orange)" },
  { mode: ToolMode.ARROWS, label: "arrow", testId: "tool-arrow", shortcut: "4", color: "var(--color-purple)" },
  { mode: ToolMode.LINES, label: "line", testId: "tool-line", shortcut: "5", color: "var(--color-accent)" },
  { mode: ToolMode.TEXT, label: "text", testId: "tool-text", shortcut: "6", color: "var(--color-warning)" },
];

// Helper: stop all keyboard event propagation so controller doesn't intercept
function stopKeys(e: React.KeyboardEvent) {
  e.stopPropagation();
  e.nativeEvent.stopImmediatePropagation();
}

// ---------------------------------------------------------------------------
// Top-level Toolbar
// ---------------------------------------------------------------------------

export function Toolbar() {
  const darkMode = useAppStore((s) => s.darkMode);
  const route = useAppStore((s) => s.route);
  const selectedToolMode = useAppStore((s) => s.selectedToolMode);
  const altPressed = useAppStore((s) => s.altPressed);
  const canvasVersion = useAppStore((s) => s.canvasVersion);
  const isShared = Boolean(route.shareSpec);
  const [panel, setPanel] = usePanel();

  function togglePanel(id: PanelId) {
    const opening = panel !== id;
    setPanel(opening ? id : null);
    // Menu panels are not editing surfaces: opening one puts the tool away.
    if (opening && !isShared) store.clearToolMode();
  }

  // Measure the topBar border-box width so the second row can match it.
  const topBarRef = useRef<HTMLDivElement>(null);
  const [topBarWidth, setTopBarWidth] = useState<number>(0);
  useEffect(() => {
    const el = topBarRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        setTopBarWidth(entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The freeform / text tools show their pickers in the second row when no panel is open
  const showFreeformPicker =
    !isShared && selectedToolMode === ToolMode.FREEFORM && panel === null;
  const showTextPanel =
    !isShared && selectedToolMode === ToolMode.TEXT && panel === null;
  const showBoxStylePanel =
    !isShared &&
    panel === null &&
    (selectedToolMode === ToolMode.BOX ||
      selectedToolMode === ToolMode.LINES ||
      selectedToolMode === ToolMode.ARROWS);

  const showSecondRow =
    panel !== null || showFreeformPicker || showTextPanel || showBoxStylePanel;

  // Text typed in input mode but not yet confirmed with Enter: keep a reminder
  // pinned at the bottom until it is committed (or the text tool is left).
  const textInputPending =
    !isShared &&
    selectedToolMode === ToolMode.TEXT &&
    store.textMode === "input" &&
    store.currentCanvas.scratch.size() > 0;

  return (
    <div className={styles.topBarWrapper}>
    <div className={styles.topBar} ref={topBarRef}>
      {/* ── Primary row ── */}
      <div className={styles.topRow}>
        {/* Branding — colorful "af" */}
        <a
          href="https://github.com/lewish/asciiflow"
          className={styles.brand}
          target="_blank"
          rel="noopener"
        >
          <span style={{ color: "var(--color-cyan)" }}>a</span>
          <span style={{ color: "var(--color-purple)" }}>f</span>
        </a>

        <Sep />

        {/* Panel toggles */}
        <PanelBtn id="file" current={panel} onClick={togglePanel}>
          files
        </PanelBtn>

        <Sep />

        {/* Tools (or shared banner) */}
        {isShared ? (
          <SharedBanner drawingId={route} />
        ) : (
          <>
            {TOOLS.map((tool) => {
              const active = selectedToolMode === tool.mode;
              return (
                <button
                  key={tool.mode}
                  className={[
                    styles.toolTab,
                    active ? styles.toolTabActive : "",
                  ].filter(Boolean).join(" ")}
                  style={active ? { color: tool.color } : undefined}
                  onClick={() => {
                    store.setToolMode(tool.mode);
                    setPanel(null);
                  }}
                  data-testid={tool.testId}
                >
                  {tool.label}
                  {altPressed && <> <Kbd>{tool.shortcut}</Kbd></>}
                </button>
              );
            })}
          </>
        )}

        <Sep />

        <PanelBtn id="export" current={panel} onClick={togglePanel}>
          export
        </PanelBtn>

        <Sep />

        {/* Actions */}
        {!isShared && (
          <>
            <ActionBtn
              color="var(--color-success)"
              onMouseDown={(e) => {
                if (document.activeElement?.id === "text-ime") e.preventDefault();
              }}
              onClick={() => store.undo()}
              title="Undo"
            >
              undo
            </ActionBtn>
            <ActionBtn
              color="var(--color-danger)"
              onMouseDown={(e) => {
                if (document.activeElement?.id === "text-ime") e.preventDefault();
              }}
              onClick={() => store.redo()}
              title="Redo"
            >
              redo
            </ActionBtn>
            <Sep />
          </>
        )}

        <PanelBtn id="view" current={panel} onClick={togglePanel}>
          view
        </PanelBtn>

        <Sep />

        {/* Help — far right */}
        <PanelBtn id="help" current={panel} onClick={togglePanel}>
          help
        </PanelBtn>
      </div>
    </div>

      {/* ── Secondary row (contextual) ── */}
      {showSecondRow && (
        <div
          className={styles.secondRow}
          style={topBarWidth ? { width: topBarWidth } : undefined}
        >
          {panel === "file" && <FilePanel />}
          {panel === "help" && <HelpContent />}
          {panel === "export" && <ExportPanel drawingId={route} />}
          {panel === "view" && <ViewPanel />}
          {showFreeformPicker && <DrawPanel />}
          {showTextPanel && <TextPanel />}
          {showBoxStylePanel && <BoxStylePanel />}
        </div>
      )}
      <Toast
        open={textInputPending}
        message="press enter to confirm input"
        duration={0}
        onClose={() => {}}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Panel toggle button (highlights when its panel is active)
// ---------------------------------------------------------------------------

function PanelBtn({
  id,
  current,
  onClick,
  children,
}: {
  id: PanelId;
  current: PanelId;
  onClick: (id: PanelId) => void;
  children: React.ReactNode;
}) {
  const active = current === id;
  return (
    <button
      className={[styles.menuBarBtn, active ? styles.menuBarBtnActive : ""]
        .filter(Boolean)
        .join(" ")}
      onClick={() => onClick(id)}
      data-testid={`${id}-button`}
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Bracket-wrapped action button: [colored text]
// ---------------------------------------------------------------------------

function ActionBtn({
  color,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { color: string }) {
  return (
    <button className={styles.actionBtn} style={{ color }} {...rest}>
      [{children}]
    </button>
  );
}

// ---------------------------------------------------------------------------
// Separator — box-drawing vertical line │
// ---------------------------------------------------------------------------

function Sep() {
  return <span className={styles.sep}>{"\u2502"}</span>;
}

// ---------------------------------------------------------------------------
// View panel — zoom, recenter, dark/light toggle with labels
// ---------------------------------------------------------------------------

function ViewPanel() {
  const darkMode = useAppStore((s) => s.darkMode);
  const showGrid = useAppStore((s) => s.showGrid);
  // Subscribe to canvas mutations so the zoom readout stays in sync.
  const canvasVersion = useAppStore((s) => s.canvasVersion);
  const zoom = store.currentCanvas.zoom;
  const zoomPct = Math.round(zoom * 100);

  // Monospace families offered in the font selector. The curated list is probed
  // on mount; "system fonts" additionally enumerates installed families through
  // the Local Font Access API (needs a click for the permission prompt).
  const { fontFamily, setFonts, options: fontOptions } = useMonospaceFonts();
  const [loadingFonts, setLoadingFonts] = useState(false);
  const [fontNotice, setFontNotice] = useState<string | null>(null);

  async function loadSystemFonts() {
    setLoadingFonts(true);
    setFontNotice(null);
    try {
      const { families, fromSystem } = await listMonospaceFonts(true);
      setFonts(families);
      setFontNotice(
        fromSystem
          ? `${families.length} installed monospace fonts loaded`
          : `system fonts unavailable here — showing ${families.length} probed monospace fonts`
      );
    } finally {
      setLoadingFonts(false);
    }
  }

  return (
    <div className={styles.viewPanel}>
      <div className={styles.viewRow}>
        <span className={styles.viewLabel}>
          zoom: <span className={styles.viewValue}>{zoomPct}%</span>
        </span>
        <ActionBtn
          color="var(--color-cyan)"
          onClick={() => store.currentCanvas.resetZoom()}
        >
          reset
        </ActionBtn>
        <ActionBtn
          color="var(--color-orange)"
          onClick={() => store.currentCanvas.recenter()}
        >
          recenter
        </ActionBtn>
        <span className={styles.sep}>{"\u2502"}</span>
        <span className={styles.viewLabel}>
          grid: <span className={styles.viewValue}>{showGrid ? "on" : "off"}</span>
        </span>
        <ActionBtn
          color="var(--color-success)"
          onClick={() => store.setShowGrid(!showGrid)}
        >
          {showGrid ? "hide" : "show"}
        </ActionBtn>
        <span className={styles.sep}>{"\u2502"}</span>
        <span className={styles.viewLabel}>
          {darkMode ? "dark" : "light"} mode
        </span>
        <ActionBtn
          color="var(--color-warning)"
          onClick={() => store.setDarkMode(!darkMode)}
        >
          {darkMode ? "go light" : "go dark"}
        </ActionBtn>
      </div>
      <div className={styles.viewRow}>
        <span className={styles.viewLabel}>font:</span>
        <FontSelect
          value={fontFamily}
          options={fontOptions}
          onChange={(value) => {
            void store.setFontFamily(value);
          }}
        />
        <ActionBtn
          color="var(--color-cyan)"
          onClick={() => {
            void loadSystemFonts();
          }}
          title="List installed monospace fonts (asks for font access permission)"
        >
          {loadingFonts ? "loading" : "system fonts"}
        </ActionBtn>
        {fontNotice && (
          <span className={styles.viewNotice}>{fontNotice}</span>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Draw panel — hint + expandable character picker
// ---------------------------------------------------------------------------

const BLOCK_ELEMENTS = [
  "\u2588", // █ FULL BLOCK
  "\u2584", // ▄ LOWER HALF
  "\u2580", // ▀ UPPER HALF
  "\u258C", // ▌ LEFT HALF
  "\u2590", // ▐ RIGHT HALF
  "\u2591", // ░ LIGHT SHADE
  "\u2592", // ▒ MEDIUM SHADE
  "\u2593", // ▓ DARK SHADE
];

const shortcutKeys = [
  ...Object.values(UNICODE),
  ...new Set(Object.values(ASCII)),
  ...BLOCK_ELEMENTS,
  ...Array.from(Array(127 - 33).keys())
    .map((i) => i + 33)
    .map((i) => String.fromCharCode(i)),
];

function DrawPanel() {
  const [expanded, setExpanded] = useState(false);
  const freeformCharacter = useAppStore((s) => s.freeformCharacter);
  const eraser = isEraserCharacter(freeformCharacter);

  return (
    <div className={styles.drawPanel}>
      <div>
        <span className={styles.drawHint}>
          {eraser ? (
            <>use eraser</>
          ) : (
            <>
              drawing with{" "}
              <strong style={{ color: "var(--color-orange)" }}>
                {freeformCharacter}
              </strong>
            </>
          )}{" "}
          {"\u2502"} press any key to change
        </span>
        {" "}
        <button
          className={styles.drawExpandBtn}
          onClick={() => setExpanded(!expanded)}
        >
          [{expanded ? "hide" : "show"} characters]
        </button>
      </div>
      {expanded && (
        <div className={styles.charPicker}>
          {shortcutKeys.map((key, i) => (
            <button
              key={i}
              className={[
                styles.charBtn,
                key === freeformCharacter ? styles.charBtnActive : "",
              ].filter(Boolean).join(" ")}
              onClick={() => {
                store.setToolMode(ToolMode.FREEFORM);
                store.setFreeformCharacter(key);
              }}
            >
              {key}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Text panel — mode switch (input caret / lorem ipsum drag-fill / template stamp)
// ---------------------------------------------------------------------------

function TextPanel() {
  const textMode = useAppStore((s) => s.textMode);
  const loremLanguage = useAppStore((s) => s.loremLanguage);
  const templateId = useAppStore((s) => s.templateId);
  const currentTemplate = getTemplate(templateId) ?? TEMPLATES[0];
  const [openSelect, setOpenSelect] = useState<"lorem" | "template" | null>(
    null
  );
  // Floating preview shown while hovering a multi-row template option.
  const [hoverPreview, setHoverPreview] = useState<{
    template: TextTemplate;
    left: number;
    top: number;
  } | null>(null);
  const selectsRef = useRef<HTMLDivElement>(null);
  // The template list is remounted on every open, so its scroll position has to
  // be remembered and put back by hand.
  const templatePanelRef = useRef<HTMLDivElement>(null);
  const templateScrollTop = useRef(0);

  useEffect(() => {
    if (openSelect !== "template" || !templatePanelRef.current) return;
    templatePanelRef.current.scrollTop = templateScrollTop.current;
  }, [openSelect]);

  useEffect(() => {
    if (!openSelect) return;
    const onMouseDown = (e: MouseEvent) => {
      if (selectsRef.current && !selectsRef.current.contains(e.target as Node)) {
        setOpenSelect(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenSelect(null);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openSelect]);

  const templateActions = [
    ...(currentTemplate.resize ? ["drag an edge to resize"] : []),
    ...(currentTemplate.bar
      ? ["drag inside to set the bar"]
      : currentTemplate.slider
      ? ["drag inside to move the knob"]
      : currentTemplate.states
      ? ["click inside to switch"]
      : currentTemplate.stepper
      ? [
          `click ${
            currentTemplate.stepper.up === "\u25b2"
              ? "\u25b2\u25bc"
              : `${currentTemplate.stepper.down} / ${currentTemplate.stepper.up}`
          } to step, type digits to edit`,
        ]
      : []),
    ...(currentTemplate.list
      ? ["drag the last bullet to add or remove items"]
      : []),
    ...(currentTemplate.scrollbar
      ? [
          "drag the thumb ends to move or resize it",
          "click the track to switch " +
            currentTemplate.scrollbar.styles
              .map((style) => style.label)
              .join(" / "),
          ...(currentTemplate.scrollbar.orientation === "vertical"
            ? ["drag a cap to change the height"]
            : []),
        ]
      : []),
    ...(currentTemplate.fields ? ["click a field to edit it"] : []),
    "click elsewhere to move",
    "enter commits",
    "esc discards",
  ];

  return (
    <div className={styles.textPanel} data-testid="text-panel">
      <div className={styles.textPanelRow}>
        <button
          className={[
            styles.textModeBtn,
            textMode === "input" ? styles.textModeBtnActive : "",
          ].filter(Boolean).join(" ")}
          onClick={() => store.setTextMode("input")}
          data-testid="text-mode-input"
        >
          input
        </button>
        <div className={styles.textPanelSelects} ref={selectsRef}>
          <div className={styles.customSelect}>
            <button
              className={[
                styles.textModeBtn,
                styles.textLoremTrigger,
                textMode === "lorem" ? styles.textModeBtnActive : "",
              ].filter(Boolean).join(" ")}
              onClick={() =>
                setOpenSelect(openSelect === "lorem" ? null : "lorem")
              }
              data-testid="text-mode-lorem"
            >
              lorem ipsum({loremLanguage}){" "}
              <span className={styles.customSelectChevron}>
                {openSelect === "lorem" ? "\u25b2" : "\u25bc"}
              </span>
            </button>
            {openSelect === "lorem" && (
              <div className={styles.customSelectPanel}>
                {LOREM_LANGUAGES.map((language) => (
                  <button
                    key={language.code}
                    className={[
                      styles.customSelectOption,
                      language.code === loremLanguage
                        ? styles.customSelectOptionActive
                        : "",
                    ].filter(Boolean).join(" ")}
                    onClick={() => {
                      store.setLoremLanguage(language.code);
                      store.setTextMode("lorem");
                      setOpenSelect(null);
                    }}
                  >
                    {language.code === loremLanguage ? "> " : "  "}
                    {language.code} {language.label}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className={styles.customSelect}>
            <button
              className={[
                styles.textModeBtn,
                styles.textLoremTrigger,
                textMode === "template" ? styles.textModeBtnActive : "",
              ].filter(Boolean).join(" ")}
              onClick={() =>
                setOpenSelect(openSelect === "template" ? null : "template")
              }
              data-testid="text-mode-template"
            >
              template({currentTemplate.label}){" "}
              <span className={styles.customSelectChevron}>
                {openSelect === "template" ? "\u25b2" : "\u25bc"}
              </span>
            </button>
            {openSelect === "template" && (
              <div
                ref={templatePanelRef}
                onScroll={(e) => {
                  templateScrollTop.current = e.currentTarget.scrollTop;
                }}
                className={[
                  styles.customSelectPanel,
                  styles.templatePanel,
                ].join(" ")}
                data-testid="template-menu"
              >
                {TEMPLATE_GROUPS.map((group) => (
                  <React.Fragment key={group.id}>
                    <div className={styles.templateGroupLabel}>
                      {group.label}
                    </div>
                    {TEMPLATES.filter(
                      (template) => template.group === group.id
                    ).map((template) => (
                      <button
                        key={template.id}
                        className={[
                          styles.customSelectOption,
                          template.id === currentTemplate.id
                            ? styles.customSelectOptionActive
                            : "",
                        ].filter(Boolean).join(" ")}
                        onClick={() => {
                          store.setTemplateId(template.id);
                          store.setTextMode("template");
                          setOpenSelect(null);
                          setHoverPreview(null);
                        }}
                        onMouseEnter={(e) => {
                          if (!template.text.includes("\n")) {
                            setHoverPreview(null);
                            return;
                          }
                          const rect = e.currentTarget.getBoundingClientRect();
                          setHoverPreview({
                            template,
                            left: rect.right + 8,
                            top: rect.top,
                          });
                        }}
                        onMouseLeave={() => setHoverPreview(null)}
                        data-testid={`template-${template.id}`}
                      >
                        {template.id === currentTemplate.id ? "> " : "  "}
                        {template.label}
                        <span className={styles.templatePreview}>
                          {template.preview}
                        </span>
                      </button>
                    ))}
                  </React.Fragment>
                ))}
              </div>
            )}
            {openSelect === "template" && hoverPreview && (
              <pre
                className={styles.templateHover}
                data-testid="template-hover"
                style={{
                  left: Math.min(hoverPreview.left, window.innerWidth - 320),
                  top: Math.max(
                    8,
                    Math.min(
                      hoverPreview.top,
                      window.innerHeight - 28 -
                        hoverPreview.template.text.split("\n").length * 18
                    )
                  ),
                }}
              >
                {hoverPreview.template.text}
              </pre>
            )}
          </div>
        </div>
      </div>
      <span className={styles.textPanelHint}>
        {textMode === "lorem"
          ? "drag a region to fill with lorem ipsum"
          : textMode === "template"
          ? `click to place "${currentTemplate.label}" \u2014 ${templateActions.join(", ")}`
          : "click and type. enter commits, shift+enter newline"}
      </span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Box style panel — box-drawing character style for box / line tools
// ---------------------------------------------------------------------------

function BoxStylePanel() {
  const boxStyle = useAppStore((s) => s.boxStyle);
  const selectedToolMode = useAppStore((s) => s.selectedToolMode);
  const current = getBoxStyle(boxStyle);
  const hint =
    selectedToolMode === ToolMode.BOX
      ? "drag corner to corner"
      : "drag start to end. shift changes orientation";

  const renderStyle = (style: (typeof BOX_STYLES)[number]) => {
    const sample = style.dashed
      ? `${style.chars.lineHorizontal}${style.chars.lineVertical}`
      : `${style.chars.cornerTopLeft}${style.chars.lineHorizontal}${style.chars.cornerTopRight}`;
    return (
      <button
        key={style.id}
        className={[
          styles.textModeBtn,
          style.id === current.id ? styles.boxStyleBtnActive : "",
        ].filter(Boolean).join(" ")}
        onClick={() => store.setBoxStyle(style.id)}
        data-testid={`box-style-${style.id}`}
      >
        {style.label} {sample}
      </button>
    );
  };

  return (
    <div className={styles.textPanel} data-testid="box-style-panel">
      <div className={styles.textPanelRow}>
        <span className={styles.textPanelRowLabel}>style:</span>
        {BOX_STYLES.filter((style) => !style.dashed).map(renderStyle)}
      </div>
      <div className={styles.textPanelRow}>
        <span className={styles.textPanelRowLabel}>dashed:</span>
        {BOX_STYLES.filter((style) => style.dashed).map(renderStyle)}
      </div>
      <span className={styles.textPanelHint}>{hint}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Help content (table layout with colored shortcuts and links)
// ---------------------------------------------------------------------------

function HelpContent() {
  const route = useAppStore((s) => s.route);
  const isShared = Boolean(route.shareSpec);
  const cmd = ctrlOrCmd();

  const divider = "\u2500".repeat(40);

  return (
    <div className={styles.helpContent}>
      <div className={styles.helpExplainer}>
        asciiflow is a free tool for drawing technical diagrams as text, to embed in source code, docs, and anywhere plain text is used.
      </div>
      <div className={styles.helpDivider} />
      <div className={styles.helpSection}>tools</div>
      <div className={styles.helpGrid}>
        <span style={{ color: "var(--color-cyan)" }}>box</span>
        <span>drag corner to corner</span>
        <span style={{ color: "var(--color-success)" }}>select</span>
        <span>drag to resize/move. <Kbd>{cmd}+c</Kbd>/<Kbd>{cmd}+v</Kbd> copy/paste, <Kbd>delete</Kbd> erase, <Kbd>shift</Kbd> force select</span>
        <span style={{ color: "var(--color-orange)" }}>draw</span>
        <span>freeform. press any key to change character</span>
        <span style={{ color: "var(--color-purple)" }}>arrow / line</span>
        <span>drag start to end. <Kbd>shift</Kbd> changes orientation</span>
        <span style={{ color: "var(--color-warning)" }}>text</span>
        <span>click and type. <Kbd>enter</Kbd> commit, <Kbd>shift+enter</Kbd> newline</span>
      </div>
      <div className={styles.helpDivider} />
      <div className={styles.helpSection}>navigation</div>
      <div className={styles.helpGrid}>
        <span><Kbd>scroll</Kbd></span>
        <span>pan</span>
        <span><Kbd>shift+scroll</Kbd></span>
        <span>pan horizontally</span>
        <span><Kbd>middle-click</Kbd></span>
        <span>free pan</span>
        <span><Kbd>{cmd}+scroll</Kbd></span>
        <span>zoom</span>
        {!isShared && (
          <>
            <span><Kbd>{cmd}+z</Kbd></span>
            <span>undo</span>
            <span><Kbd>{cmd}+shift+z</Kbd></span>
            <span>redo</span>
          </>
        )}
        <span><Kbd>alt</Kbd></span>
        <span>show tool shortcuts</span>
      </div>
      {!isShared && (
        <>
          <div className={styles.helpDivider} />
          <div className={styles.helpSection}>fix</div>
          <div className={styles.helpGrid}>
            <ActionBtn
              color="var(--color-success)"
              onClick={() => store.fixZigzagEdges()}
              title="Auto-find box borders and repair character-width misalignment"
              data-testid="fix-zigzag-button"
            >
              fix zigzag edges
            </ActionBtn>
            <span>auto-find box borders and fix zigzag edges from character-width errors</span>
          </div>
        </>
      )}
      <div className={styles.helpDivider} />
      <div className={styles.helpSection}>links</div>
      <div>
        <a className={styles.helpLink} href="https://github.com/lewish/asciiflow" target="_blank" rel="noopener">github</a>
        {" \u2502 "}
        <a className={styles.helpLink} href="https://github.com/lewish/asciiflow/issues/new" target="_blank" rel="noopener">file a bug</a>
        {" \u2502 "}
        <a className={styles.helpLink} href="https://asciiflow.com" target="_blank" rel="noopener">stable</a>
        {" │ "}
        <a className={styles.helpLink} href="/legacy/">legacy version</a>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// File panel (flat rows in second row — no dialogs)
// ---------------------------------------------------------------------------

function FilePanel() {
  const history = useHistory();
  const route = useAppStore((s) => s.route);
  const localDrawingIds = useAppStore((s) => s.localDrawingIds);
  const canvasVersion = useAppStore((s) => s.canvasVersion);

  return (
    <div className={styles.fileList}>
      {store.drawings.map((drawingId) => (
        <FileRow
          key={drawingId.toString()}
          drawingId={drawingId}
          active={route.toString() === drawingId.toString()}
        />
      ))}
      <NewDrawingRow />
    </div>
  );
}

function FileRow({
  drawingId,
  active,
}: {
  drawingId: DrawingId;
  active: boolean;
}) {
  const history = useHistory();
  const [renaming, setRenaming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const renameRef = useRef<HTMLInputElement>(null);

  const name = drawingId.localId
    ? drawingId.localId
    : drawingId.shareSpec
    ? new DrawingStringifier().deserialize(drawingId.shareSpec).name
    : "default";
  const isShared = Boolean(drawingId.shareSpec);

  useEffect(() => {
    if (renaming && renameRef.current) {
      renameRef.current.focus();
      renameRef.current.select();
    }
  }, [renaming]);

  function handleRenameSubmit() {
    if (!renameRef.current) return;
    const newName = renameRef.current.value.trim();
    if (newName && newName !== name && isValidDrawingName(newName)) {
      store.renameDrawing(drawingId.localId, newName);
      history.push(DrawingId.local(newName).href);
    }
    setRenaming(false);
  }

  function handleDelete() {
    store.deleteDrawing(drawingId);
    history.push(
      store.drawings.length > 0
        ? store.drawings[0].href
        : DrawingId.local(null).href
    );
    setConfirmingDelete(false);
  }

  return (
    <div
      className={[styles.fileRow, active ? styles.fileRowActive : ""]
        .filter(Boolean)
        .join(" ")}
    >
      {renaming ? (
        <input
          ref={renameRef}
          className={styles.fileRowRenameInput}
          defaultValue={name}
          onKeyDown={(e) => {
            stopKeys(e);
            if (e.key === "Enter") handleRenameSubmit();
            if (e.key === "Escape") setRenaming(false);
          }}
          onKeyPress={stopKeys}
          onBlur={() => setRenaming(false)}
        />
      ) : (
        <button
          className={styles.fileRowName}
          style={active ? { fontWeight: "bold" } : undefined}
          onClick={(e) => {
            history.push(drawingId.href);
            e.preventDefault();
          }}
        >
          {active ? `> ${name}` : `  ${name}`}
        </button>
      )}
      {!renaming && !confirmingDelete && (
        <div className={styles.fileRowActions}>
          {isShared ? (
            <ForkDrawingButton drawingId={drawingId} />
          ) : (
            <>
              <button className={styles.fileRowAction} onClick={() => setRenaming(true)}>rename</button>
              <ShareButton drawingId={drawingId} />
              {active && (
                <button
                  className={styles.fileRowAction}
                  style={{ color: "var(--color-warning)" }}
                  onClick={() => store.currentCanvas.clear()}
                >
                  clear
                </button>
              )}
              <button
                className={styles.fileRowAction}
                style={{ color: "var(--color-danger)" }}
                onClick={() => setConfirmingDelete(true)}
              >
                delete
              </button>
            </>
          )}
        </div>
      )}
      {confirmingDelete && (
        <span className={styles.fileRowConfirm}>
          delete?{" "}
          <button
            className={styles.fileRowAction}
            style={{ color: "var(--color-danger)" }}
            onClick={handleDelete}
          >
            yes
          </button>
          {" "}
          <button
            className={styles.fileRowAction}
            onClick={() => setConfirmingDelete(false)}
          >
            no
          </button>
        </span>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// File action buttons (inline in file rows)
// ---------------------------------------------------------------------------

function NewDrawingRow() {
  const history = useHistory();
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function getDefaultName() {
    let defaultName = "untitled";
    for (let i = 2; true; i++) {
      if (!isValidDrawingName(defaultName)) {
        defaultName = `untitled ${i}`;
      } else {
        break;
      }
    }
    return defaultName;
  }

  useEffect(() => {
    if (creating && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [creating]);

  function handleCreate() {
    if (!inputRef.current) return;
    const name = inputRef.current.value.trim();
    if (name && isValidDrawingName(name)) {
      store.setLocalDrawingIds([
        ...store.localDrawingIds,
        DrawingId.local(name),
      ]);
      history.push(DrawingId.local(name).href);
    }
    setCreating(false);
  }

  return (
    <div className={styles.fileRow}>
      {creating ? (
        <input
          ref={inputRef}
          className={styles.fileRowRenameInput}
          defaultValue={getDefaultName()}
          onKeyDown={(e) => {
            stopKeys(e);
            if (e.key === "Enter") handleCreate();
            if (e.key === "Escape") setCreating(false);
          }}
          onKeyPress={stopKeys}
          onBlur={() => setCreating(false)}
        />
      ) : (
        <button
          className={styles.fileRowName}
          style={{ color: "var(--color-accent)" }}
          onClick={() => setCreating(true)}
        >
          [new drawing]
        </button>
      )}
    </div>
  );
}

function ForkDrawingButton({ drawingId }: { drawingId: DrawingId }) {
  const history = useHistory();
  const drawing = new DrawingStringifier().deserialize(drawingId.shareSpec);
  const defaultName = drawing.name;
  const [name, setName] = useState(defaultName);
  const valid = isValidDrawingName(name);

  return (
    <ControlledDialog
      button={
        <button className={styles.fileRowAction}>fork</button>
      }
      title="fork drawing"
      confirmButton={
        <Button
          variant="primary"
          onClick={() => {
            store.saveDrawing(drawingId, name);
            history.push(DrawingId.local(name).href);
          }}
        >
          fork
        </Button>
      }
    >
      <p>save this shared drawing locally so it can be edited.</p>
      <TextField
        label="name"
        error={!valid}
        helperText={!valid ? "name already exists." : undefined}
        defaultValue={defaultName}
        autoFocus
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => setName(e.target.value)}
      />
    </ControlledDialog>
  );
}

function ShareButton({ drawingId }: { drawingId: DrawingId }) {
  const [toastOpen, setToastOpen] = useState(false);
  return (
    <>
      <button
        className={styles.fileRowAction}
        onClick={() => {
          navigator.clipboard.writeText(
            `${window.location.protocol}//${window.location.host}${window.location.pathname}#${DrawingId.share(store.canvas(drawingId).shareSpec).href})`
          );
          setToastOpen(true);
        }}
      >
        share
      </button>
      <Toast
        open={toastOpen}
        message="copied link to clipboard"
        onClose={() => setToastOpen(false)}
      />
    </>
  );
}

// ---------------------------------------------------------------------------
// Shared drawing banner
// ---------------------------------------------------------------------------

function SharedBanner({ drawingId }: { drawingId: DrawingId }) {
  return (
    <div className={styles.sharedBanner}>
      <span>shared drawing (read-only)</span>
      <ForkButton drawingId={drawingId} />
    </div>
  );
}

function ForkButton({ drawingId }: { drawingId: DrawingId }) {
  const history = useHistory();
  const drawing = new DrawingStringifier().deserialize(drawingId.shareSpec);
  const defaultName = drawing.name;
  const [name, setName] = useState(defaultName);
  const valid = isValidDrawingName(name);

  return (
    <ControlledDialog
      button={<Button variant="primary">fork & edit</Button>}
      title="fork drawing"
      confirmButton={
        <Button
          variant="primary"
          onClick={() => {
            store.saveDrawing(drawingId, name);
            history.push(DrawingId.local(name).href);
          }}
        >
          fork
        </Button>
      }
    >
      <p>save this shared drawing locally so it can be edited.</p>
      <TextField
        label="name"
        error={!valid}
        helperText={!valid ? "name already exists." : undefined}
        defaultValue={defaultName}
        autoFocus
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => setName(e.target.value)}
      />
    </ControlledDialog>
  );
}

// ---------------------------------------------------------------------------
// Utilities
// ---------------------------------------------------------------------------

function ctrlOrCmd() {
  if (navigator.platform.toLowerCase().startsWith("mac")) {
    return "cmd";
  }
  return "ctrl";
}

function isValidDrawingName(name: string) {
  return !store.localDrawingIds.some(
    (drawingId) =>
      DrawingId.local(name).toString() === drawingId.toString()
  );
}
