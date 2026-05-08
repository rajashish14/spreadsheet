import { useState, useCallback, useEffect, useMemo, useRef } from "react";
import "./App.css";
import { recalculate, createGrid, DEFAULT_COLUMN_COUNT, DEFAULT_ROW_COUNT } from "./spreadsheetEngine.js";

const STORAGE_KEY = "spreadsheet-engine-sheet-state";
const DEFAULT_COL_WIDTH = 80;
const DEFAULT_ROW_HEIGHT = 23;

function loadSavedSheetState() {
  if (typeof window === "undefined") return null;

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;

    const parsed = JSON.parse(stored);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function createSizeMap(keys, fallbackValue, savedMap) {
  return Object.fromEntries(keys.map((key) => [key, savedMap?.[key] ?? fallbackValue]));
}

function splitCellKey(key, rows) {
  const upper = String(key).toUpperCase();
  const rowTokens = [...rows].map((row) => String(row)).sort((a, b) => b.length - a.length || Number(b) - Number(a));
  for (const rowToken of rowTokens) {
    if (upper.endsWith(rowToken)) {
      return {
        col: upper.slice(0, upper.length - rowToken.length),
        row: Number(rowToken),
      };
    }
  }
  return null;
}

function formatValue(val) {
  if (val === "" || val == null) return "";
  if (typeof val === "number") {
    if (Number.isInteger(val)) return String(val);
    const rounded = Math.round(val * 1e10) / 1e10;
    return String(rounded);
  }
  return String(val);
}

export default function App() {
  const [savedState] = useState(() => loadSavedSheetState());
  const [columnCount, setColumnCount] = useState(() => savedState?.columnCount ?? DEFAULT_COLUMN_COUNT);
  const [rowCount, setRowCount] = useState(() => savedState?.rowCount ?? DEFAULT_ROW_COUNT);
  const [draftColumnCount, setDraftColumnCount] = useState(() => savedState?.columnCount ?? DEFAULT_COLUMN_COUNT);
  const [draftRowCount, setDraftRowCount] = useState(() => savedState?.rowCount ?? DEFAULT_ROW_COUNT);

  const grid = useMemo(() => createGrid(columnCount, rowCount), [columnCount, rowCount]);
  const { cols: COLS, rows: ROWS } = grid;

  const [raw, setRaw] = useState(() => savedState?.raw ?? {});
  const [computed, setComputed] = useState(() => recalculate(savedState?.raw ?? {}, {}, null, grid));
  const [activeCell, setActiveCell] = useState(null);
  const [editVal, setEditVal] = useState("");
  const [history, setHistory] = useState(() => [savedState?.raw ?? {}]);
  const [histIdx, setHistIdx] = useState(0);
  const [columnWidths, setColumnWidths] = useState(() =>
    createSizeMap(COLS, DEFAULT_COL_WIDTH, savedState?.columnWidths)
  );
  const [rowHeights, setRowHeights] = useState(() => createSizeMap(ROWS, DEFAULT_ROW_HEIGHT, savedState?.rowHeights));

  const cellInputRef = useRef(null);
  const fbarInputRef = useRef(null);
  const resizeRef = useRef(null);
  const measureCanvasRef = useRef(null);

  const applyRaw = useCallback((nextRaw, changedKeys = null) => {
    setRaw(nextRaw);
    setComputed((prevComputed) => recalculate(nextRaw, prevComputed, changedKeys, { cols: COLS, rows: ROWS }));
  }, [grid]);

  const commitCell = useCallback(
    (key, val) => {
      if (!key) return;
      const nextRaw = { ...raw };
      if (!val || val === "") {
        delete nextRaw[key];
      } else {
        nextRaw[key] = val;
      }
      const nextHistory = history.slice(0, histIdx + 1).concat([nextRaw]);
      setHistory(nextHistory);
      setHistIdx(nextHistory.length - 1);
      applyRaw(nextRaw, [key]);
    },
    [raw, history, histIdx, applyRaw]
  );

  const undo = useCallback(() => {
    if (histIdx > 0) {
      const ni = histIdx - 1;
      setHistIdx(ni);
      applyRaw(history[ni]);
    }
  }, [histIdx, history, applyRaw]);

  const redo = useCallback(() => {
    if (histIdx < history.length - 1) {
      const ni = histIdx + 1;
      setHistIdx(ni);
      applyRaw(history[ni]);
    }
  }, [histIdx, history, applyRaw]);

  useEffect(() => {
    const handler = (e) => {
      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && !e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        undo();
      }
      if (isMod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        redo();
      }
      if (isMod && e.shiftKey && e.key.toLowerCase() === "z") {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, redo]);

  useEffect(() => {
    if (activeCell) {
      setTimeout(() => cellInputRef.current?.focus(), 0);
    }
  }, [activeCell]);

  useEffect(() => {
    setColumnWidths((prev) => createSizeMap(COLS, DEFAULT_COL_WIDTH, prev));
    setRowHeights((prev) => createSizeMap(ROWS, DEFAULT_ROW_HEIGHT, prev));
    setComputed(recalculate(raw, {}, null, grid));
    if (activeCell && !grid.allCells.includes(activeCell)) {
      setActiveCell(null);
      setEditVal("");
    }
  }, [grid]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        raw,
        columnCount,
        rowCount,
        columnWidths,
        rowHeights,
      })
    );
  }, [raw, columnCount, rowCount, columnWidths, rowHeights]);

  const measureColumnWidth = useCallback(
    (col) => {
      if (typeof document === "undefined") return 80;
      if (!measureCanvasRef.current) {
        measureCanvasRef.current = document.createElement("canvas");
      }

      const context = measureCanvasRef.current.getContext("2d");
      if (!context) return 80;

      context.font = '11px "Cascadia Mono", "Courier New", monospace';

      const labelWidth = context.measureText(col).width;
      const valueWidths = ROWS.map((row) => {
        const key = `${col}${row}`;
        return context.measureText(formatValue(computed[key])).width;
      });

      const widest = Math.max(labelWidth, ...valueWidths, 24);
      return Math.max(56, Math.min(320, Math.ceil(widest + 18)));
    },
    [computed]
  );

  useEffect(() => {
    const stopResize = () => {
      resizeRef.current = null;
    };

    const handleMove = (e) => {
      const resizeState = resizeRef.current;
      if (!resizeState) return;
      if (resizeState.type === "col") {
        const nextWidth = Math.max(56, Math.min(320, resizeState.startSize + (e.clientX - resizeState.startX)));
        setColumnWidths((prev) => ({ ...prev, [resizeState.key]: nextWidth }));
      }
      if (resizeState.type === "row") {
        const nextHeight = Math.max(20, Math.min(120, resizeState.startSize + (e.clientY - resizeState.startY)));
        setRowHeights((prev) => ({ ...prev, [resizeState.key]: nextHeight }));
      }
    };

    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", stopResize);
    window.addEventListener("pointercancel", stopResize);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", stopResize);
      window.removeEventListener("pointercancel", stopResize);
    };
  }, []);

  const startResize = (e, type, key) => {
    e.preventDefault();
    e.stopPropagation();
    resizeRef.current = {
      type,
      key,
      startX: e.clientX,
      startY: e.clientY,
      startSize: type === "col" ? columnWidths[key] ?? DEFAULT_COL_WIDTH : rowHeights[key] ?? DEFAULT_ROW_HEIGHT,
    };
  };

  const autoFitColumn = useCallback(
    (col) => {
      const nextWidth = measureColumnWidth(col);
      setColumnWidths((prev) => ({ ...prev, [col]: nextWidth }));
    },
    [measureColumnWidth]
  );

  const activateCell = (key) => {
    setActiveCell(key);
    setEditVal(raw[key] ?? "");
  };

  const deactivateCell = (key, val) => {
    commitCell(key, val);
    setActiveCell(null);
  };

  const handleKeyDown = (e, key) => {
    if (e.key === "Escape") {
      setEditVal(raw[key] ?? "");
      setActiveCell(null);
      return;
    }
    if (e.key !== "Enter" && e.key !== "Tab") return;
    e.preventDefault();

    const parsedKey = splitCellKey(key, ROWS);
    if (!parsedKey) return;
    const { col, row } = parsedKey;
    const colIdx = COLS.indexOf(col);

    const nextKey =
      e.key === "Enter"
        ? row < ROWS.length
          ? `${col}${row + 1}`
          : null
        : colIdx < COLS.length - 1
        ? `${COLS[colIdx + 1]}${row}`
        : null;

    commitCell(key, editVal);
    setActiveCell(null);

    if (nextKey) {
      setTimeout(() => activateCell(nextKey), 0);
    }
  };

  const handleCellBlur = (e, key) => {
    if (e.relatedTarget === fbarInputRef.current) return;
    deactivateCell(key, editVal);
  };

  const handleFbarBlur = (e) => {
    if (!activeCell) return;
    if (e.relatedTarget === cellInputRef.current) return;
    deactivateCell(activeCell, editVal);
  };

  const clearAll = () => {
    const nextRaw = {};
    const nextHistory = history.slice(0, histIdx + 1).concat([nextRaw]);
    setHistory(nextHistory);
    setHistIdx(nextHistory.length - 1);
    applyRaw(nextRaw);
    setActiveCell(null);
  };

  const applyGridSize = () => {
    const nextColumns = Math.max(1, Math.min(52, Number.parseInt(draftColumnCount, 10) || DEFAULT_COLUMN_COUNT));
    const nextRows = Math.max(1, Math.min(1000, Number.parseInt(draftRowCount, 10) || DEFAULT_ROW_COUNT));
    setColumnCount(nextColumns);
    setRowCount(nextRows);
    setDraftColumnCount(nextColumns);
    setDraftRowCount(nextRows);
  };

  const filledCells = Object.keys(raw).length;
  const formulaCells = Object.values(raw).filter((value) => String(value).startsWith("=")).length;
  const errorCells = Object.values(computed).filter((value) => typeof value === "string" && value.startsWith("#")).length;

  const formulaHints = [
    { label: "Direct math", example: "=A1+B2" },
    { label: "Range totals", example: "=SUM(A1:A3)" },
    { label: "Conditional logic", example: "=IF(A1>0, 1, 0)" },
    { label: "Spread analysis", example: "=MEDIAN(A1:A3)" },
  ];

  const shortcuts = [
    "Enter: move down",
    "Tab: move right",
    "Esc: cancel edit",
    "Ctrl/Cmd+Z: undo",
    "Ctrl/Cmd+Y: redo",
  ];

  return (
    <div className="app-container">
      <header className="topbar" aria-label="Application header">
        <div className="topbar-brand">
          <span className="topbar-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <rect x="3" y="3" width="18" height="18" rx="2" />
              <path d="M3 9h18M3 15h18M9 3v18M15 3v18" />
            </svg>
          </span>
          <div>
            <strong>Spreadsheet Engine</strong>
            <span>Clean grid, live formulas, instant feedback</span>
          </div>
        </div>

        <div className="topbar-pills" aria-label="Capabilities">
          <span className="topbar-chip topbar-chip-accent">{COLS.length} × {ROWS.length} grid</span>
          <span className="topbar-chip topbar-chip-soft">Live formulas</span>
          <span className="topbar-chip topbar-chip-soft">Circular protection</span>
        </div>

        <div className="topbar-meta">
          <span>Active: {activeCell || "None"}</span>
          <button className="topbar-link" onClick={clearAll} type="button">
            Reset sheet
          </button>
        </div>
      </header>

      <section className="sheet-shell">
        <div className="workspace-grid">
          <div className="workspace-main">
            <div className="toolbar">
              <span className="toolbar-brand">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <line x1="3" y1="9" x2="21" y2="9" />
                  <line x1="3" y1="15" x2="21" y2="15" />
                  <line x1="9" y1="3" x2="9" y2="21" />
                  <line x1="15" y1="3" x2="15" y2="21" />
                </svg>
                Sheet controls
              </span>
              <div className="toolbar-sep" />
              <button className="tbtn" onClick={undo} disabled={histIdx === 0} aria-label="Undo">
                ↩ Undo
              </button>
              <button className="tbtn" onClick={redo} disabled={histIdx >= history.length - 1} aria-label="Redo">
                ↪ Redo
              </button>
              <div className="grid-size-control" aria-label="Grid size controls">
                <label>
                  <span>Cols</span>
                  <input
                    type="number"
                    min="1"
                    max="52"
                    value={draftColumnCount}
                    onChange={(e) => setDraftColumnCount(e.target.value)}
                  />
                </label>
                <label>
                  <span>Rows</span>
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={draftRowCount}
                    onChange={(e) => setDraftRowCount(e.target.value)}
                  />
                </label>
                <button className="tbtn" onClick={applyGridSize} type="button" aria-label="Apply grid size">
                  Apply size
                </button>
              </div>
              <div className="toolbar-spacer" />
              <button className="tbtn tbtn-danger" onClick={clearAll} aria-label="Clear all cells">
                ✕ Clear All
              </button>
            </div>

            <div className="formula-bar">
              <div className="fbar-addr">{activeCell || ""}</div>
              <div className="fbar-fx" aria-hidden="true">
                fx
              </div>
              <input
                ref={fbarInputRef}
                className="fbar-input"
                value={activeCell ? editVal : ""}
                readOnly={!activeCell}
                onChange={(e) => activeCell && setEditVal(e.target.value)}
                onKeyDown={(e) => activeCell && handleKeyDown(e, activeCell)}
                onBlur={handleFbarBlur}
                placeholder="Select a cell to edit…"
                spellCheck={false}
                aria-label="Formula bar"
              />
            </div>

            <div className="grid-wrapper" role="grid" aria-label="Spreadsheet grid">
              <table className="grid-table">
                <thead>
                  <tr>
                    <th className="corner-header" aria-hidden="true" />
                    {COLS.map((col) => (
                      <th key={col} className="col-header" scope="col" style={{ width: columnWidths[col], minWidth: columnWidths[col] }}>
                        <span className="col-header-label">{col}</span>
                        <button
                          type="button"
                          className="col-resizer"
                          aria-label={`Resize column ${col}`}
                          onPointerDown={(e) => startResize(e, "col", col)}
                          onDoubleClick={() => autoFitColumn(col)}
                        />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {ROWS.map((row) => (
                    <tr key={row} style={{ height: rowHeights[row], minHeight: rowHeights[row], maxHeight: rowHeights[row] }}>
                      <th className="row-header" scope="row" style={{ height: rowHeights[row], minHeight: rowHeights[row], maxHeight: rowHeights[row] }}>
                        {row}
                        <button
                          type="button"
                          className="row-resizer"
                          aria-label={`Resize row ${row}`}
                          onPointerDown={(e) => startResize(e, "row", row)}
                        />
                      </th>
                      {COLS.map((col) => {
                        const key = `${col}${row}`;
                        const isActive = activeCell === key;
                        const val = computed[key];
                        const isError = typeof val === "string" && val.startsWith("#");
                        const isNum = typeof val === "number";
                        const colWidth = columnWidths[col] ?? 80;
                        const rowHeight = rowHeights[row] ?? DEFAULT_ROW_HEIGHT;

                        return (
                          <td
                            key={key}
                            className={`cell${isActive ? " cell-active" : ""}`}
                            style={{ width: colWidth, minWidth: colWidth, maxWidth: colWidth, height: rowHeight, minHeight: rowHeight, maxHeight: rowHeight }}
                            onClick={() => !isActive && activateCell(key)}
                            role="gridcell"
                            aria-label={`Cell ${key}: ${formatValue(val)}`}
                          >
                            {isActive ? (
                              <input
                                ref={cellInputRef}
                                className="cell-input"
                                value={editVal}
                                onChange={(e) => {
                                  setEditVal(e.target.value);
                                  if (fbarInputRef.current) {
                                    fbarInputRef.current.value = e.target.value;
                                  }
                                }}
                                onKeyDown={(e) => handleKeyDown(e, key)}
                                onBlur={(e) => handleCellBlur(e, key)}
                                spellCheck={false}
                                aria-label={`Editing cell ${key}`}
                              />
                            ) : (
                              <div className={`cell-display${isError ? " cell-error" : isNum ? " cell-number" : " cell-text"}`}>
                                {formatValue(val)}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="help-bar">
              <span>
                Type values or formulas like <code>=A1+B2</code> &nbsp;·&nbsp; <kbd>Enter</kbd> move down &nbsp; <kbd>Tab</kbd> move right &nbsp; <kbd>Esc</kbd> cancel
              </span>
              <span>
                <kbd>Ctrl+Z</kbd> undo &nbsp; <kbd>Ctrl+Y</kbd> redo &nbsp;·&nbsp; Use grid size controls to resize the sheet &nbsp;·&nbsp; Double-click a column edge to auto-fit &nbsp;·&nbsp; Drag row edges to resize height &nbsp;·&nbsp; <span className="badge-err">#CIRCULAR</span> circular ref &nbsp; <span className="badge-err">#ERROR</span> invalid formula
              </span>
            </div>
          </div>

          <aside className="workspace-side" aria-label="Formula guidance panel">
            <section className="panel-card panel-status">
              <div className="panel-label">Sheet status</div>
              <div className="panel-stat"><span>Active cell</span><strong>{activeCell || "None"}</strong></div>
              <div className="panel-stat"><span>Filled cells</span><strong>{filledCells}</strong></div>
              <div className="panel-stat"><span>Formula cells</span><strong>{formulaCells}</strong></div>
              <div className="panel-stat"><span>Errors</span><strong>{errorCells}</strong></div>
            </section>

            <section className="panel-card">
              <div className="panel-label">Formula examples</div>
              <div className="side-list">
                {formulaHints.map((item) => (
                  <div key={item.label} className="side-item">
                    <span>{item.label}</span>
                    <code>{item.example}</code>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel-card">
              <div className="panel-label">Keyboard</div>
              <ul className="key-list">
                {shortcuts.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      </section>
    </div>
  );
}
