import { Parser } from "expr-eval";

export const DEFAULT_COLUMN_COUNT = 10;
export const DEFAULT_ROW_COUNT = 10;

export function indexToColumnLabel(index) {
  let value = index + 1;
  let label = "";
  while (value > 0) {
    value -= 1;
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26);
  }
  return label;
}

export function columnLabelToIndex(label) {
  return label.split("").reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
}

export function generateColumns(count = DEFAULT_COLUMN_COUNT) {
  return Array.from({ length: count }, (_, index) => indexToColumnLabel(index));
}

export function generateRows(count = DEFAULT_ROW_COUNT) {
  return Array.from({ length: count }, (_, index) => index + 1);
}

export function createGrid(columnCount = DEFAULT_COLUMN_COUNT, rowCount = DEFAULT_ROW_COUNT) {
  const cols = generateColumns(columnCount);
  const rows = generateRows(rowCount);
  return {
    cols,
    rows,
    allCells: cols.flatMap((col) => rows.map((row) => `${col}${row}`)),
  };
}

export const DEFAULT_GRID = createGrid();
export const COLS = DEFAULT_GRID.cols;
export const ROWS = DEFAULT_GRID.rows;
export const ALL_CELLS = DEFAULT_GRID.allCells;

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildCellRefRegex(cols, rows) {
  const colPattern = cols.map(escapeRegex).sort((a, b) => b.length - a.length || a.localeCompare(b)).join("|");
  const rowPattern = rows.map((row) => escapeRegex(String(row))).sort((a, b) => b.length - a.length).join("|");
  return new RegExp(`\\b(?:${colPattern})(?:${rowPattern})\\b`, "gi");
}

function buildCellRefPattern(cols, rows) {
  const colPattern = cols.map(escapeRegex).sort((a, b) => b.length - a.length || a.localeCompare(b)).join("|");
  const rowPattern = rows.map((row) => escapeRegex(String(row))).sort((a, b) => b.length - a.length).join("|");
  return `(?:${colPattern})(?:${rowPattern})`;
}

function normalizeGrid(grid = DEFAULT_GRID) {
  if (Array.isArray(grid)) {
    return { cols: DEFAULT_GRID.cols, rows: DEFAULT_GRID.rows, allCells: grid };
  }
  const cols = grid?.cols ?? DEFAULT_GRID.cols;
  const rows = grid?.rows ?? DEFAULT_GRID.rows;
  const allCells = grid?.allCells ?? cols.flatMap((col) => rows.map((row) => `${col}${row}`));
  return { cols, rows, allCells };
}

