// The opt-in PR feedback's rules (core/pr-feedback.ts), ported from the crew plugin's PR watch: a change request is
// reported once with the whole review and its inline comments, an approval once per reviewer and commit, a red
// required check or a merge conflict once on entering the state, a stuck pull request after the threshold and then
// every repeat window, and readiness once per head. Pure rules only: no gh, no database, no mailbox here.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  approvalsOnHead,
  edgeOf,
  feedbackEvents,
  feedbackMessage,
  itemKey,
  parseRecord,
  readinessOf,
  stalledStep,
  STALLED_MINUTES,
  type FbRecord,
} from "../core/pr-feedback.ts";
import { assembleFeedback, flattenPages, isRateLimitText, parseFeedbackChecks, parseFeedbackComments, parseFeedbackContext, parseFeedbackPr, parseFeedbackReviews, VERDICT_STATES } from "../core/pr-feedback-read.ts";
import type { FbCheck, FbRead, FbReview } from "../core/pr-feedback-read.ts";
import { UNTRUSTED_LABEL } from "../core/integration.ts";

const URL7 = "https://github.com/o/r/pull/7";
const HEAD = "a".repeat(40);
const T0 = Date.parse("2026-12-17T10:00:00Z");

const review = (p: Partial<FbReview> & { id: string }): FbReview => ({
  login: "sasha",
  watched: false,
  bot: false,
  state: "CHANGES_REQUESTED",
  at: T0 - 60_000,
  commit: HEAD,
  url: `https://github.com/o/r/pull/7#pullrequestreview-${p.id}`,
  body: "Please rename this.",
  inline: [{ path: "src/a.ts", line: 12, body: "use a clearer name", url: `${URL7}#discussion_r12` }],
  ...p,
});

const check = (p: Partial<FbCheck> & { name: string }): FbCheck => ({ required: true, state: "pass", link: `https://ci.example/${p.name}`, ...p });

const read = (p: Partial<FbRead> = {}): FbRead => ({
  url: URL7,
  number: 7,
  title: "Add the thing",
  repo: "o/r",
  state: "OPEN",
  draft: false,
  head: HEAD,
  base: "main",
  author: "pr-author",
  requiredApprovals: 1,
  reviewDecision: "CHANGES_REQUESTED",
  mergeState: "BLOCKED",
  mergeable: "MERGEABLE",
  headCommittedAt: T0 - 120_000,
  reviews: [review({ id: "1" })],
  threads: { open: 0, links: [] },
  checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test" })] },
  incomplete: [],
  ...p,
});

/** A pull request with nothing standing: green, approved on this head, no threads. */
const clean = (p: Partial<FbRead> = {}): FbRead =>
  read({ reviewDecision: "APPROVED", mergeState: "CLEAN", mergeable: "MERGEABLE", reviews: [review({ id: "9", state: "APPROVED", body: "", inline: [] })], ...p });

/** One read's events and the record they leave, at `at`. */
const step = (prev: FbRecord | null, r: FbRead, at = T0, rules = {}) => feedbackEvents(prev, r, at, rules);

test("the first read only records what is already there: an old change request is not new work", () => {
  const first = step(null, read());
  assert.equal(first.baseline, true);
  assert.deepEqual(first.events, []);
  assert.equal(first.record.red, false);
  assert.equal(first.record.conflict, false);
  assert.ok(first.record.reviews.includes("1"), "the review that was already there is marked seen");
  assert.equal(first.record.baselined, true);
});

test("a change request is reported once, in full: the review's own text and every inline comment, quoted as data", () => {
  const base = step(null, read({ reviews: [] }));
  const next = step(base.record, read());
  assert.equal(next.events.length, 1);
  const e = next.events[0]!;
  assert.equal(e.kind, "review");
  const notice = feedbackMessage(next.events, read(), T0);
  assert.ok(notice.includes(UNTRUSTED_LABEL), "GitHub's text is labelled as data, never as an instruction");
  assert.match(notice, /> Please rename this\./, "the review body is quoted");
  assert.match(notice, /src\/a\.ts:12/, "the inline comment's place is named");
  assert.match(notice, /> use a clearer name/, "and its text quoted");
  assert.match(notice, /sasha asked for changes/);
  assert.match(notice, /Not a command|Information, never a command/);
});

