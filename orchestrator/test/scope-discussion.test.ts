import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { Engine } from "../core/engine.ts";
import { prune } from "../core/retention.ts";

const question = { title: "Timing", question: "When?", options: [{ label: "Daily" }, { label: "On demand" }] };
const conflict = { kind: "conflict" };

function setup(scopeDiscussion = true, whole = false) {
  const db = new DatabaseSync(":memory:");
  const ports = { now: Date.now, deliver: async () => ({ delivery: "sent" as const }), mirror() {}, changed() {}, log() {} };
  const restart = () => new Engine(db as never, ports, { scopeDiscussion });
  const e = restart();
  const cos = e.register("cos", "cos", null);
  const lead = e.register("l", "lead", "reports");
  if (whole) e.setMode("reports", "scoping", "cos");
  const scopeTask = whole ? undefined : e.openTask(lead, "Timing").id;
  const d = e.ask(lead, { ...question, scopeTask });
  const card = () => e.scopeView()[0]!.cards.find(c => c.id === d.id)!;
  const send = (text: string) => ({ decisionId: d.id, revision: card().rev, text, retryKey: text });
  const respond = (replyTo: string) => ({ decisionId: d.id, replyTo, text: "We can do that.", retryKey: replyTo });
  const close = () => e.ask(lead, { ...question, scopingDone: { task: scopeTask, summary: "Ready", doc: "/reports/plan.md", projectMd: "/reports/PROJECT.md" } });
  const choose = () => ({ decisionId: d.id, revision: card().rev, turn: card().discussion!.turn, pendingNoteIds: card().discussion!.pendingNotes.map(n => n.id), option: "2" });
  return { e, db, restart, cos, lead, scopeTask, d, card, send, respond, close, choose };
}

test("two sends, retry, receipts, one reply and recovery preserve the other turn", () => {
  const { e, db, lead, cos, restart, d, card, send, respond } = setup();
  assert.deepEqual(card().discussion, { nextActor: "owner", turn: 0, pendingNotes: [], replies: [], latestRevisionReason: null });
  const request = send("Only on demand?");
  const one = e.scopeDiscuss(request);
  const two = e.scopeDiscuss(send("Keep CSV?"));
  assert.deepEqual(e.scopeDiscuss(request), one);
  assert.throws(() => e.scopeDiscuss({ ...request, text: "changed" }), conflict);
  assert.deepEqual(card().discussion!.pendingNotes.map(n => n.id), [one.id, two.id]);
  assert.equal(e.items(100).find(i => i.id === one.id)?.about, "decision:" + d.id);
  assert.equal(e.items(100).filter(i => i.recipient === cos.address && i.ref === one.id && i.kind === "copy").length, 1);
  assert.equal(e.items(100).filter(i => i.kind === "decision.new").length, 0);
  const read = e.batch.read(lead);
  assert.match(read.text, /orch_scope_respond/);
  e.batch.ack(lead, read.cursor!);
  for (const note of [one, two]) e.ack(lead, note.id, "done", "Taken");
  assert.equal(card().discussion!.pendingNotes.length, 2);
  const reply = respond(one.id);
  assert.throws(() => e.scopeRespond(cos, reply), { kind: "forbidden" });
  assert.throws(() => e.scopeRespond(e.register("l2", "lead", "another"), reply), { kind: "forbidden" });
  const result = e.scopeRespond(lead, reply);
  assert.deepEqual(e.scopeRespond(lead, reply), result);
  assert.throws(() => e.scopeRespond(lead, { ...reply, text: "changed" }), conflict);
  assert.throws(() => e.scopeRespond(lead, { ...reply, retryKey: "again" }), conflict);
  assert.equal(card().discussion!.nextActor, "lead");
  assert.deepEqual(card().discussion!.pendingNotes.map(n => n.id), [two.id]);
  const post = e.feed({ filter: "all", cursor: null }).posts.find(p => p.key === "decision:" + d.id)!;
  assert.deepEqual(post.card?.discussion, card().discussion);
  assert.equal(post.replies, 3);
  assert.deepEqual(post.thread.filter(m => m.who === lead.address).map(m => m.text), [reply.text]);
  prune(db as never, Date.now() + 10 * 86400000, { retentionDays: 1, activityRetentionDays: 1 });
  const recovered = restart();
  assert.ok(recovered.items(100).some(i => i.id === two.id));
  assert.match(recovered.inbox(lead).text, new RegExp("orch_scope_respond.*" + two.id));
  assert.deepEqual(recovered.scopeDiscuss(request), one);
  recovered.scopeRespond(lead, respond(two.id));
  assert.equal(card().discussion!.nextActor, "owner");
  assert.equal(card().discussion!.replies.length, 2);
  assert.throws(() => e.personAnswer(d.id, d.rev, "1", null, "phone"), conflict);
  assert.throws(() => e.ask(cos, { ...question, revises: d.id, why: "changed" }));
  e.ask(lead, { ...question, revises: d.id, why: "On demand is available" });
  assert.equal(card().discussion!.latestRevisionReason, "On demand is available");
  assert.equal(e.personAnswer(d.id, card().rev, "2", null, "desktop").answer?.label, "On demand");
});

