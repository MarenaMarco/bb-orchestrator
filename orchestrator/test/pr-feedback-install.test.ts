// The opt-in PR feedback on a disposable install (2026-12-17): the plugin's real server entry, its real PR poll, its
// real engine and database, the real host handlers, and a `gh` that answers from fixture files — all in a temp folder,
// so nothing here touches a live bb, its settings or its GitHub login.
//
// What it proves, end to end:
//   - with the setting off the poll makes no feedback read at all (the fake gh's own log has no feedback command), keeps no
//     facts and enqueues nothing — the waits' existing reads still happen, unchanged;
//   - with it on, the first pull of a tracked PR only baselines it, and a review or a red required check that arrives
//     afterwards is reported once, in full, to the PR's project lead;
//   - a second pull, and a restart of the whole plugin over the same database, add nothing: the inbox item's key is the
//     event's identity;
//   - a long report is readable in the inbox's own parts;
//   - GitHub refusing a read for its rate limit pauses the reads and leaves every fact as it was.
import assert from "node:assert/strict";
import { test, afterEach } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import plugin from "../server.ts";
import { Engine, type DeliverResult } from "../core/engine.ts";
import { prHandlers } from "../open-prs/host.ts";
import { prHostDefs } from "../open-prs/host-contract.ts";

const URL7 = "https://github.com/o/r/pull/7";
const HEAD = "a".repeat(40);

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});