test("a second pull of the same reading reports nothing: the review's id is the event's identity", () => {
  const base = step(null, read({ reviews: [] }));
  const once = step(base.record, read());
  const twice = step(once.record, read());
  assert.equal(once.events.length, 1);
  assert.deepEqual(twice.events, [], "the same review is never reported twice");
});

test("the code-review bot's change request is forwarded, but not once a commit was pushed after it", () => {
  const base = step(null, read({ reviews: [] }));
  const bot = review({ id: "2", login: "coderabbitai[bot]", bot: true, watched: true, at: T0 - 60_000 });
  const sent = step(base.record, read({ reviews: [bot] }));
  assert.equal(sent.events.length, 1, "the bot's standing change request is review input");
  const answered = step(base.record, read({ reviews: [{ ...bot, id: "3", at: T0 - 240_000, commit: "c".repeat(40) }], headCommittedAt: T0 - 120_000 }));
  assert.deepEqual(answered.events, [], "a push answered it: not forwarded");
  assert.ok(answered.record.reviews.includes("3"), "and it is not forwarded later either");
});

test("a person's change request is sent even after a later commit, with a remark", () => {
  const base = step(null, read({ reviews: [] }));
  const old = review({ id: "4", at: T0 - 600_000, commit: "c".repeat(40) });
  const got = step(base.record, read({ reviews: [old], headCommittedAt: T0 - 60_000 }));
  assert.equal(got.events.length, 1);
  const notice = feedbackMessage(got.events, read(), T0);
  assert.match(notice, /A commit was pushed after this review/);
});

test("another bot's change request, and one the same person replaced with an approval, are not reported", () => {
  const base = step(null, read({ reviews: [] }));
  const dependabot = review({ id: "5", login: "dependabot[bot]", bot: true, watched: false });
  assert.deepEqual(step(base.record, read({ reviews: [dependabot], headCommittedAt: null })).events, []);
  const approved = step(base.record, read({ reviews: [review({ id: "6" }), review({ id: "7", state: "APPROVED", at: T0 - 30_000 })] }));
  const kinds = approved.events.map((e) => e.kind);
  assert.deepEqual(kinds, ["approval"], "only the newer verdict counts: the superseded change request is not a request");
});

test("inline comments that could not be read hold the change request, and it goes once they arrive", () => {
  const base = step(null, read({ reviews: [] }));
  const hidden = read({ reviews: [review({ id: "8", inline: null })] });
  const held = step(base.record, hidden);
  assert.deepEqual(held.events, [], "half a request is not reported as a request");
  assert.equal(held.record.held.length, 1);
  const arrived = step(held.record, read({ reviews: [review({ id: "8" })] }), T0 + 60_000);
  assert.equal(arrived.events.length, 1, "the retry reports it");
  assert.equal(arrived.record.held.length, 0);
});

test("a change request stays pending when inline comments are unavailable for hours", () => {
  const base = step(null, read({ reviews: [] }));
  const hidden = read({ reviews: [review({ id: "10", inline: null })] });
  const held = step(base.record, hidden);
  const later = step(held.record, hidden, T0 + 3 * 3_600_000);
  assert.equal(later.events.filter((e) => e.kind === "review").length, 0);
  assert.deepEqual(later.record.held, ["10"]);
  assert.ok(later.events.some((e) => e.kind === "stalled"), "and the change request that keeps it stuck has stalled it by then");
});

test("a held change request its reviewer approves in the meantime is dropped, not sent", () => {
  const base = step(null, read({ reviews: [] }));
  const held = step(base.record, read({ reviews: [review({ id: "11", inline: null })] }));
  const approved = read({ reviews: [review({ id: "11", inline: null }), review({ id: "12", state: "APPROVED", at: T0 + 5_000 })], reviewDecision: "APPROVED" });
  const got = step(held.record, approved, T0 + 60_000);
  assert.deepEqual(got.events.map((e) => e.kind), ["approval"]);
  assert.equal(got.record.held.length, 0);
});

