import * as React from "react";
import { listMonospaceFonts } from "#asciiflow/client/font";
import { store, useAppStore } from "#asciiflow/client/store";
import styles from "#asciiflow/client/ui/components.module.css";

/**
 * Font family picker with two extras over a plain list:
 * - every option is rendered with the font it names (and a monospace fallback),
 *   so the label doubles as a preview;
 * - the option list is virtualised, so hundreds of system font families scroll
 *   without creating hundreds of DOM nodes.
 */

const ROW_HEIGHT = 32;
const LIST_HEIGHT = 224;
const OVERSCAN = 3;

/** CSS font-family for previewing a family name (with a safe fallback). */
function previewStack(family: string): string {
  return `"${family.replace(/"/g, "")}", monospace`;
}

export function FontSelect({
  value,
  options,
  onChange,
}: {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [scrollTop, setScrollTop] = React.useState(0);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);

  // Close on outside click or Escape.
  React.useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  // Centre the current selection in the list whenever the panel opens.
  React.useEffect(() => {
    if (!open || !listRef.current) return;
    const selected = Math.max(
      0,
      options.findIndex((option) => option.value === value)
    );
    const maxScroll = Math.max(0, options.length * ROW_HEIGHT - LIST_HEIGHT);
    const target = selected * ROW_HEIGHT - (LIST_HEIGHT - ROW_HEIGHT) / 2;
    listRef.current.scrollTop = Math.max(0, Math.min(target, maxScroll));
    setScrollTop(listRef.current.scrollTop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const visibleCount = Math.ceil(LIST_HEIGHT / ROW_HEIGHT) + OVERSCAN * 2;
  const last = Math.min(options.length, first + visibleCount);
  const visible = options.slice(first, last);

  return (
    <div className={styles.fontSelect} ref={rootRef}>
      <button
        className={styles.fontSelectTrigger}
        style={{ fontFamily: previewStack(value) }}
        onClick={() => setOpen(!open)}
        title={value}
      >
        {value}{" "}
        <span className={styles.fontSelectChevron}>
          {open ? "\u25b2" : "\u25bc"}
        </span>
      </button>
      {open && (
        <div className={styles.fontSelectPanel}>
          <div
            className={styles.fontSelectList}
            ref={listRef}
            style={{ height: LIST_HEIGHT }}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            role="listbox"
          >
            <div
              className={styles.fontSelectSizer}
              style={{ height: options.length * ROW_HEIGHT }}
            >
              {visible.map((option, i) => {
                const index = first + i;
                return (
                  <button
                    key={option.value}
                    role="option"
                    aria-selected={option.value === value}
                    className={[
                      styles.fontSelectOption,
                      option.value === value
                        ? styles.fontSelectOptionActive
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" ")}
                    style={{
                      top: index * ROW_HEIGHT,
                      height: ROW_HEIGHT,
                      fontFamily: previewStack(option.label),
                    }}
                    title={option.label}
                    onClick={() => {
                      onChange(option.value);
                      setOpen(false);
                    }}
                  >
                    {option.value === value ? "> " : "  "}
                    {option.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Monospace family list shared by the View panel and the export preview, so
 * both pickers offer the same families and stay in sync through the store.
 */
export function useMonospaceFonts() {
  const fontFamily = useAppStore((s) => s.fontFamily);
  const [fonts, setFonts] = React.useState<string[]>([]);
  React.useEffect(() => {
    let cancelled = false;
    listMonospaceFonts().then(({ families }) => {
      if (!cancelled) setFonts(families);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const options = React.useMemo(
    () =>
      (fonts.indexOf(fontFamily) < 0 ? [fontFamily] : [])
        .concat(fonts)
        .map((family) => ({ value: family, label: family })),
    [fonts, fontFamily]
  );
  return { fontFamily, fonts, setFonts, options };
}

/** Standalone picker that writes straight to the store. */
export function FontPicker() {
  const { fontFamily, options } = useMonospaceFonts();
  return (
    <FontSelect
      value={fontFamily}
      options={options}
      onChange={(value) => {
        void store.setFontFamily(value);
      }}
    />
  );
}
