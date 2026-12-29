import test from "node:test";
import assert from "node:assert/strict";
import { paginate } from "../../src/paginate.ts";

test("third page of 45 items with pageSize 20", () => {
  const items = Array.from({ length: 45 }, (_, i) => i + 1);
  assert.deepEqual(paginate(items, 3, 20), {
    items: [41, 42, 43, 44, 45],
    page: 3,
    pageSize: 20,
    total: 45,
    pages: 3,
  });
});