/** A throwaway install: a data folder, one project folder, a fake `gh` on PATH and the fixtures it answers with. */
function install() {
  const root = mkdtempSync(join(tmpdir(), "orch-prfb-"));
  roots.push(root);
  const projects = join(root, "projects");
  mkdirSync(join(projects, "alpha"), { recursive: true });
  writeFileSync(join(projects, "alpha", "PROJECT.md"), "# alpha\n\nThe demo project.\n");
  writeFileSync(join(projects, "alpha", "project.json"), "{}");
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  const ghLog = join(root, "gh.log");
  const ghFixtures = join(root, "gh-fixtures.json");
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env node
const { appendFileSync, readFileSync } = require("node:fs");
const args = process.argv.slice(2);
appendFileSync(process.env.GH_LOG, JSON.stringify(args) + "\\n");
const f = JSON.parse(readFileSync(process.env.GH_FIXTURES, "utf8"));
if (args[0] === "api") {
  if (f.ratelimit) { process.stderr.write("gh: API rate limit exceeded for user ID 1. (HTTP 403)\\n"); process.exit(1); }
  const endpoint = args[1] === "graphql" ? "threads" : args.at(-1);
  const payload = (f.api || {})[endpoint];
  if (payload === undefined) { process.stderr.write("missing fixture for " + endpoint); process.exit(1); }
  process.stdout.write(JSON.stringify(payload));
  process.exit(0);
}
if (args[0] === "pr" && args[1] === "view") {
  process.stdout.write(JSON.stringify((f.wait || {})[args[2]] || {}));
  process.exit(0);
}
process.stdout.write("[]");
`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const dbFile = join(root, "data.db");

  /** The seed: a CoS, a lead for alpha, and one open PR wait, written by a plain engine before the plugin loads. */
  const seed = () => {
    const db = new DatabaseSync(dbFile);
    const e = new Engine(db as never, { now: Date.now, deliver: async () => ({ delivery: "sent" }) as DeliverResult, mirror: () => {}, changed: () => {}, log: () => {} });
    const cos = e.register("T-cos", "cos", null);
    e.register("T-la", "lead", "alpha");
    e.watchAdd(cos, { to: "lead:alpha", pr: URL7, when: "merged", note: "merge it when it is ready" });
    db.close();
  };

  /** One plugin load over that database: services started on demand, tools captured, gh answered from fixtures. */
  async function load(opts: { feedback: boolean; settings?: Record<string, unknown> }) {
    const tools = new Map<string, { execute: (p: unknown, c: { threadId: string }) => Promise<{ content: { text: string }[]; isError?: boolean }> }>();
    const services = new Map<string, { start: (signal: AbortSignal) => Promise<void> }>();
    const db = Object.assign(new DatabaseSync(dbFile), { name: dbFile });
    const kv = new Map<string, unknown>();
    const logs: string[] = [];
    const noop: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : noop), apply: () => noop });
    const host = { call: async (method: keyof typeof prHostDefs, input: unknown) => {
      const request = prHostDefs[method].input.parse(input);
      const result = await (prHandlers as Record<string, (i: unknown) => Promise<unknown>>)[method]!(request);
      return prHostDefs[method].output.parse(result);
    } };
    const sdk: any = {
      threads: { list: async () => [], get: async ({ threadId }: { threadId: string }) => ({ id: threadId, title: null, archivedAt: null, status: "idle", environmentId: null }), context: async () => null, send: async () => ({ delivery: "sent" }), interactions: { list: async () => [] }, events: { list: async () => [] }, update: async () => ({}) },
      hosts: { list: async () => [{ id: "m1", name: "box", type: "persistent", lifecycle: { phase: "active" }, status: "connected" }] },
      plugins: { callRpc: async () => ({}) },
      environments: { get: async () => null },
    };
    const bb: any = new Proxy(
      {},
      {
        get(_t, k) {
          if (k === "pluginId") return "orchestrator";
          if (k === "settings")
            return {
              define: (schema: Record<string, { default: unknown }>) => {
                const v: any = Object.fromEntries(Object.entries(schema).map(([key, d]) => [key, d.default]));
                Object.assign(v, { stateDir: join(root, "state"), projectsDir: projects, memoryConfig: "", prPollMinutes: 1, prFeedback: opts.feedback, dreamsEnabled: false, ...(opts.settings ?? {}) });
                return { get: async () => v, onChange: () => {} };
              },
            };
          if (k === "storage") return { database: () => db, kv: { get: async (key: string) => kv.get(key) ?? null, set: async (key: string, value: unknown) => void kv.set(key, value) } };
          if (k === "agents") return { registerTool: (t: { name: string }) => tools.set(t.name, t as never), configure: () => {}, contributeInstructions: () => {} };
          if (k === "background") return { service: (name: string, s: { start: (signal: AbortSignal) => Promise<void> }) => services.set(name, s) };
          if (k === "hosts") return { experimental_client: () => host };
          if (k === "sdk") return new Proxy(sdk, { get: (t: any, key) => (key in t ? t[key] : noop) });
          if (k === "log") return { info: (m: string) => logs.push(`info ${m}`), warn: (m: string) => logs.push(`warn ${m}`), error: (m: string) => logs.push(`error ${m}`) };
          if (k === "onDispose") return () => {};
          return noop;
        },
      },
    );
    await plugin(bb);
    return { tools, services, logs, db };
  }

  /** Run the plugin's clock until the first PR poll is done, then stop it. */
  async function poll(h: Awaited<ReturnType<typeof load>>, want: () => boolean): Promise<void> {
    const svc = h.services.get("clock");
    assert.ok(svc, "the clock service is registered");
    const ac = new AbortController();
    const run = svc.start(ac.signal);
    const deadline = Date.now() + 15_000;
    while (Date.now() < deadline && !want()) await new Promise((r) => setTimeout(r, 50));
    assert.ok(want(), h.logs.join("\n"));
    ac.abort();
    await run.catch(() => {});
  }

  const setFixtures = (f: unknown) => writeFileSync(ghFixtures, JSON.stringify(f));
  const ghCalls = () => (existsSync(ghLog) ? readFileSync(ghLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l) as string[]) : []);
  return { root, dbFile, seed, load, poll, setFixtures, ghCalls, env: { PATH: `${bin}:${process.env.PATH}`, GH_LOG: ghLog, GH_FIXTURES: ghFixtures } };
}

/** The fixture a `gh pr view` answers with, for the wait's own read. */
const waitFixture = (p: { state?: string; review?: string; checks?: string } = {}) => ({
  [URL7]: {
    url: URL7,
    number: 7,
    title: "Add the thing",
    state: p.state ?? "OPEN",
    isDraft: false,
    reviewDecision: p.review ?? "CHANGES_REQUESTED",
    statusCheckRollup: [{ __typename: "CheckRun", name: "Test", status: "COMPLETED", conclusion: p.checks === "passing" ? "SUCCESS" : "FAILURE", detailsUrl: "https://ci.example/Test", isRequired: true }],
    mergeable: "MERGEABLE",
    mergeStateStatus: "BLOCKED",
    headRefOid: HEAD,
    commits: [{ oid: HEAD, committedDate: "2026-12-17T09:00:00Z" }],
    changedFiles: 2,
    additions: 20,
    deletions: 3,
    baseRefName: "main",
  },
});

const restPr = "repos/o/r/pulls/7";
const checkPage = "https://ci.example/Test";
const inlinePage = `${URL7}#discussion_r42`;
const apiFixture = (p: { review?: string; conclusion?: string; inline?: boolean } = {}) => ({
  [restPr]: { html_url: URL7, number: 7, title: "Add the thing", state: "open", draft: false, head: { sha: HEAD }, base: { ref: "main", repo: { full_name: "o/r" } }, mergeable: true, mergeable_state: "blocked", user: { login: "pr-author" } },
  [`${restPr}/reviews?per_page=100`]: [p.review ? [{
    id: 1, state: "CHANGES_REQUESTED", submitted_at: "2026-12-17T09:30:00Z", commit_id: HEAD,
    user: { login: "coderabbitai[bot]", type: "Bot" }, html_url: `${URL7}#pullrequestreview-1`, body: p.review,
  }] : []],
  ...(p.inline === false ? {} : {
    [`${restPr}/comments?per_page=100`]: [p.review ? [{
      pull_request_review_id: 1, path: "src/retry.ts", line: 42, body: "bound this loop", html_url: inlinePage,
    }] : []],
  }),
  "repos/o/r/rules/branches/main": [{ type: "required_status_checks", parameters: { required_status_checks: [{ context: "Test" }] } }],
  [`repos/o/r/commits/${HEAD}/check-runs?per_page=100`]: { total_count: 1, check_runs: [{ head_sha: HEAD, name: "Test", status: "completed", conclusion: p.conclusion ?? "success", details_url: checkPage }] },
  [`repos/o/r/commits/${HEAD}/status?per_page=100`]: { sha: HEAD, total_count: 0, statuses: [] },
  threads: { data: { repository: { pullRequest: {
    headRefOid: HEAD, baseRefName: "main", reviewDecision: "CHANGES_REQUESTED",
    baseRef: { branchProtectionRule: null },
    commits: { nodes: [{ commit: { oid: HEAD, committedDate: "2026-12-17T09:00:00Z" } }] },
    reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] },
  } } } },
});
const readCalls = (calls: string[][]) => calls.filter((c) => c[0] === "api" && c.at(-1) === restPr).length;