function splitCellRef(ref, rows) {
  const upper = String(ref).toUpperCase();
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

const BLANK_CELL = {
  __blank: true,
  valueOf() {
    return 0;
  },
  toString() {
    return "0";
  },
};

export function getCellRefs(expr, grid = DEFAULT_GRID) {
  const { allCells } = normalizeGrid(grid);
  const allCellSet = new Set(allCells);
  const seen = new Set();
  const refs = [];
  for (const [, ref] of String(expr).matchAll(/\b([A-Z]+\d+)\b/gi)) {
    const up = ref.toUpperCase();
    if (allCellSet.has(up) && !seen.has(up)) {
      seen.add(up);
      refs.push(up);
    }
  }
  return refs;
}

export function buildDeps(raw, grid = DEFAULT_GRID) {
  const { cols, rows, allCells } = normalizeGrid(grid);
  const deps = Object.fromEntries(allCells.map((k) => [k, []]));
  for (const [key, val] of Object.entries(raw)) {
    if (val && String(val).startsWith("=")) {
      deps[key] = getCellRefs(String(val).slice(1), { cols, rows, allCells });
    }
  }
  return deps;
}

export function findCircularCells(deps, grid = DEFAULT_GRID) {
  const { allCells } = normalizeGrid(grid);
  const circular = new Set();
  for (const start of allCells) {
    if (!deps[start]?.length) continue;
    const seen = new Set([start]);
    const stack = [...deps[start]];
    while (stack.length > 0) {
      const curr = stack.pop();
      if (curr === start) {
        circular.add(start);
        break;
      }
      if (seen.has(curr)) continue;
      seen.add(curr);
      deps[curr]?.forEach((d) => stack.push(d));
    }
  }
  return circular;
}

export function topologicalSort(deps, circular, grid = DEFAULT_GRID) {
  const { allCells } = normalizeGrid(grid);
  const visited = new Set();
  const order = [];

  function dfs(cell) {
    if (visited.has(cell) || circular.has(cell)) return;
    visited.add(cell);
    deps[cell]?.filter((d) => !circular.has(d)).forEach(dfs);
    order.push(cell);
  }

  allCells.forEach(dfs);
  return order;
}

function expandFunctionRanges(expr, grid = DEFAULT_GRID) {
  const { cols, rows } = normalizeGrid(grid);
  const cellRefPattern = buildCellRefPattern(cols, rows);
  const rangeRegex = new RegExp(`^\\s*(${cellRefPattern})\\s*:\\s*(${cellRefPattern})\\s*$`, "i");

  return expr.replace(/\b(?!AND\b|OR\b|NOT\b)([A-Za-z_][A-Za-z0-9_]*)\s*\(([^()]*)\)/g, (m, fname, argsStr) => {
    const args = [];
    let cur = "";
    let depth = 0;
    for (let i = 0; i < argsStr.length; i++) {
      const ch = argsStr[i];
      if (ch === "," && depth === 0) {
        args.push(cur.trim());
        cur = "";
        continue;
      }
      if (ch === "(") depth++;
      if (ch === ")") depth = Math.max(0, depth - 1);
      cur += ch;
    }
    if (cur.trim() !== "") args.push(cur.trim());

    const expandedArgs = args.flatMap((a) => {
      const rangeMatch = a.match(rangeRegex);
      if (!rangeMatch) return [a];
      const a1 = rangeMatch[1].toUpperCase();
      const a2 = rangeMatch[2].toUpperCase();
      const start = splitCellRef(a1, rows);
      const end = splitCellRef(a2, rows);
      if (!start || !end) return [a];
      const c1i = cols.indexOf(start.col);
      const c2i = cols.indexOf(end.col);
      const out = [];
      if (start.col === end.col) {
        const rmin = Math.min(start.row, end.row);
        const rmax = Math.max(start.row, end.row);
        for (let r = rmin; r <= rmax; r++) out.push(`${start.col}${r}`);
      } else if (start.row === end.row) {
        const cmin = Math.min(c1i, c2i);
        const cmax = Math.max(c1i, c2i);
        for (let ci = cmin; ci <= cmax; ci++) out.push(`${cols[ci]}${start.row}`);
      } else {
        return [a];
      }
      return out;
    });

    return `${fname}(${expandedArgs.join(",")})`;
  });
}

function expandLogicalFunctions(expr) {
  return expr.replace(/\b(AND|OR|NOT)\s*\(([^()]*)\)/gi, (match, fname, argsStr) => {
    const args = [];
    let cur = "";
    let depth = 0;
    for (let i = 0; i < argsStr.length; i++) {
      const ch = argsStr[i];
      if (ch === "," && depth === 0) {
        args.push(cur.trim());
        cur = "";
        continue;
      }
      if (ch === "(") depth++;
      if (ch === ")") depth = Math.max(0, depth - 1);
      cur += ch;
    }
    if (cur.trim() !== "") args.push(cur.trim());

    const op = fname.toUpperCase();
    if (op === "NOT") {
      return `not (${args[0] ?? "false"})`;
    }
    const joiner = op === "AND" ? " and " : " or ";
    return `(${args.map((arg) => `(${arg})`).join(joiner)})`;
  });
}

export function evaluateExpression(expr, computed, grid = DEFAULT_GRID) {
  const { cols, rows } = normalizeGrid(grid);
  const cellRefRegex = buildCellRefRegex(cols, rows);
  const normalized = expandFunctionRanges(
    expandLogicalFunctions(String(expr).replace(cellRefRegex, (m) => m.toUpperCase())),
    grid
  );

  const vars = {};
  normalized.replace(cellRefRegex, (m) => {
    const ref = m.toUpperCase();
    const val = computed[ref];
    if (val === "" || val == null) {
      vars[ref] = BLANK_CELL;
    } else {
      vars[ref] = val;
    }
    return ref;
  });

  const numericArgs = (args) =>
    args.reduce((acc, value) => {
      if (Array.isArray(value)) {
        acc.push(...numericArgs(value));
      } else if (value && value.__blank) {
        return acc;
      } else if (typeof value === "number" && isFinite(value)) {
        acc.push(value);
      }
      return acc;
    }, []);

  vars.SUM = function (...args) {
    return numericArgs(args).reduce((sum, value) => sum + value, 0);
  };

  vars.AVERAGE = function (...args) {
    const values = numericArgs(args);
    if (values.length === 0) return 0;
    const sum = values.reduce((acc, value) => acc + value, 0);
    return sum / values.length;
  };

  vars.MIN = function (...args) {
    const values = numericArgs(args);
    return values.length === 0 ? 0 : Math.min(...values);
  };

  vars.MAX = function (...args) {
    const values = numericArgs(args);
    return values.length === 0 ? 0 : Math.max(...values);
  };

  vars.COUNT = function (...args) {
    return numericArgs(args).length;
  };

  vars.COUNTA = function (...args) {
    const flatten = (values) =>
      values.reduce((acc, value) => {
        if (Array.isArray(value)) {
          acc.push(...flatten(value));
        } else if (value !== null && value !== undefined && value !== "" && !value.__blank) {
          acc.push(value);
        }
        return acc;
      }, []);
    return flatten(args).length;
  };

  vars.MEDIAN = function (...args) {
    const values = numericArgs(args).sort((a, b) => a - b);
    if (values.length === 0) return 0;
    const mid = Math.floor(values.length / 2);
    return values.length % 2 === 0 ? (values[mid - 1] + values[mid]) / 2 : values[mid];
  };

  vars.STDEV = function (...args) {
    const values = numericArgs(args);
    if (values.length === 0) return 0;
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length;
    return Math.sqrt(variance);
  };

  vars.ABS = function (value) {
    return Math.abs(Number(value || 0));
  };

  vars.INT = function (value) {
    return Math.trunc(Number(value || 0));
  };

  vars.SQRT = function (value) {
    const numeric = Number(value || 0);
    if (numeric < 0) throw new Error("math_error");
    return Math.sqrt(numeric);
  };

  vars.ROUND = function (value, digits = 0) {
    const numeric = Number(value || 0);
    const places = Number(digits || 0);
    const factor = 10 ** places;
    return Math.round(numeric * factor) / factor;
  };

  vars.POWER = function (value, exponent) {
    return Number(value || 0) ** Number(exponent || 0);
  };

  vars.IF = function (condition, whenTrue, whenFalse = 0) {
    return condition ? whenTrue : whenFalse;
  };

  vars.MOD = function (value, divisor) {
    return Number(value || 0) % Number(divisor || 1);
  };

  vars.ROUNDUP = function (value, digits = 0) {
    const numeric = Number(value || 0);
    const places = Number(digits || 0);
    const factor = 10 ** places;
    return numeric >= 0 ? Math.ceil(numeric * factor) / factor : Math.floor(numeric * factor) / factor;
  };

  vars.ROUNDDOWN = function (value, digits = 0) {
    const numeric = Number(value || 0);
    const places = Number(digits || 0);
    const factor = 10 ** places;
    return numeric >= 0 ? Math.floor(numeric * factor) / factor : Math.ceil(numeric * factor) / factor;
  };

  vars.XOR = function (...args) {
    return args.filter(Boolean).length % 2 === 1;
  };

  vars.LEN = function (value) {
    return String(value ?? "").length;
  };

  try {
    const parser = new Parser({
      operators: {
        add: true,
        subtract: true,
        multiply: true,
        divide: true,
        power: true,
        conditional: true,
        comparison: true,
        logical: true,
        "in": false,
        assignment: false,
        factorial: false,
      },
    });
    const parsed = parser.parse(normalized);
    const result = parsed.evaluate(vars);
    if (typeof result === "number" && !isFinite(result)) {
      throw new Error("math_error");
    }
    if (typeof result !== "number" && typeof result !== "boolean") {
      throw new Error("math_error");
    }
    return result;
  } catch {
    throw new Error("syntax_error");
  }
}

export function recalculate(raw, prevComputed = {}, changedKeys = null, grid = DEFAULT_GRID) {
  const { allCells } = normalizeGrid(grid);
  const deps = buildDeps(raw, grid);
  const circular = findCircularCells(deps, grid);
  const order = topologicalSort(deps, circular, grid);
  const computed = { ...prevComputed };

  circular.forEach((cell) => {
    computed[cell] = "#CIRCULAR";
  });

  const evaluateCell = (cell) => {
    const rawVal = raw[cell] ?? "";

    if (!String(rawVal).startsWith("=")) {
      if (rawVal === "") {
        computed[cell] = "";
      } else if (String(rawVal).trim() !== "" && !isNaN(rawVal)) {
        computed[cell] = Number(rawVal);
      } else {
        computed[cell] = rawVal;
      }
      return;
    }

    const depRefs = getCellRefs(String(rawVal).slice(1));
    const errorDep = depRefs.find(
      (ref) => typeof computed[ref] === "string" && computed[ref].startsWith("#")
    );

    if (errorDep) {
      computed[cell] = computed[errorDep] === "#CIRCULAR" ? "#CIRCULAR" : "#ERROR";
      return;
    }

    try {
      computed[cell] = evaluateExpression(String(rawVal).slice(1), computed, grid);
    } catch {
      computed[cell] = "#ERROR";
    }
  };

  if (!changedKeys || changedKeys.length === 0) {
    order.forEach(evaluateCell);
    return computed;
  }

  const reverseDeps = Object.fromEntries(allCells.map((c) => [c, []]));
  for (const [cell, refs] of Object.entries(deps)) {
    refs.forEach((ref) => {
      if (reverseDeps[ref]) {
        reverseDeps[ref].push(cell);
      }
    });
  }

  const affected = new Set();
  const stack = [...changedKeys];
  while (stack.length > 0) {
    const curr = stack.pop();
    if (affected.has(curr)) continue;
    affected.add(curr);
    (reverseDeps[curr] || []).forEach((next) => stack.push(next));
  }

  order.forEach((cell) => {
    if (affected.has(cell)) {
      evaluateCell(cell);
    }
  });

  return computed;
}
