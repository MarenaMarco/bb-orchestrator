import assert from "node:assert/strict";
import { test } from "node:test";
import { proposal, scopeDraft, updates } from "../app/visual-updates.ts";
import { project } from "./fixtures/drilldown.ts";

const data = { project: "Evaluation", options: "Baseline|Retry once|Second review", cases: "80" };
test("only short structured comparisons enter the draft builder", () => {
  for (const options of ["One", "A|A", "A|", "A|B|C|D|E", "A|<a>", "A|B\nC", "A|https://example.org"])
    assert.equal(proposal({ ...data, options }), null);
  for (const cases of ["0", "100000", "3.1", "1e2", "-1"]) assert.equal(proposal({ ...data, cases }), null);
  const p = proposal(data)!;
  assert.match(scopeDraft(p, p.choices.slice(0, 2), 50)!, /100 total/);
  assert.equal(scopeDraft(p, [], 10), null);
  assert.equal(scopeDraft(p, ["Unlisted"], 50), null);
  assert.equal(scopeDraft(p, p.choices, 0), null);
});

const now = project.status!.updatedAt;
const row = (at: string) => ({ ...project, status: { ...project.status!, update: { ...project.status!.update!, at } } });
test("verified counts can change without a new chat and can invalidate one dismissal", () => {
  const first = updates([row("Run processed 0/50 cases")], now)[0]!;
  assert.equal(first.label, "Run · 0%");
  const second = updates([row("Run processed 25/50 cases")], now)[0]!;
  assert.notEqual(second.key, first.key);
  assert.equal(second.label, "Run · 50%");
  assert.deepEqual(updates([row("Recall 99%"), row("Run processed 11/10 cases")], now), []);
  assert.deepEqual(updates([row("Run processed 20/20 cases")], now + 86400000), []);
});

test("only actionable projects appear and an outstanding blocker wins", () => {
  const a = row("Run processed 25/50 cases");
  assert.deepEqual(updates([{ ...a, heldAt: now }, { ...a, archivedAt: now }, { ...a, lead: null }], now), []);
  a.status.blockers = ["Approval pending"];
  assert.deepEqual(updates([a], now).map(x => x.label), ["Blocked", "Run · 50%"]);
});

test("runner updates arrive while the lead is idle and heartbeats keep dismissals", () => {
  const r = { id: "smoke-1", done: 7, total: 10, unit: "files", at: now, phase: "running" } as const;
  const p = { ...project, lead: { ...project.lead!, status: "idle" } };
  const [a] = updates([{ ...p, runs: [r] }], now);
  assert.equal(a?.label, "Run · 70%");
  const [b] = updates([{ ...p, runs: [{ ...r, at: now + 60000 }] }], now + 60000);
  assert.equal(b?.key, a?.key);
  const [c] = updates([{ ...p, runs: [{ ...r, phase: "failed" }] }], now);
  assert.equal(c?.label, "Failed · 70%");
  assert.notEqual(c?.key, a?.key);
});
