// The opt-in PR feedback in the engine (2026-12-17): which pull requests it covers and who owns each, one report per
// event however many ways the orchestrator knows the pull request, and a restart that neither loses nor repeats one.
// The rules themselves are in pr-feedback.test.ts; this is the wiring: the wait and board associations, the durable
// inbox as the event's identity, and the pass's bounds.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { Engine, type DeliverResult } from "../core/engine.ts";
import { prFeedbackPass } from "../core/pr-feedback-pass.ts";
import { linkPr } from "../core/tasks.ts";
import { freshRecord } from "../core/pr-feedback.ts";
import { createGhPause } from "../core/gh-pause.ts";
import type { FbRead } from "../core/pr-feedback-read.ts";
import type { Item } from "../core/model.ts";

const URL7 = "https://github.com/o/r/pull/7";
const URL8 = "https://github.com/o/r/pull/8";
const HEAD = "a".repeat(40);
const T0 = Date.parse("2026-12-17T10:00:00Z");

function setup() {
  let clock = T0;
  const db = new DatabaseSync(":memory:");
  const delivered: Item[] = [];
  const e = new Engine(db as never, {
    now: () => clock,
    async deliver(_threadId, _text, item): Promise<DeliverResult> {
      delivered.push(item);
      return { delivery: "sent" };
    },
    mirror: () => {},
    changed: () => {},
    log: () => {},
  });
  const cos = e.register("T-cos", "cos", null);
  const alpha = e.register("T-la", "lead", "alpha");
  const beta = e.register("T-lb", "lead", "beta");
  const worker = e.register("T-w1", "thread", "alpha", "T-la");
  const notices = (to: string) => (db.prepare(`SELECT * FROM items WHERE recipient = ? AND sender = 'orchestrator' AND kind = 'notice' AND send_key LIKE 'prfb:%' ORDER BY created_at, rowid`).all(to) as { id: string; body: string; ref: string | null; send_key: string; state: string; needs_ack: number }[]);
  return { e, db, cos, alpha, beta, worker, delivered, notices, advance: (ms: number) => (clock += ms), setStatus: (threadId: string, status: string) => db.prepare(`UPDATE agents SET status = ? WHERE thread_id = ?`).run(status, threadId) };
}

/** A pull request as the feedback read gives it: one change request on this head. */
const reading = (p: Partial<FbRead> = {}): FbRead => ({
  url: URL7,
  number: 7,
  title: "Add the thing",
  repo: "o/r",
  state: "OPEN",
  draft: false,
  head: HEAD,
  base: "main",
  author: "sasha",
  requiredApprovals: 1,
  reviewDecision: "CHANGES_REQUESTED",
  mergeState: "BLOCKED",
  mergeable: "MERGEABLE",
  headCommittedAt: T0 - 600_000,
  reviews: [{ id: "r1", login: "sasha", watched: false, bot: false, state: "CHANGES_REQUESTED", at: T0 - 60_000, commit: HEAD, url: "", body: "Please fix it.", inline: [{ path: "src/a.ts", line: 3, body: "rename", url: null }] }],
  threads: { open: 0, links: [] },
  checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [{ name: "Test", required: true, state: "pass", link: null }] },
  incomplete: [],
  ...p,
});

/** Only the review is news: a baseline read of the same pull request comes first. */
async function baseline(e: Engine, io: { read: (url: string) => Promise<{ outcome: "available"; read: FbRead }> }, now: () => number) {
  return prFeedbackPass(e, io, { now, log: () => {} });
}

test("a wait on the PR names the wait's project lead, and nothing else is invented", () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  assert.deepEqual(
    s.e.feedbackTargets().map((t) => [t.url, t.project, t.recipient, t.active]),
    [[URL7, "alpha", "lead:alpha", false]],
  );
});

test("the work board's holder is enough, and a task link names the project when no wait or holder does", () => {
  const s = setup();
  s.e.prSeen(s.worker, "env-1", { outcome: "available", pullRequest: { url: URL8, number: 8, state: "open", attention: "blocked", checks: { state: "passing" }, review: { state: "changes_requested" } } });
  const holder = s.e.feedbackTargets();
  assert.deepEqual(holder.map((t) => [t.url, t.recipient]), [[URL8, "lead:alpha"]]);
  s.db.prepare(`INSERT INTO tasks (id, project, title, norm, state, created_at) VALUES ('t-beta', 'beta', 'Ship it', 'ship it', 'open', ?)`).run(T0);
  linkPr(s.db as never, URL7, "t-beta", "report", "lead:beta", T0);
  assert.equal(s.e.feedbackTargets().find((t) => t.url === URL7)?.recipient, "lead:beta");
});

