import test from "node:test";
import assert from "node:assert/strict";
import { paginate } from "../../src/paginate.ts";

const range = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

test("paginate: empty list returns single empty page", () => {
  assert.deepEqual(paginate([], 1, 20), { items: [], page: 1, pageSize: 20, total: 0, pages: 1 });
});

test("paginate: page past end of empty list clamps to page 1", () => {
  assert.deepEqual(paginate([], 5, 50), { items: [], page: 1, pageSize: 50, total: 0, pages: 1 });
});

test("paginate: page past end clamps to last page", () => {
  const r = paginate(range(101), 9, 50);
  assert.deepEqual([r.page, r.pages, r.items], [3, 3, [101]]);
});

test("paginate: exact full page boundary", () => {
  const r = paginate(range(100), 1, 100);
  assert.deepEqual([r.pages, r.items.length, r.items[99]], [1, 100, 100]);
});

test("paginate: second page of size 50", () => {
  const r = paginate(range(120), 2, 50);
  assert.deepEqual([r.items[0], r.items.length, r.total], [51, 50, 120]);
});

for (const bad of [0, 10, 25, 200, -20, 20.5, Number.NaN]) {
  test(`paginate: invalid pageSize ${bad} throws RangeError`, () => {
    assert.throws(() => paginate(range(5), 1, bad), RangeError);
  });
}

for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
  test(`paginate: invalid page ${bad} throws RangeError`, () => {
    assert.throws(() => paginate(range(5), bad, 20), RangeError);
  });
}

test("paginate: input array is not mutated", () => {
  const input = range(30);
  paginate(input, 2, 20);
  assert.deepEqual(input, range(30));
});