/** The feedback items the lead was sent. */
const reports = (db: DatabaseSync) => db.prepare(`SELECT id, body, ref, send_key FROM items WHERE send_key LIKE 'prfb:%' ORDER BY created_at, rowid`).all() as { id: string; body: string; ref: string; send_key: string }[];

test("off: the poll makes no feedback read, keeps no facts and reports nothing", async () => {
  const i = install();
  i.seed();
  i.setFixtures({ wait: waitFixture(), api: apiFixture() });
  process.env.GH_LOG = i.env.GH_LOG;
  process.env.GH_FIXTURES = i.env.GH_FIXTURES;
  const path = process.env.PATH;
  process.env.PATH = i.env.PATH;
  try {
    const h = await i.load({ feedback: false });
    await i.poll(h, () => i.ghCalls().some((c) => c[0] === "pr" && c[1] === "view"));
    assert.equal(i.ghCalls().filter((c) => c[0] === "api").length, 0, "no feedback read at all");
    assert.equal(i.ghCalls().filter((c) => c[0] === "pr" && c[1] === "view").length, 1, "the wait's own read still happens, unchanged");
    assert.equal(reports(h.db).length, 0);
    assert.equal((h.db.prepare(`SELECT COUNT(*) AS n FROM pr_feedback`).get() as { n: number }).n, 0, "nothing kept");
  } finally {
    process.env.PATH = path;
  }
});