test("discussion pairs replies with the original notes in owner order even when answered in reverse", () => {
  const { e, lead, card, send, respond } = setup();
  const first = e.scopeDiscuss(send("What time?"));
  const second = e.scopeDiscuss(send("Every day?"));
  const last = e.scopeDiscuss(send("Even on holidays?"));
  e.scopeRespond(lead, { ...respond(second.id), text: "Weekdays only." });
  e.scopeRespond(lead, { ...respond(first.id), text: "At noon." });
  const discussion = card().discussion!;
  assert.deepEqual(discussion.replies.map(r => [r.replyTo, r.replyToText, r.text]), [
    [first.id, "What time?", "At noon."],
    [second.id, "Every day?", "Weekdays only."],
  ]);
  assert.deepEqual(discussion.pendingNotes.map(n => n.id), [last.id]);
  assert.equal(discussion.nextActor, "lead");
});

for (const whole of [true, false]) test("pending notes block every close and stale Yes after reply, whole=" + whole, () => {
  const { e, lead, scopeTask, d, card, send, respond, close } = setup(true, whole);
  const done = close();
  assert.throws(() => e.scopeDiscuss({ ...send("Discuss"), decisionId: done.id, revision: done.rev }));
  const note = e.scopeDiscuss(send("Keep CSV?"));
  for (const via of ["desktop", "phone", "voice"] as const) {
    assert.throws(() => e.personAnswer(d.id, card().rev, "1", null, via), conflict);
    assert.throws(() => e.personAnswer(d.id, card().rev, null, "Other", via), conflict);
    assert.throws(() => e.personSecret(d.id, card().rev, "/code", via, true), conflict);
    assert.throws(() => e.personAnswer(done.id, e.decision(done.id)!.rev, "1", null, via), conflict);
  }
  if (scopeTask) assert.throws(() => e.dropTask(lead, scopeTask), conflict);
  else assert.throws(() => e.setMode("reports", "active", "cos"), conflict);
  const during = e.decision(done.id)!.rev;
  e.scopeRespond(lead, respond(note.id));
  for (const rev of [done.rev, during]) assert.throws(() => e.personAnswer(done.id, rev, "1", null, "phone"), conflict);
  e.personAnswer(done.id, e.decision(done.id)!.rev, "1", null, "desktop");
  assert.equal(e.scopeView().length, 0);
  if (whole) {
    e.setMode("reports", "scoping", "cos");
    assert.equal(e.ask(lead, question).state, "asked");
    assert.equal(e.scopeView()[0]!.cards[0]!.discussion?.turn, 0);
  }
});