test("one PR reachable by a wait and by the board is one target for one lead, not two", () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  s.e.prSeen(s.worker, "env-1", { outcome: "available", pullRequest: { url: URL7, number: 7, state: "open", attention: "blocked", checks: { state: "passing" }, review: { state: "changes_requested" } } });
  const targets = s.e.feedbackTargets();
  assert.equal(targets.length, 1, "one pull request, one owner");
  assert.equal(targets[0]!.recipient, "lead:alpha");
  assert.deepEqual(targets[0]!.others, [], "the same project on both paths is not a second owner");
});

test("a PR tracked in another project too says so, and is still told to one lead", async () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  s.db.prepare(`INSERT INTO tasks (id, project, title, norm, state, created_at) VALUES ('t-1', 'beta', 'Ship it', 'ship it', 'open', ?)`).run(T0);
  linkPr(s.db as never, URL7, "t-1", "report", "lead:beta", T0);
  const targets = s.e.feedbackTargets();
  assert.equal(targets.length, 1);
  assert.equal(targets[0]!.recipient, "lead:alpha", "the wait someone recorded wins");
  assert.deepEqual(targets[0]!.others, ["beta"]);
  await baseline(s.e, { read: async () => ({ outcome: "available", read: reading({ reviews: [] }) }) }, () => T0);
  await baseline(s.e, { read: async () => ({ outcome: "available", read: reading() }) }, () => T0 + 60_000);
  assert.equal(s.notices("lead:alpha").length, 1);
  const sent = s.notices("lead:beta");
  assert.equal(sent.length, 0, "the other project's lead is not told the same event");
});

test("feedback waits for an owning lead to exist", () => {
  const s = setup();
  s.e.retire(s.beta.threadId);
  s.db.prepare(`INSERT INTO waits (id, owner, ref, about, pr_url, cond, created_at) VALUES ('w-x', 'lead:beta', 'w-x', 'n', ?, 'merged', ?)`).run(URL8, T0);
  assert.deepEqual(s.e.feedbackTargets(), []);
});

test("a thread running a turn on the PR marks the target active (the stall clock restarts)", () => {
  const s = setup();
  s.e.prSeen(s.worker, "env-1", { outcome: "available", pullRequest: { url: URL7, number: 7, state: "open", attention: "blocked", checks: { state: "passing" }, review: { state: "changes_requested" } } });
  s.setStatus("T-w1", "active");
  assert.equal(s.e.feedbackTargets()[0]?.active, true);
});

test("a report reaches the lead's inbox once; the same reading, pulled again, adds nothing", async () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  const io = { read: async () => ({ outcome: "available" as const, read: reading() }) };
  const now = () => T0;
  const first = await prFeedbackPass(s.e, io, { now, log: () => {} });
  assert.equal(first.reported, 0, "the first read only baselines");
  const changed = { read: async () => ({ outcome: "available" as const, read: reading({ reviews: [{ ...reading().reviews[0]!, id: "r2" }] }) }) };
  const second = await prFeedbackPass(s.e, changed, { now, log: () => {} });
  assert.equal(second.reported, 1);
  const it = s.notices("lead:alpha");
  assert.equal(it.length, 1);
  assert.match(it[0]!.body, /Please fix it\./);
  assert.equal(it[0]!.ref, URL7);
  assert.equal(it[0]!.needs_ack, 0, "information, not work to ack");
  // the same reading again (a second pull, or a poll that raced): nothing new
  const third = await prFeedbackPass(s.e, changed, { now, log: () => {} });
  assert.equal(third.reported, 0);
  assert.equal(s.notices("lead:alpha").length, 1);
});

test("a restart keeps the event's identity: the same review is not reported again after a reload", async () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  const now = () => T0;
  const base = { read: async () => ({ outcome: "available" as const, read: reading() }) };
  await prFeedbackPass(s.e, base, { now, log: () => {} });
  const changed = { read: async () => ({ outcome: "available" as const, read: reading({ reviews: [{ ...reading().reviews[0]!, id: "r9" }] }) }) };
  await prFeedbackPass(s.e, changed, { now, log: () => {} });
  const before = s.notices("lead:alpha").length;
  assert.equal(before, 1);
  // a new engine over the same database: the reload
  const again = new Engine(s.db as never, { now, deliver: async () => ({ delivery: "sent" }), mirror: () => {}, changed: () => {}, log: () => {} });
  const after = await prFeedbackPass(again, changed, { now, log: () => {} });
  assert.equal(after.reported, 0, "the record and the item survived the reload, so nothing repeats");
  assert.equal(s.notices("lead:alpha").length, before);
});

test("a read that fails is not an observation: nothing is written, and the next pass asks again", async () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  const now = () => T0;
  const down = { read: async (): Promise<never> => Promise.reject(new Error("no machine")) };
  const first = await prFeedbackPass(s.e, down, { now, log: () => {} });
  assert.equal(first.failed, 1);
  assert.equal(s.e.prFeedbackRecord(URL7), null, "nothing kept, so the first good read is still a baseline");
  const good = { read: async () => ({ outcome: "available" as const, read: reading() }) };
  const second = await prFeedbackPass(s.e, good, { now, log: () => {} });
  assert.equal(second.reported, 0, "the good read baselines rather than reporting what was already there");
});

