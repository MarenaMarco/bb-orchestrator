import assert from "node:assert/strict";
import { test } from "node:test";
import { directReply, replyOptions } from "../app/next-reply.ts";

const options = (text: string) => replyOptions({ id: "m", role: "assistant", text });

test("suggestions only follow visible agent answers", () => {
  assert.deepEqual(replyOptions(undefined), []);
  assert.deepEqual(replyOptions({ id: "a", role: "user", text: "What next?" }), []);
  assert.deepEqual(replyOptions({ id: "a", role: "assistant", text: "ping", senderThreadId: "other" }), []);
  for (const text of [
    "",
    "  ",
    "API Error: Request rejected (429) · No Account Pooler account is currently eligible.",
    "Turn failed",
    "> A. Red\n> B. Blue",
  ])
    assert.deepEqual(options(text), []);
});

test("suggestions distinguish PRs, experiments, measured runs, blockers and results", () => {
  for (const [text, expected] of [
    ["PR #71 has a new commit.", "#71"],
    ["Compare the baseline with a second review. It adds no cost.", "comparison"],
    ["Benchmark running at 73%.", "73%"],
    ["PR #33 is blocked.", "blocking"],
    ["The run finished.", "baseline"],
    ["Budget is $20.", "credits"],
    ["The plan is ready.", "next concrete step"],
  ] as const) {
    const replies = options(text);
    assert.equal(replies.length, 1);
    assert.ok(replies[0].draft.includes(expected), text);
  }
});

test("a scope keeps all choices and identifies the declared recommendation", () => {
  const replies = options(
    'Compare approaches.\n::orch-scope{project="search" options="Baseline|One retry|Second review" cases="80" recommended="2"}',
  );
  assert.deepEqual(
    replies.map((r) => r.label),
    ["Baseline", "One retry", "Second review"],
  );
  assert.deepEqual(
    replies.map((r) => r.recommended),
    [false, true, false],
  );
  assert.match(replies[1].draft, /One retry/);
});

test("alternate formats yield separate drafts, with no invented recommendation", () => {
  for (const text of [
    "A. Red\nB. Blue",
    "Which option?\n1. **Red**: fast\n2. **Blue**: full",
    "Do you prefer Red or Blue?",
    "A) Red B) Blue",
    "Choose an option\n- Red\n- Blue",
  ]) {
    const replies = options(text);
    assert.deepEqual(
      replies.map((r) => r.label),
      ["Red", "Blue"],
      text,
    );
    assert.equal(
      replies.some((r) => r.recommended),
      false,
    );
    assert.notEqual(replies[0].draft, replies[1].draft);
  }
  assert.deepEqual(
    options("Should I rerun the baseline or check the logs?").map((r) => r.label),
    ["rerun the baseline", "check the logs"],
  );
  assert.equal(options("A. Red\nB. Blue (recommended)")[1].recommended, true);
  assert.equal(options("A. Red\nB. Blue\nI recommend A.")[0].recommended, true);
});

test("never quote arbitrary commands, links, duplicates, code or ordinary task lists", () => {
  for (const text of [
    "A. /command\nB. Hold",
    "Options\n1. https://example.com\n2. Wait",
    "A. Red\nB. Red",
    "1. Done\n2. Pending",
    "Options\n1. A\n2. B\n3. C\n4. D\n5. E",
    "Notes\n```\nA. Test\nB. Deploy\n```",
  ]) {
    assert.equal(options(text).length, 1, text);
    assert.doesNotMatch(options(text)[0].draft, /https|command|Deploy/);
  }
});

test("direct message suggestions stop when a newer owner request is present", () => {
  const reply = { id: "r1", text: "plan", at: 3, followUp: null, state: "closed", outcome: "replied", note: "Done", answeredAt: 4 };
  assert.equal(directReply({ unread: false, messages: [reply] })?.text, "Done");
  const pending = { ...reply, at: 6, id: "r2", outcome: null, note: null };
  assert.equal(directReply({ unread: false, messages: [pending, reply] }), undefined);
});