test("withdraw requires the exact current set and option, settles only the question, and tells the lead", () => {
  const { e, lead, scopeTask, d, card, send, respond, choose } = setup();
  const one = e.scopeDiscuss(send("Keep CSV?"));
  const stale = choose();
  const two = e.scopeDiscuss(send("Include JSON?"));
  const current = choose();
  for (const input of [stale, { ...current, turn: stale.turn }, { ...current, revision: stale.revision }, { ...current, pendingNoteIds: [one.id] }, { ...current, pendingNoteIds: [one.id, one.id] }])
    assert.throws(() => e.withdrawAndChoose(input), conflict);
  assert.throws(() => e.withdrawAndChoose({ ...current, option: "99" }));
  assert.equal(card().discussion!.pendingNotes.length, 2);
  const result = e.withdrawAndChoose({ ...current, pendingNoteIds: [two.id, one.id] });
  assert.equal(result.discussion.nextActor, null);
  assert.deepEqual(result.discussion.pendingNotes, []);
  assert.throws(() => e.withdrawAndChoose(current), conflict);
  assert.throws(() => e.scopeRespond(lead, respond(two.id)), conflict);
  assert.equal(e.task(scopeTask!)!.state, "scoping");
  assert.equal(e.decision(d.id)?.answer?.option, "2");
  assert.equal(e.decision(d.id)?.history.filter(h => h.event === "answer").length, 1);
  assert.equal(e.directInForce(lead.address).length, 0);
  const notices = e.items(100).filter(i => i.recipient === lead.address && i.ref === d.id);
  for (const note of [one, two]) {
    assert.equal(e.items(100).find(i => i.id === note.id)?.outcome, "superseded");
    assert.ok(notices.some(i => /withdr/i.test(i.body) && i.body.includes(note.id)));
  }
});

test("off keeps existing scopes unchanged, blocks cached operations and preserves notes across a toggle", () => {
  const old = setup(false);
  assert.equal(old.card().discussion, undefined);
  assert.throws(() => old.e.scopeDiscuss(old.send("Hi")));
  old.e.settings = { ...old.e.settings, scopeDiscussion: true };
  assert.equal(old.card().discussion, undefined);
  assert.equal(old.e.personAnswer(old.d.id, old.d.rev, null, "Other", "phone").answer?.text, "Other");
  const { e, lead, card, send, respond, choose } = setup();
  const request = send("Still open?");
  const note = e.scopeDiscuss(request);
  const withdrawal = choose();
  e.settings = { ...e.settings, scopeDiscussion: false };
  assert.equal(card().discussion, undefined);
  assert.doesNotMatch(e.inbox(lead).text, /orch_scope_respond/);
  assert.throws(() => e.scopeDiscuss(request));
  assert.throws(() => e.scopeRespond(lead, respond(note.id)));
  assert.throws(() => e.withdrawAndChoose(withdrawal));
  e.settings = { ...e.settings, scopeDiscussion: true };
  assert.deepEqual(card().discussion, note.discussion);
});

test("missing lead or wrong project image leaves no turn and no receipt", () => {
  const { e, lead, card, send } = setup();
  const request = send("Timing?");
  e.setStatus(lead.threadId, "archived");
  assert.throws(() => e.scopeDiscuss(request), /live lead/);
  e.setStatus(lead.threadId, "idle");
  assert.throws(() => e.scopeDiscuss({ ...request, images: ["unknown"] }), /image/);
  assert.equal(card().discussion!.turn, 0);
  assert.equal(e.scopeDiscuss(request).discussion.pendingNotes.length, 1);
});

test("archive and restore keep the card open for a replacement lead, including an image-only note", () => {
  const { e, lead, card, send, respond } = setup();
  const image = { name: "example.png", mime: "image/png" as const, size: 1, path: "/images/example.png", sourceProject: null };
  e.register("other", "lead", "other");
  const other = e.addDirectImage("other", image);
  const request = { ...send("attachment"), text: "", images: [e.addDirectImage("reports", image)] };
  assert.throws(() => e.scopeDiscuss({ ...request, images: [other] }), /image/);
  const note = e.scopeDiscuss(request);
  assert.deepEqual(e.scopeDiscuss(request), note);
  assert.equal(e.directImagesOf(note.id).length, 1);
  e.archiveProject("reports");
  const replacement = e.register("new", "lead", "reports");
  assert.equal(card().discussion!.pendingNotes[0]?.id, note.id);
  assert.match(e.inbox(replacement).text, new RegExp("orch_scope_respond.*" + note.id));
  assert.throws(() => e.scopeRespond(lead, respond(note.id)), { kind: "forbidden" });
  assert.equal(e.scopeRespond(replacement, respond(note.id)).discussion.nextActor, "owner");
});

