import { test } from "node:test";
import assert from "node:assert/strict";
import { byProject, overviewRows, selectionCost, constrainDraft, runPath } from "../app/studio.ts";
import type { Update } from "../app/visual-updates.ts";
const row = (slug: string, key: string, kind: Update["kind"]): Update => ({
  slug,
  kind,
  key,
  priority: 0,
  label: key,
  detail: key,
  at: 100,
});

test("grouping a decision and blocker never discards their separate actions", () => {
  const a = row("alpha", "first", "decision"),
    b = row("beta", "second", "blocked"),
    c = row("alpha", "third", "blocked");
  const buckets = overviewRows([a, b, c, row("alpha", "last", "request"), row("", "owner", "review")]);
  assert.deepEqual(byProject(buckets[0]), [[a, c], [b]]);
  assert.equal(buckets[1].length, 1);
  assert.equal(buckets[6].length, 1);
});
test("project focus excludes unrelated lead and owner updates and keeps each attempt", () => {
  const r1 = row("p", "a", "run"),
    r2 = row("p", "b", "run");
  const focused = overviewRows([r1, row("q", "c", "run"), row("", "d", "request"), r2], "p");
  assert.deepEqual(focused[2], [r1, r2]);
  assert.deepEqual(focused[1], []);
});
test("a replay graph advances only at observed timestamps", () => {
  assert.equal(runPath([], 10), "");
  assert.equal(
    runPath(
      [
        { t: 25, n: 2 },
        { t: 100, n: 10 },
      ],
      10,
    ),
    "M0 40H25.00V32.00H100.00V0.00H100",
  );
});
test("estimates only cover selected options at the quoted sample size", () => {
  assert.equal(selectionCost([1, 4, 7], [1], 50, 50), 8);
  assert.equal(selectionCost([1, 4, 7], [1], 40, 50), null);
  assert.equal(selectionCost([1, 4], [0, 1], 50, 50), null);
  assert.equal(selectionCost(undefined, [], 100, 100), null);
});
test("a budget edits a review draft and never authorizes execution", () => {
  const d = "Plan only. Do not run it yet.";
  for (const invalid of ["-1", "2.5.0", "1e3", "Infinity", "2.125", "10000000"]) assert.equal(constrainDraft(d, invalid, 50), null);
  assert.equal(constrainDraft(null, "5", 10), null);
  assert.equal(constrainDraft(d, "", null), d);
  assert.match(constrainDraft(d, "0", 3)!, /Do not run.*\$0\.00.*smaller design/);
  assert.match(constrainDraft(d, "10.50", null)!, /\$10\.50.*Confirm the estimate/);
});