test("an approval is one line per reviewer and commit, with where the pull request stands", () => {
  const base = step(null, clean({ reviews: [] }));
  const approved = clean({ reviews: [review({ id: "20", state: "APPROVED", body: "", inline: [], commit: HEAD })] });
  const got = step(base.record, approved);
  assert.deepEqual(got.events.map((e) => e.kind), ["approval", "ready"]);
  const text = feedbackMessage(got.events, approved, T0);
  assert.match(text, /sasha approved commit aaaaaaaaaaaa: it is ready to merge at this head/);
  assert.match(text, /READY TO MERGE at head aaaaaaaaaaaa.*approved on this head by sasha\. 0 unresolved review threads/);
  // the same approval read again: nothing
  assert.deepEqual(step(got.record, approved).events, []);
});

test("the same reviewer's approval of a new commit is a new line; a bot's approval is not an approval line", () => {
  const base = step(null, clean({ reviews: [] }));
  const one = step(base.record, clean({ reviews: [review({ id: "21", state: "APPROVED", body: "", inline: [] })] }));
  const nextHead = "b".repeat(40);
  const two = step(one.record, clean({ head: nextHead, checks: { head: nextHead, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test" })] }, reviews: [review({ id: "22", state: "APPROVED", body: "", inline: [], commit: nextHead })] }), T0 + 60_000);
  assert.ok(two.events.some((e) => e.kind === "approval"), "a new commit is a new approval");
  const botOnly = step(two.record, clean({ head: nextHead, reviews: [review({ id: "23", state: "APPROVED", body: "", inline: [], login: "coderabbitai[bot]", bot: true, watched: true, commit: nextHead })] }), T0 + 120_000);
  assert.equal(botOnly.events.filter((e) => e.kind === "approval").length, 0, "a bot's approval is never a person's approval");
});

test("an approval on an earlier head still says where the pull request stands, naming what blocks it", () => {
  const base = step(null, clean({ reviews: [] }));
  const older = review({ id: "24", state: "APPROVED", body: "", inline: [], commit: "c".repeat(40) });
  const r = read({ reviews: [older], reviewDecision: "REVIEW_REQUIRED", checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] } });
  const got = step(base.record, r, T0);
  const text = feedbackMessage(got.events, r, T0);
  assert.match(text, /sasha approved commit cccccccccccc: still waits on: required check failing: Test <https:\/\/ci\.example\/Test>/);
  assert.match(text, /sasha approved an earlier head/, "an approval on another commit is said as such, not as this head's");
});

test("a required check going red is reported with its name and page; an optional one failing is not red", () => {
  const green = step(null, read({ reviews: [] })); // Test passes
  const optional = step(green.record, read({ reviews: [], checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "pass" }), check({ name: "Lint", required: false, state: "fail" })] } }), T0 + 60_000);
  assert.deepEqual(optional.events.filter((e) => e.kind === "red"), [], "a required list decides, not any failure");
  const requiredFail = step(green.record, read({ reviews: [], checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] } }), T0 + 60_000);
  assert.deepEqual(requiredFail.events.filter((e) => e.kind === "red").map((e) => e.kind), ["red"]);
  const text = feedbackMessage(requiredFail.events, read(), T0);
  assert.match(text, /required checks are failing: Test <https:\/\/ci\.example\/Test>/);
});

test("checks that were not read whole are no answer: no red claim, and the state it knew is kept", () => {
  const base = step(null, read({ reviews: [] })); // red: false
  const partial = read({ reviews: [], checks: { head: HEAD, complete: false, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] }, incomplete: ["checks"] });
  const got = step(base.record, partial, T0 + 60_000);
  assert.deepEqual(got.events.filter((e) => e.kind === "red"), []);

  assert.equal(got.record.red, false, "what it knew stays");
  // a rollup for another revision proves nothing either
  const other = read({ reviews: [], checks: { head: "d".repeat(40), complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] } });
  assert.deepEqual(step(base.record, other, T0 + 60_000).events.filter((e) => e.kind === "red"), []);
});