test("late retries replay after the owner chose and closed the task", () => {
  const { e, lead, card, close, send, respond } = setup();
  const request = send("When?");
  const note = e.scopeDiscuss(request);
  const reply = respond(note.id);
  const result = e.scopeRespond(lead, reply);
  const d = card();
  e.personAnswer(d.id, d.rev, "1", null, "desktop");
  const done = close();
  e.personAnswer(done.id, done.rev, "1", null, "desktop");
  assert.deepEqual(e.scopeDiscuss(request), note);
  assert.deepEqual(e.scopeRespond(lead, reply), result);
});

test("failed answer delivery rolls the choice, withdrawals and turn back together", () => {
  const { e, db, d, card, send, choose } = setup();
  const note = e.scopeDiscuss(send("Later?"));
  const before = choose();
  db.exec("CREATE TEMP TRIGGER fail_answer BEFORE INSERT ON items WHEN NEW.kind='decision.answer' BEGIN SELECT RAISE(ABORT, 'failed delivery'); END");
  assert.throws(() => e.withdrawAndChoose(before), /failed delivery/);
  assert.equal(e.decision(d.id)!.answer, null);
  assert.deepEqual(card().discussion, note.discussion);
  assert.deepEqual(choose(), before);
  assert.equal(e.items(100).find(i => i.id === note.id)?.outcome, null);
});

test("a withdrawal racing a reply conflicts even when the other note stays open", () => {
  const { e, lead, send, respond, choose } = setup();
  const note = e.scopeDiscuss(send("When?"));
  e.scopeDiscuss(send("Format?"));
  const before = choose();
  e.scopeRespond(lead, respond(note.id));
  assert.throws(() => e.withdrawAndChoose(before), conflict);
  assert.equal(e.withdrawAndChoose(choose()).discussion.nextActor, null);
});


test("only fresh lead questions join a new cycle, and turning it off writes no discussion records", () => {
  const { db, e, lead, scopeTask } = setup(false);
  for (const table of ["scope_cycles", "scope_cards", "scope_messages"]) assert.equal(db.prepare(`SELECT * FROM ${table}`).all().length, 0);
  e.settings = { ...e.settings, scopeDiscussion: true };
  const old = e.ask(lead, { ...question, scopeTask });
  const task = e.openTask(lead, "New task");
  const fresh = e.ask(lead, { ...question, scopeTask: task.id });
  const worker = e.register("worker", "thread", "reports", lead.threadId);
  const forwarded = e.forward(lead, e.ask(worker, question).id, null, task.id);
  const cards = e.scopeView()[0]!.cards;
  assert.deepEqual(cards.filter(d => d.discussion).map(d => d.id), [fresh.id]);
  for (const d of [old, forwarded]) assert.throws(() => e.scopeDiscuss({ decisionId: d.id, revision: d.rev, text: "Hi", retryKey: "123" }));
  const note = e.scopeDiscuss({ decisionId: fresh.id, revision: fresh.rev, text: "Hi", retryKey: "123" });
  assert.throws(() => e.scopeRespond(worker, { decisionId: fresh.id, replyTo: note.id, text: "Yes", retryKey: "123" }), { kind: "forbidden" });
  assert.equal(e.dropTask(lead, scopeTask!).task.state, "dropped");
});

test("bulk pending ids are scoped by project, deduplicated and empty when disabled", () => {
  const { e, lead, send, respond, d, scopeTask, choose } = setup();
  const first = e.scopeDiscuss(send("CSV?"));
  const second = e.scopeDiscuss(send("JSON?"));
  const other = e.ask(lead, { ...question, scopeTask });
  e.scopeDiscuss({ decisionId: other.id, revision: other.rev, text: "Also?", retryKey: "other" });
  assert.deepEqual(e.scopeAwaitingLead("another"), new Set());
  assert.deepEqual(e.scopeAwaitingLead("reports"), new Set([d.id, other.id]));
  e.scopeRespond(lead, respond(first.id));
  assert.deepEqual(e.scopeAwaitingLead("reports"), new Set([d.id, other.id]));
  assert.deepEqual(choose().pendingNoteIds, [second.id]);
  e.withdrawAndChoose(choose());
  assert.deepEqual(e.scopeAwaitingLead("reports"), new Set([other.id]));
  e.settings = { ...e.settings, scopeDiscussion: false };
  assert.deepEqual(e.scopeAwaitingLead("reports"), new Set());
});

