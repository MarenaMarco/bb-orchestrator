import assert from "node:assert/strict";
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import plugin from "../../server.ts";
import { Engine } from "../../core/engine.ts";
import { WRITES } from "../../contract.ts";

const project = "report-timing";
const thread = "T-timing";
const noop = new Proxy(() => {}, { get: (_, key) => key === "then" ? undefined : noop, apply: () => noop });
const stub = fields => new Proxy(fields, { get: (obj, k) => obj[k] ?? noop });
const ports = { now: Date.now, deliver: async () => ({ delivery: "sent" }), mirror() {}, changed() {}, log() {} };

export async function fixture(t, enabled = true, backup) {
  mkdirSync(".scratch-test", { recursive: true });
  const root = mkdtempSync(join(process.cwd(), ".scratch-test", "scope-"));
  const file = join(root, "scenario.db");
  let db, engine, lead, config, change, reads, id;
  let starts = 0;
  const tools = new Map();
  const routes = new Map();
  const close = async () => {
    await setImmediate();
    db?.close();
  };
  t.after(async () => {
    try { await close(); } finally { rmSync(root, { recursive: true, force: true }); }
  });
  if (backup !== undefined) {
    assert.match(backup, /\/pre-install(-\d+)?\.db$/, "Provide an offline pre-install backup");
    assert.ok(lstatSync(backup).isFile());
    copyFileSync(backup, file);
  }
  async function open() {
    db = Object.assign(new DatabaseSync(file), { name: file });
    engine = new Engine(db, ports, { batchInbox: true, scopeDiscussion: enabled });
    if (!id) {
      if (backup === undefined) engine.register("T-cos", "cos", null);
      else assert.ok(engine.agentByAddress("cos") && engine.projects().length > 1);
      assert.ok(!engine.project(project));
      engine.createProject(project, "normal", "cos", "Report schedule", "", backup ? "active" : "scoping");
      engine.register(thread, "lead", project);
    }
    lead = engine.agentByThread(thread);
    await plugin(stub({
      pluginId: "orchestrator",
      storage: { database: () => db, kv: noop },
      agents: stub({ registerTool: tool => tools.set(tool.name, tool) }),
      rpc: { register: (_, handlers) => { reads = handlers; } },
      http: { route: (_, path, handler) => routes.set(path, handler) },
      sdk: stub({ threads: stub({
        get: async ({ threadId }) => ({ id: threadId, status: engine.agentByThread(threadId)?.status }),
        send: async () => ({ delivery: "sent" }),
        spawn: async () => { starts++; throw Error("Unexpected thread launch"); },
        queuedMessages: { list: async () => [] },
      }) }),
      settings: { define(schema) {
        const values = Object.fromEntries(Object.entries(schema).map(([key, spec]) => [key, spec.default]));
        assert.equal(values.scopeDiscussion ?? false, false);
        Object.assign(values, { stateDir: root, projectsDir: join(root, "projects"), diskPath: root,
          memoryConfig: "", ownerName: "", batchInbox: true, scopeDiscussion: enabled });
        return { get: async () => values, onChange: fn => { if ("scopeDiscussion" in schema) { config = values; change = fn; } } };
      } },
    }));
  }
  async function call(name, body) {
    const tool = tools.get(name);
    assert.ok(tool, "Missing tool " + name);
    const result = await tool.execute(tool.parameters.parse(body), { threadId: thread });
    assert.ok(!result.isError, "Tool failed " + name);
    return result.content[0].text;
  }
  await open();
  const scope = async () => {
    const { projects, badge } = await reads.scope(null);
    const live = engine.agentByAddress("lead:" + project);
    const roster = [{ slug: project, lead: live && { address: live.address, threadId: live.threadId, status: live.status, mon: null } }];
    return { projects: projects.filter(p => p.slug === project), badge, roster };
  };
  const offset = backup ? (await scope()).badge : 0;
  const task = backup ? engine.openTask(lead, "Schedule reports") : null;
  await call("orch_ask", { title: "Timing", question: "When should the report run?",
    scope_task: task?.id,
    options: [{ label: "On demand", detail: "Run when requested." }, { label: "Daily", detail: "Run every morning." }] });
  const card = async () => {
    const cards = (await scope()).projects.flatMap(p => p.cards);
    assert.equal(cards.length, 1);
    return cards[0];
  };
  id = (await card()).id;
  const badge = async () => (await scope()).badge - offset;
  const inbox = () => call("orch_inbox", { recovery: true });
  async function post(op, body, key) {
    const route = routes.get(WRITES[op]);
    assert.ok(route, "Missing route " + op);
    return route({
      req: { url: "https://app.test/", json: async () => body,
        header: n => ({ origin: "https://app.test", "sec-fetch-site": "same-origin", "idempotency-key": key })[n.toLowerCase()] },
      json: (data, status = 200) => ({ status, data }),
    });
  }
  return {
    scope, post, card, badge, inbox,
    async snapshot(phone) {
      const { askedAt, ...fields } = await card();
      return JSON.parse(JSON.stringify({ card: fields, badge: await badge(), inbox: await inbox(), screen: await phone.screen() })
        .replaceAll(id, "<card>").replaceAll(askedAt, "<time>"));
    },
    async send(body) {
      const r = await post("scopeDiscuss", body);
      assert.equal(r.status, 200);
      assert.ok(r.data.result);
      return r.data.result;
    },
    reply: (replyTo, text) => call("orch_scope_respond", { decisionId: id, replyTo, text, retryKey: "reply-" + replyTo }),
    ack: () => engine.batch.ack(lead, engine.batch.read(lead).cursor),
    stopLead: () => engine.retire(thread),
    decision: () => engine.decision(id),
    feed: () => engine.feed({ cursor: null, filter: "needs" }).counts.needsYou,
    triage: () => db.prepare("SELECT id FROM items WHERE recipient='cos' AND (kind='decision.new' OR needs_ack=1) AND ref=?").all(id),
    withdrawn: () => db.prepare("SELECT id FROM scope_messages WHERE decision_id=? AND withdrawn_at IS NOT NULL").all(id).map(m => m.id).sort(),
    notices: () => db.prepare("SELECT body FROM items WHERE recipient=? AND kind='notice' AND ref=?").all(lead.address, id),
    answers: () => db.prepare("SELECT id FROM items WHERE recipient=? AND kind='decision.answer' AND ref=?").all(lead.address, id),
    started: () => starts + Number(task ? !engine.openTasks(project).some(t => t.id === task.id) : engine.project(project).mode !== "scoping")
      + engine.agents().filter(a => a.project === project && a.role === "thread").length,
    async restart() { await close(); await open(); },
    async switchTo(on) {
      enabled = on;
      engine.settings = { ...engine.settings, scopeDiscussion: on };
      await change({ ...config, scopeDiscussion: on });
    },
  };
}