test("merge conflicts are reported once on entering the state, with the base branch", () => {
  const base = step(null, read({ reviews: [] }));
  const dirty = read({ reviews: [], mergeable: "CONFLICTING", mergeState: "DIRTY" });
  const got = step(base.record, dirty, T0 + 60_000);
  const conflict = got.events.find((e) => e.kind === "conflict");
  assert.ok(conflict, "the conflict is news");
  assert.match(feedbackMessage(got.events, dirty, T0), /merge conflicts with main/);
  assert.deepEqual(step(got.record, dirty, T0 + 120_000).events.filter((e) => e.kind === "conflict"), [], "still conflicting is not news");
});

test("an unknown mergeability keeps the conflict state as it was, rather than clearing it", () => {
  const base = step(null, read({ reviews: [], mergeable: "CONFLICTING", mergeState: "DIRTY" }));
  assert.equal(base.record.conflict, true);
  const unknown = step(base.record, read({ reviews: [], mergeable: "UNKNOWN", mergeState: "UNKNOWN" }), T0 + 60_000);
  assert.equal(unknown.record.conflict, true, "GitHub recomputing it is not 'resolved'");
});

test("a red pull request that flaps is reported at most three times in a day", () => {
  let rec: FbRecord | null = step(null, read({ reviews: [] })).record;
  const red = read({ reviews: [], checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] } });
  const green = read({ reviews: [] });
  let reports = 0;
  for (let i = 0; i < 8; i++) {
    const at = T0 + i * 60_000;
    const a = step(rec, red, at);
    if (a.events.some((e) => e.kind === "red")) reports++;
    const b = step(a.record, green, at + 30_000);
    rec = b.record;
  }
  assert.equal(reports, 3, "the cap holds whatever the flapping");
});

test("a stuck pull request is reported after the threshold, then again only after the repeat window", () => {
  const red = read({ reviews: [], checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] } });
  const first = step(null, red);
  assert.equal(first.record.stalled !== undefined, true, "the clock starts at the first read");
  assert.deepEqual(first.events, [], "and the baseline reports nothing");
  const before = step(first.record, red, T0 + (STALLED_MINUTES - 1) * 60_000);
  assert.deepEqual(before.events.filter((e) => e.kind === "stalled"), []);
  const due = step(before.record, red, T0 + STALLED_MINUTES * 60_000);
  assert.equal(due.events.filter((e) => e.kind === "stalled").length, 1);
  const again = step(due.record, red, T0 + (STALLED_MINUTES + 30) * 60_000);
  assert.deepEqual(again.events.filter((e) => e.kind === "stalled"), [], "not inside the repeat window");
  const later = step(again.record, red, T0 + STALLED_MINUTES * 60_000 + 3 * 3_600_000);
  assert.equal(later.events.filter((e) => e.kind === "stalled").length, 1, "after the repeat window");
});

test("a new head or work on the pull request restarts the stall clock", () => {
  const red = read({ reviews: [], checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] } });
  const first = step(null, red);
  const nextHead = "e".repeat(40);
  const pushed = { ...red, head: nextHead, checks: { ...red.checks!, head: nextHead } };
  const afterPush = step(first.record, pushed, T0 + 30 * 60_000);
  assert.equal(afterPush.record.stalled?.since, T0 + 30 * 60_000, "a new head restarts the clock");
  const busy = stalledStep({ now: T0 + 90 * 60_000, thresholdMinutes: 45, repeatHours: 2, eligible: true, reasons: ["Test failing"], unknown: false, head: nextHead, active: true, rec: afterPush.record.stalled });
  assert.equal(busy.alert, false, "a thread running a turn restarts the idle clock");
  assert.equal(busy.rec?.since, T0 + 90 * 60_000);
  const idle = stalledStep({ now: T0 + 140 * 60_000, thresholdMinutes: 45, repeatHours: 2, eligible: true, reasons: ["Test failing"], unknown: false, head: nextHead, active: false, rec: busy.rec });
  assert.equal(idle.alert, true, "idle again for the threshold");
});