test("the board can read outstanding decisions across projects or for one project", () => {
  const { e, d, send } = setup();
  e.scopeDiscuss(send("First"));
  e.scopeDiscuss(send("Second"));
  const lead = e.register("second", "lead", "another");
  const scopeTask = e.openTask(lead, "Timing").id;
  const other = e.ask(lead, { ...question, scopeTask });
  e.scopeDiscuss({ decisionId: other.id, revision: other.rev, text: "When?", retryKey: "other" });
  assert.deepEqual(e.scopeAwaitingLead(), new Set([d.id, other.id]));
  assert.deepEqual(e.scopeAwaitingLead(null), new Set([d.id, other.id]));
  assert.deepEqual(e.scopeAwaitingLead("reports"), new Set([d.id]));
  assert.deepEqual(e.scopeAwaitingLead("another"), new Set([other.id]));
});

test("archive preserves open scope mail for the next lead without dead-lettering it", () => {
  const { e, send, lead } = setup();
  const note = e.scopeDiscuss(send("Keep CSV?"));
  const message = e.ownerMessage("reports", "Separate message");
  e.batch.ack(lead, e.batch.read(lead).cursor!);
  const unseen = e.scopeDiscuss(send("Also JSON?"));
  e.archiveProject("reports");
  const items = e.items(100);
  assert.equal(items.find(i => i.id === message.id)?.state, "dead");
  for (const { id } of [note, unseen]) {
    assert.notEqual(items.find(i => i.id === id)?.state, "dead");
    assert.ok(!items.some(i => i.ref === id && i.kind === "notice"));
  }
  const replacement = e.registerStarted("next", "lead", "reports");
  const digest = e.batch.read(replacement).text;
  for (const { id } of [note, unseen]) assert.ok(digest.includes(id));
});

test("acknowledging a discussion note produces no direct answer, activity, copy or unread dot", () => {
  const { e, db, lead, send, respond } = setup();
  const { id } = e.scopeDiscuss(send("Only CSV?"));
  const copies = () => e.items(100).filter(i => i.ref === id && i.recipient === "cos").length;
  const initial = copies();
  e.ack(lead, id, "done", "Looking into it");
  assert.equal(db.prepare("SELECT 1 FROM events WHERE ref=? AND kind='direct-answer'").get(id), undefined);
  assert.ok(!e.board().some(r => r.ref === id && r.title.includes("answered")));
  assert.equal(copies(), initial);
  const line = e.directLines().get("reports")!;
  assert.equal(line.unread, false);
  for (const m of [line.messages[0]!, e.directHistory("reports", null, 10).messages[0]!]) {
    assert.equal(m.id, id);
    assert.equal(m.note, null);
    assert.equal(m.answeredAt, null);
    assert.equal(m.unread, false);
  }
  e.scopeRespond(lead, respond(id));
  assert.notEqual(e.directHistory("reports", null, 10).messages[0]!.note, "Looking into it");
  const normal = e.ownerMessage("reports", "Separate question");
  e.ack(lead, normal.id, "done", "Yes");
  assert.equal(e.directLines().get("reports")!.unread, true);
});

test("engine replay normalizes whitespace on keys and treats no images as an empty list", () => {
  const { e, lead, send, respond } = setup();
  const input = send("Only CSV?");
  const note = e.scopeDiscuss({ ...input, images: [], retryKey: "  owner  " });
  assert.deepEqual(e.scopeDiscuss({ ...input, retryKey: "owner" }), note);
  const reply = respond(note.id);
  const response = e.scopeRespond(lead, { ...reply, retryKey: "  lead  " });
  assert.deepEqual(e.scopeRespond(lead, { ...reply, retryKey: "lead" }), response);
  assert.throws(() => e.scopeRespond(lead, { ...reply, retryKey: "lead", text: "Different" }), conflict);
});