test("on: a change request and a red required check are reported once, in full, across a second pull and a restart", async () => {
  const i = install();
  i.seed();
  process.env.GH_LOG = i.env.GH_LOG;
  process.env.GH_FIXTURES = i.env.GH_FIXTURES;
  const path = process.env.PATH;
  process.env.PATH = i.env.PATH;
  const longText = `${"Please make the retry bounded. ".repeat(200)}END`;
  try {
    // the baseline pull: nothing is reported, the PR is simply recorded
    i.setFixtures({ wait: waitFixture(), api: apiFixture() });
    const first = await i.load({ feedback: true });
    await i.poll(first, () => (first.db.prepare(`SELECT COUNT(*) AS n FROM pr_feedback`).get() as { n: number }).n === 1);
    assert.equal(reports(first.db).length, 0, "the first read only records what is already there");
    assert.ok(readCalls(i.ghCalls()) > 0, "and it did read GitHub, once");

    // the review lands, and with it a failing required check
    i.setFixtures({ wait: waitFixture({ checks: "failing" }), api: apiFixture({ conclusion: "failure", review: longText }) });
    const second = await i.load({ feedback: true });
    await i.poll(second, () => reports(second.db).length > 0);
    const sent = reports(second.db);
    assert.equal(sent.length, 1, "one report for the pass, not one per event");
    const body = sent[0]!.body;
    assert.equal(sent[0]!.ref, URL7);
    assert.match(body, /coderabbitai\[bot\] \(the code-review bot\) asked for changes/);
    assert.match(body, /src\/retry\.ts:42/);
    assert.ok(body.includes(inlinePage), "the comment link survives the host and inbox");
    assert.match(body, /> bound this loop/, "the inline comment is quoted as data");
    assert.match(body, /required checks are failing: Test <https:\/\/ci\.example\/Test>/, "the red check is named with its page");
    assert.ok(body.includes("END"), "the whole review body is in the item, not a preview of it");

    // a long report is read through the inbox's own parts, as the lead
    const inbox = second.tools.get("orch_inbox");
    assert.ok(inbox, "orch_inbox is registered");
    const part1 = await inbox.execute({ id: sent[0]!.id, part: 1 }, { threadId: "T-la" });
    assert.match(part1.content[0]!.text, /Part 1 of \d+/, "the report is split into parts the lead can read");
    assert.match(part1.content[0]!.text, /UNTRUSTED/, "and keeps its untrusted label in its parts");

    // the same reading again: nothing new
    const again = second;
    const before = reports(again.db).length;
    const lastUpdate = (again.db.prepare(`SELECT updated_at FROM pr_feedback`).get() as { updated_at: number }).updated_at;
    await i.poll(again, () => (again.db.prepare(`SELECT updated_at FROM pr_feedback`).get() as { updated_at: number }).updated_at > lastUpdate);
    assert.equal(reports(again.db).length, before, "a repeated pull reports nothing");

    // a restart over the same database: the event's identity survives it
    first.db.close();
    second.db.close();
    const restarted = await i.load({ feedback: true });
    const lastPoll = (restarted.db.prepare(`SELECT updated_at FROM pr_feedback`).get() as { updated_at: number }).updated_at;
    await i.poll(restarted, () => (restarted.db.prepare(`SELECT updated_at FROM pr_feedback`).get() as { updated_at: number }).updated_at > lastPoll);
    assert.equal(reports(restarted.db).length, before, "a restart neither loses nor repeats a report");
    restarted.db.close();
  } finally {
    process.env.PATH = path;
  }
});

test("on: GitHub's rate limit pauses the reads and leaves the facts it had", async () => {
  const i = install();
  i.seed();
  process.env.GH_LOG = i.env.GH_LOG;
  process.env.GH_FIXTURES = i.env.GH_FIXTURES;
  const path = process.env.PATH;
  process.env.PATH = i.env.PATH;
  try {
    i.setFixtures({ wait: waitFixture(), api: apiFixture() });
    const first = await i.load({ feedback: true });
    await i.poll(first, () => (first.db.prepare(`SELECT COUNT(*) AS n FROM pr_feedback`).get() as { n: number }).n === 1);
    const kept = (first.db.prepare(`SELECT json FROM pr_feedback`).get() as { json: string }).json;
    i.setFixtures({ ratelimit: true });
    const second = await i.load({ feedback: true });
    const before = i.ghCalls().length;
    await i.poll(second, () => readCalls(i.ghCalls().slice(before)) > 0 && second.logs.some((m) => /rate limit refused a read/.test(m)));
    assert.equal((second.db.prepare(`SELECT json FROM pr_feedback`).get() as { json: string }).json, kept, "a refused read changes nothing");
    assert.equal(reports(second.db).length, 0);
    assert.ok(second.logs.some((m) => /pr feedback: GitHub's rate limit refused a read/.test(m)), "and says so in the log");
  } finally {
    process.env.PATH = path;
  }
});