test("a rate limit pauses the new reads and keeps every fact, then resumes by itself", async () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  let clock = T0;
  let limited = true;
  const io = {
    read: async () => {
      if (limited) return { outcome: "unavailable" as const, message: "gh: API rate limit exceeded for user ID 1. (HTTP 403)" };
      return { outcome: "available" as const, read: reading() };
    },
  };
  const pause = createGhPause({ now: () => clock });
  const first = await prFeedbackPass(s.e, io, { now: () => clock, log: () => {}, pause });
  assert.equal(first.read, 0);
  assert.equal(first.failed, 1);
  assert.equal(pause.active(), true, "GitHub's refusal starts one bounded pause");
  // while paused, no read is even attempted
  let attempts = 0;
  const counting = { read: async () => { attempts++; return { outcome: "available" as const, read: reading() }; } };
  const paused = await prFeedbackPass(s.e, counting, { now: () => clock + 60_000, log: () => {}, pause });
  assert.equal(attempts, 0, "nothing is read while GitHub's limit has the pause");
  assert.equal(paused.targets, 1, "the pull request is still tracked");
  // after the pause ends the pass reads again
  clock += 16 * 60_000;
  limited = false;
  const resumed = await prFeedbackPass(s.e, counting, { now: () => clock, log: () => {}, pause });
  assert.equal(resumed.read, 1);
});

test("a merged or closed PR is forgotten, so it is not tracked for ever", async () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  const now = () => T0;
  await prFeedbackPass(s.e, { read: async () => ({ outcome: "available" as const, read: reading() }) }, { now, log: () => {} });
  assert.notEqual(s.e.prFeedbackRecord(URL7), null);
  const merged = await prFeedbackPass(s.e, { read: async () => ({ outcome: "available" as const, read: reading({ state: "MERGED" }) }) }, { now: () => T0 + 60_000, log: () => {} });
  assert.equal(merged.reported, 0);
  assert.equal(s.e.prFeedbackRecord(URL7), null);
});

test("one pass reads at most its bound, oldest record first, so a long list is reached fairly", async () => {
  const s = setup();
  for (const [i, url] of [URL7, URL8].entries()) s.e.watchAdd(s.cos, { to: "lead:alpha", pr: url, when: "merged", note: `merge ${i}` });
  const reads: string[] = [];
  const io = { read: async (url: string) => { reads.push(url); return { outcome: "available" as const, read: reading({ url, number: Number(url.split("/").pop()) }) }; } };
  const now = () => T0;
  const first = await prFeedbackPass(s.e, io, { now, max: 1, log: () => {} });
  assert.deepEqual(reads, [URL7], "one read a pass");
  assert.equal(first.targets, 2, "and the list it is working through is named");
  await prFeedbackPass(s.e, io, { now: () => T0 + 60_000, max: 1, log: () => {} });
  assert.deepEqual(reads, [URL7, URL8], "the next pass reads the one it did not");
});

test("a held project holds its reports in the inbox instead of sending them, and they go once it is released", async () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  const io = { read: async () => ({ outcome: "available" as const, read: reading() }) };
  const now = () => T0;
  await prFeedbackPass(s.e, io, { now, log: () => {} });
  await prFeedbackPass(s.e, { read: async () => ({ outcome: "available" as const, read: reading({ reviews: [{ ...reading().reviews[0]!, id: "r5" }] }) }) }, { now, log: () => {} });
  s.e.setStatus("T-la", "idle"); // the lead is live, so its inbox can be woken once the project is released
  const wakes = () => s.db.prepare(`SELECT state FROM inbox_wakes`).all() as { state: string }[];
  s.e.setHold("alpha", true);
  await s.e.flush();
  assert.equal(s.delivered.length, 0, "a held project's mail is not delivered: the inbox holds it, not the pass");
  assert.equal(s.notices("lead:alpha").length, 1, "the report is durable all the same");
  s.e.setHold("alpha", false);
  s.advance(10_000); // past the inbox's debounce, so the wake it was waiting on comes due
  await s.e.flush();
  assert.equal(s.delivered.length, 1, "released, the inbox's own wake carries it");
  assert.deepEqual(wakes().map((w) => w.state), ["sent"]);
});

test("the setting's off switch needs no reads: the pass is not called, and a stale record is forgotten", () => {
  const s = setup();
  s.e.watchAdd(s.cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it" });
  // what the server does when the setting is switched off: forget what was kept
  s.e.prFeedbackCommit(URL7, { ...freshRecord(T0), baselined: true }, null);
  assert.notEqual(s.e.prFeedbackRecord(URL7), null);
  s.e.prFeedbackCommit(URL7, null, null);
  assert.equal(s.e.prFeedbackRecord(URL7), null);
});
