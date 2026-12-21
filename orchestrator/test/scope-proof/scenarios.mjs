import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { readFileSync } from "node:fs";
import { cardAnswer } from "../../contract.ts";
import { fixture } from "./host.mjs";
import { device } from "./browser.mjs";

const question = "Only on demand?";
const second = "Can I change this later?";
const reply = "Yes. The report runs only when you request it.";
const draft = "Keep this unsent draft";
const before = JSON.parse(readFileSync(new URL("./before.json", import.meta.url)));
const note = (card, text, retryKey) => ({ decisionId: card.id, revision: card.rev, text, retryKey });
const choose = (card, option = "1") => ({
  decisionId: card.id, revision: card.rev, turn: card.discussion.turn,
  pendingNoteIds: card.discussion.pendingNotes.map(n => n.id), option,
});
const answer = (card, option, via = "desktop") => cardAnswer(card, option, null, via);

let controls = 0;
afterEach(t => {
  t.diagnostic(`${controls} counterexamples rejected`);
  controls = 0;
});

function check(actual, expected, counterexample) {
  const verify = observation => assert.deepStrictEqual(observation, expected);
  assert.throws(() => verify(counterexample), assert.AssertionError);
  controls++;
  verify(actual);
}

test("all off • card, badge and lead recovery match the baseline, Other answers", async t => {
  const s = await fixture(t, false);
  const phone = await device(t, s, 390);
  const snapshot = await s.snapshot(phone);
  check(snapshot.card, before.card, { ...snapshot.card, discussion: { nextActor: "owner" } });
  check(snapshot.badge, before.badge, 0);
  check(snapshot.inbox, before.inbox, snapshot.inbox + "\nUse scopeRespond");
  check(snapshot.screen, before.screen, snapshot.screen + "\n- button Discuss");
  await phone.textbox.fill(question);
  await phone.sendOther();
  check(s.decision().answer.text, question, null);
});

test("retry • duplicate sends replay, mismatches fail, two notes survive", async t => {
  const s = await fixture(t);
  const body = note(await s.card(), question, "first");
  check(s.feed(), 1, 0);
  const first = await s.send(body);
  const again = await s.send(body);
  check(again, first, { id: "different" });
  const mismatch = await s.post("scopeDiscuss", { ...body, text: second });
  check(mismatch.status, 409, 200);
  check(mismatch.data.error.delta.discussion, first.discussion, null);
  await s.send(note(await s.card(), second, "second"));
  const { pendingNotes, nextActor } = (await s.card()).discussion;
  check(pendingNotes.map(n => n.text), [question, second], [question, question, second]);
  check(new Set(pendingNotes.map(n => n.id)).size, 2, 1);
  check(nextActor, "lead", "owner");
  check(await s.badge(), 0, 1);
  check(s.feed(), 0, 1);
  check(s.triage().length, 0, 1);
  check(s.decision().answer, null, { option: "1" });
});

test("simultaneous choices • phone and desktop share one revision and only one wins", async t => {
  const s = await fixture(t);
  const card = await s.card();
  const clients = await Promise.all([390, 1440].map(width => device(t, s, width)));
  const results = await Promise.all(clients.map((p, i) => p.post("answer", answer(card, String(i + 1), i ? "desktop" : "phone"))));
  check(results.map(r => r.status).sort(), [200, 409], [200, 200]);
  check(s.decision().answer.option, String(results.findIndex(r => r.status === 200) + 1), null);
  check(s.answers().length, 1, 2);
});

test("missing lead • composer and start route remain available", async t => {
  const s = await fixture(t);
  s.stopLead();
  for (const width of [390, 1440]) {
    const p = await device(t, s, width);
    await p.compose(draft);
    check(await p.textbox.inputValue(), draft, "");
    check(await p.button(/start lead/i).isVisible(), true, false);
    check(await p.button("Send follow-up").isDisabled(), true, false);
    await p.capture("missing");
  }
  check(s.started(), 0, 1);
});

test("restart • acknowledging the inbox and replying to one note leaves the other owed", async t => {
  const s = await fixture(t);
  const card = await s.card();
  await s.send(note(card, question, "first"));
  await s.send(note(await s.card(), second, "second"));
  const pending = await s.card();
  const [a, b] = pending.discussion.pendingNotes;
  check(s.ack() > 0, true, false);
  await s.reply(a.id, reply);
  await s.restart();
  await s.reply(a.id, reply);
  const { nextActor, pendingNotes, replies } = (await s.card()).discussion;
  check(pendingNotes.map(n => n.id), [b.id], []);
  check(nextActor, "lead", "owner");
  check(replies.map(r => [r.replyTo, r.text]), [[a.id, reply]], [[b.id, reply]]);
  check((await s.inbox()).includes(second), true, false);
  check((await s.post("withdrawAndChoose", choose(pending))).status, 409, 200);
  check((await s.post("answer", answer(card, "1"))).status, 409, 200);
  check(s.answers().length, 0, 1);
});