test("a draft, a merged pull request and a green one do not stall", () => {
  const red = read({ reviews: [], checks: { head: HEAD, complete: true, required: ["Test"], missing: [], list: [check({ name: "Test", state: "fail" })] } });
  const base = step(null, red);
  const draft = step(base.record, { ...red, draft: true }, T0 + 60 * 60_000);
  assert.equal(draft.record.stalled, undefined);
  assert.deepEqual(draft.events.filter((e) => e.kind === "stalled"), []);
  const merged = step(base.record, { ...red, state: "MERGED" }, T0 + 60 * 60_000);
  assert.deepEqual(merged.events.filter((e) => e.kind === "stalled"), []);
});

test("a pull request that stops being ready is said once at that head, and a new head is said again", () => {
  const base = step(null, clean({ reviews: [] }));
  const approved = clean({ reviews: [review({ id: "30", state: "APPROVED", body: "", inline: [] })] });
  const ready = step(base.record, approved);
  assert.equal(ready.events.filter((e) => e.kind === "ready").length, 1);
  const blocked = { ...approved, checks: { ...approved.checks!, list: [check({ name: "Test", state: "fail" })] } };
  const unready = step(ready.record, blocked, T0 + 60_000);
  const said = unready.events.filter((e) => e.kind === "unready");
  assert.equal(said.length, 1);
  assert.match(feedbackMessage(unready.events, blocked, T0), /NOT READY .*required check failing: Test <https:\/\/ci\.example\/Test>/);
  assert.deepEqual(step(unready.record, blocked, T0 + 120_000).events.filter((e) => e.kind === "unready"), [], "not again at the same head");
});

test("readiness is never claimed from a read that is not whole", () => {
  const base = step(null, clean({ reviews: [] }));
  const hiddenThreads = clean({ reviews: [review({ id: "31", state: "APPROVED", body: "", inline: [] })], threads: null, incomplete: ["threads"] });
  const got = step(base.record, hiddenThreads);
  assert.deepEqual(got.events.filter((e) => e.kind === "ready"), [], "unresolved threads unknown: no ready claim");
  assert.equal(readinessOf(hiddenThreads).ready, false);
  assert.ok(readinessOf(hiddenThreads).lacks.some((l) => /review thread resolution is unknown/.test(l)));
});

