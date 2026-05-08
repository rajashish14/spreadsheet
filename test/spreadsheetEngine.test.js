import test from "node:test";
import assert from "node:assert/strict";
import { recalculate, buildDeps, findCircularCells } from "../src/spreadsheetEngine.js";

test("evaluates dependent formulas and propagates changes", () => {
  const raw1 = { A1: "5", B1: "=A1 + 3", C1: "=B1 * 2" };
  const computed1 = recalculate(raw1);
  assert.equal(computed1.A1, 5);
  assert.equal(computed1.B1, 8);
  assert.equal(computed1.C1, 16);

  const raw2 = { A1: "10", B1: "=A1 + 3", C1: "=B1 * 2" };
  const computed2 = recalculate(raw2, computed1, ["A1"]);
  assert.equal(computed2.A1, 10);
  assert.equal(computed2.B1, 13);
  assert.equal(computed2.C1, 26);
});

test("supports SUM and AVERAGE with ranges", () => {
  const raw = { A1: "2", A2: "4", A3: "6", B1: "=SUM(A1:A3)", B2: "=AVERAGE(A1:A3)" };
  const computed = recalculate(raw);
  assert.equal(computed.B1, 12);
  assert.equal(computed.B2, 4);
});

test("supports MIN MAX and COUNT with ranges", () => {
  const raw = {
    A1: "9",
    A2: "4",
    A3: "hello",
    A4: "",
    B1: "=MIN(A1:A4)",
    B2: "=MAX(A1:A4)",
    B3: "=COUNT(A1:A4)",
  };
  const computed = recalculate(raw);
  assert.equal(computed.B1, 4);
  assert.equal(computed.B2, 9);
  assert.equal(computed.B3, 2);
});

test("supports COUNTA MEDIAN and STDEV", () => {
  const raw = {
    A1: "1",
    A2: "3",
    A3: "5",
    A4: "text",
    B1: "=COUNTA(A1:A4)",
    B2: "=MEDIAN(A1:A3)",
    B3: "=STDEV(A1:A3)",
  };
  const computed = recalculate(raw);
  assert.equal(computed.B1, 4);
  assert.equal(computed.B2, 3);
  assert.equal(computed.B3, Math.sqrt(8 / 3));
});

test("supports ABS INT SQRT ROUND and POWER", () => {
  const raw = {
    A1: "-7.8",
    A2: "2.6",
    B1: "=ABS(A1)",
    B2: "=INT(A1)",
    B3: "=SQRT(A2)",
    B4: "=ROUND(A1, 0)",
    B5: "=POWER(A2, 3)",
  };
  const computed = recalculate(raw);
  assert.equal(computed.B1, 7.8);
  assert.equal(computed.B2, -7);
  assert.equal(computed.B3, Math.sqrt(2.6));
  assert.equal(computed.B4, -8);
  assert.equal(computed.B5, 2.6 ** 3);
});

test("supports MOD ROUNDUP ROUNDDOWN XOR and LEN", () => {
  const raw = {
    A1: "7",
    A2: "2",
    A3: "-7.2",
    A4: "hello",
    B1: "=MOD(A1, A2)",
    B2: "=ROUNDUP(A3, 0)",
    B3: "=ROUNDDOWN(A3, 0)",
    B4: "=XOR(A1>3, A2>3, A2>5)",
    B5: "=LEN(A4)",
  };
  const computed = recalculate(raw);
  assert.equal(computed.B1, 1);
  assert.equal(computed.B2, -8);
  assert.equal(computed.B3, -7);
  assert.equal(computed.B4, true);
  assert.equal(computed.B5, 5);
});

test("supports IF AND OR and NOT", () => {
  const raw = {
    A1: "5",
    A2: "0",
    B1: "=IF(A1>3, 10, 20)",
    B2: "=AND(A1>3, A2>0)",
    B3: "=OR(A1>3, A2>0)",
    B4: "=NOT(A2>0)",
  };
  const computed = recalculate(raw);
  assert.equal(computed.B1, 10);
  assert.equal(computed.B2, false);
  assert.equal(computed.B3, true);
  assert.equal(computed.B4, true);
});

test("detects circular references", () => {
  const raw = { A2: "=B2", B2: "=A2" };
  const deps = buildDeps(raw);
  const circular = findCircularCells(deps);
  assert.ok(circular.has("A2"));
  assert.ok(circular.has("B2"));

  const computed = recalculate(raw);
  assert.equal(computed.A2, "#CIRCULAR");
  assert.equal(computed.B2, "#CIRCULAR");
});

test("handles invalid formulas without breaking other cells", () => {
  const raw = { A1: "5", C3: "=A1 +" };
  const computed = recalculate(raw);
  assert.equal(computed.A1, 5);
  assert.equal(computed.C3, "#ERROR");
});