test("rollback • normal card returns, cached writes fail, re-enabling restores the note", async t => {
  const s = await fixture(t);
  const card = await s.card();
  await s.send(note(card, question, "first"));
  const pending = await s.card();
  await s.switchTo(false);
  const phone = await device(t, s, 390);
  check(await phone.screen(), before.screen, before.screen + "\n- button Discuss");
  check(await s.badge(), 1, 0);
  check(/scope_?respond/i.test(await s.inbox()), false, true);
  for (const [op, body] of [["withdrawAndChoose", choose(pending)], ["scopeDiscuss", note(card, second, "second")]]) {
    check((await s.post(op, body)).status, 422, 200);
  }
  await phone.capture("rollback");
  await s.switchTo(true);
  check((await s.card()).discussion.pendingNotes, pending.discussion.pendingNotes, []);
  check(await s.badge(), 0, 1);
  check(s.decision().answer, null, { option: "1" });
  check(s.started(), 0, 1);
});

test("withdraw • stale set conflicts, exact set settles only this card and notifies once", async t => {
  const s = await fixture(t);
  await s.send(note(await s.card(), question, "first"));
  const old = await s.card();
  await s.send(note(old, second, "second"));
  const current = choose(await s.card());
  for (const body of [choose(old), { ...current, pendingNoteIds: current.pendingNoteIds.slice(1) }]) {
    check((await s.post("withdrawAndChoose", body)).status, 409, 200);
    check(s.decision().answer, null, { option: "1" });
  }
  check((await s.post("withdrawAndChoose", current)).status, 200, 409);
  check(s.decision().answer.option, "1", "2");
  check(s.withdrawn(), current.pendingNoteIds.toSorted(), []);
  const notices = s.notices().filter(n => n.body.includes("withdrew"));
  check(notices.length, 1, 0);
  for (const id of current.pendingNoteIds) check(notices[0].body.includes(id), true, false);
  check(s.answers().length, 1, 0);
  check(s.started(), 0, 1);
});

test("stale choice • a reply invalidates a withdrawal and old one-click answers", async t => {
  const s = await fixture(t);
  const initial = await s.card();
  await s.send(note(initial, question, "first"));
  const pending = await s.card();
  await s.reply(pending.discussion.pendingNotes[0].id, reply);
  const latest = await s.card();
  check(latest.discussion.nextActor, "owner", "lead");
  check(s.feed(), 1, 0);
  check((await s.post("withdrawAndChoose", choose(pending))).status, 409, 200);
  check(latest.rev > pending.rev && pending.rev > initial.rev, true, false);
  for (const stale of [answer(initial, "1", "phone"), answer(pending, "1")]) {
    const result = await s.post("answer", stale);
    check(result.status, 409, 200);
    check(result.data.error.delta.revision, latest.rev, stale.rev);
  }
  check(s.answers().length, 0, 1);
  check((await s.post("answer", answer(latest, "2"))).status, 200, 409);
  check(s.decision().answer.option, "2", "1");
});

test("confirmation • a racing note refreshes both devices without losing draft or choice", async t => {
  const s = await fixture(t);
  await s.send(note(await s.card(), question, "one"));
  const clients = await Promise.all([390, 1440].map(width => device(t, s, width)));
  for (const p of clients) {
    await p.compose(draft);
    await p.button(/On demand/).click();
    await p.expectText("Notes to withdraw");
  }
  await s.send(note(await s.card(), second, "two"));
  const latest = await s.card();
  for (const p of clients) {
    const result = await p.withdraw(409);
    check(result.error.delta.discussion, latest.discussion, null);
    await p.expectText("2. " + second);
    check(await p.occurrences("1. " + question), 1, 0);
    check(await p.occurrences("Choose On demand?"), 1, 0);
    check(await p.textbox.inputValue(), draft, "");
    check(s.withdrawn(), [], [latest.discussion.pendingNotes[0].id]);
    await p.capture("confirm");
  }
  await clients[0].withdraw(200);
  check(s.withdrawn(), choose(latest).pendingNoteIds.toSorted(), []);
  check(s.decision().answer.option, "1", "2");
  check(s.answers().length, 1, 0);
  check(s.started(), 0, 1);
});

test("phone to desktop • send, reply and choose on a disposable backup", async t => {
  const s = await fixture(t, true, process.env.SCOPE_BACKUP ?? "");
  const phone = await device(t, s, 390);
  const desktop = await device(t, s, 1440);
  const first = await s.card();
  check(await s.badge(), 1, 0);
  await phone.compose(question);
  await phone.capture("compose");
  await phone.send();
  await phone.expectText("Lead to reply");
  check(await s.badge(), 0, 1);
  check(await phone.steps(), 1, 2);
  await phone.capture("waiting");
  await desktop.refresh();
  await desktop.expectText("Lead to reply");
  check(await desktop.occurrences(question), 1, 2);
  await desktop.capture("waiting");
  const pending = await s.card();
  await s.reply(pending.discussion.pendingNotes[0].id, reply);
  await desktop.refresh();
  await desktop.expectText("Your turn");
  check(await s.badge(), 1, 0);
  check(await desktop.occurrences("You: " + question), 1, 2);
  check(await desktop.occurrences("Lead: " + reply), 1, 2);
  await desktop.capture("replied");
  check((await phone.post("answer", answer(first, "1", "phone"))).status, 409, 200);
  await desktop.choose();
  check(await s.badge(), 0, 1);
  check(s.decision().answer.option, "1", "2");
  check(s.answers().length, 1, 0);
  check(s.started(), 0, 1);
});