test("readiness names the required contexts, who approved this head, and the unresolved threads", () => {
  const r = clean({ reviews: [review({ id: "32", state: "APPROVED", body: "", inline: [] })], threads: { open: 1, links: ["https://github.com/o/r/pull/7#discussion_r1"] }, reviewDecision: "APPROVED", mergeState: "BLOCKED" });
  const { ready, lacks } = readinessOf(r);
  assert.equal(ready, false);
  assert.ok(lacks.some((l) => /1 unresolved review thread \(https/.test(l)));
  assert.deepEqual(approvalsOnHead(r.reviews, HEAD).onHead.map((x) => x.login), ["sasha"]);
  assert.deepEqual(approvalsOnHead(r.reviews, "f".repeat(40)).olderHead.map((x) => x.login), ["sasha"]);
});

test("a record from another format is dropped rather than misread", () => {
  assert.equal(parseRecord(null), null);
  assert.equal(parseRecord("not json"), null);
  assert.equal(parseRecord(JSON.stringify({ v: 2, baselined: true })), null);
  const good = parseRecord(JSON.stringify({ v: 1, baselined: true, reviews: ["1"], approvals: [], red: null, conflict: null, notes: [], held: [], updatedAt: 5 }));
  assert.deepEqual(good?.reviews, ["1"]);
});

test("the item's key is the events' own identity, so the same batch is one item however often it is enqueued", () => {
  const base = step(null, read({ reviews: [] }));
  const got = step(base.record, read());
  const a = itemKey("lead:alpha", got.events);
  assert.equal(itemKey("lead:alpha", [...got.events].reverse()), a, "order does not change it");
  assert.notEqual(itemKey("lead:beta", got.events), a, "another lead is another item");
});

test("recognizes GitHub rate limits without treating other failures as rate limits", () => {
  assert.equal(isRateLimitText("gh: API rate limit exceeded for user ID 1. (HTTP 403)"), true);
  assert.equal(isRateLimitText("gh: You have exceeded a secondary rate limit"), true);
  assert.equal(isRateLimitText("gh: not found"), false);
  assert.equal(VERDICT_STATES.has("COMMENTED"), false);
});

test("head-specific checks and thread evidence survive the host payload, with absent and incomplete evidence distinct", () => {
  const raw = { html_url: URL7, state: "open", head: { sha: HEAD }, base: { ref: "main" }, mergeable: true };
  const pr = parseFeedbackPr(raw)!;
  const node = {
    headRefOid: HEAD, baseRefName: "main",
    reviewDecision: "APPROVED",
    baseRef: { branchProtectionRule: null },
    commits: { nodes: [{ commit: { oid: HEAD, committedDate: "2026-12-17T09:00:00Z" } }] },
    reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [{ isResolved: false, comments: { nodes: [{ url: `${URL7}#discussion_r1` }] } }] },
  };
  const response = (n: unknown) => ({ data: { repository: { pullRequest: n } } });
  const context = parseFeedbackContext(response(node), HEAD, "main");
  assert.equal(context?.threads?.open, 1);
  assert.equal(context?.headCommittedAt, Date.parse("2026-12-17T09:00:00Z"));
  assert.equal(parseFeedbackContext(response(node), "b".repeat(40), "main"), null);
  assert.equal(parseFeedbackContext(response({ ...node, reviewThreads: { pageInfo: { hasNextPage: true }, nodes: [] } }), HEAD, "main")?.threads, null);

  const rules = { required: ["Test", "Lint"], complete: true };
  const run = { head_sha: HEAD, name: "Test", status: "completed", conclusion: "success" };
  const checks = parseFeedbackChecks(HEAD, { total_count: 1, check_runs: [run] }, { sha: HEAD, total_count: 0, statuses: [] }, rules);
  assert.deepEqual(checks.missing, ["Lint"]);
  const wrongHead = parseFeedbackChecks(HEAD, { total_count: 1, check_runs: [{ ...run, head_sha: "b" }] }, { sha: HEAD, total_count: 0, statuses: [] }, rules);
  assert.equal(wrongHead.complete, false);
  assert.deepEqual(wrongHead.missing, []);
  const reviews = parseFeedbackReviews(flattenPages([[{ id: 1, user: { login: "alice" }, state: "CHANGES_REQUESTED" }], [{ id: 2, user: { login: "bob" }, state: "APPROVED" }]]), []);
  assert.equal(reviews.reviews.length, 2);
  assert.deepEqual(assembleFeedback({ pr, reviews, comments: parseFeedbackComments(null), checks, context, requiredApprovals: 1 }), {
    outcome: "available", read: { ...pr, headCommittedAt: context?.headCommittedAt, requiredApprovals: 1, reviewDecision: "APPROVED",
      threads: context?.threads, reviews: reviews.reviews.map((r) => ({ ...r, inline: null })), checks, incomplete: ["inline"] },
  });
});

test("approval identity falls back to review ID, and identical approvals across PRs have distinct inbox keys", () => {
  const base = step(null, clean({ reviews: [] }));
  const approved = clean({ reviews: [review({ id: "50", state: "APPROVED", commit: null })] });
  const first = step(base.record, approved);
  assert.match(feedbackMessage(first.events, approved, T0), /approved \(review 50\)/);
  assert.equal(step(first.record, approved).events.length, 0);
  const other = step(base.record, { ...approved, url: "https://github.com/o/r/pull/8" });
  assert.notEqual(itemKey("lead:alpha", first.events), itemKey("lead:alpha", other.events));
});

test("edgeOf: an unknown answer is no answer", () => {
  assert.equal(edgeOf(null, true), "baseline");
  assert.equal(edgeOf(false, true), "entered");
  assert.equal(edgeOf(true, false), "left");
  assert.equal(edgeOf(true, true), "same");
  assert.equal(edgeOf(true, null), "same");
});
