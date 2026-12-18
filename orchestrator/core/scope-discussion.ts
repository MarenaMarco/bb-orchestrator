import type { ScopeDelta, ScopeDiscussion } from "../contract.ts";
import type { Db } from "./db.ts";
import { EngineError, type Decision } from "./model.ts";

export class ScopeConflict extends EngineError {
  delta: ScopeDelta;

  constructor(d: Decision, discussion: ScopeDiscussion, message: string) {
    super("conflict", message);
    this.delta = { id: d.id, revision: d.rev, discussion };
  }
}

export function openCycle(db: Db, project: string, task: string | null, now: number) {
  endCycle(db, project, task, now);
  db.prepare("INSERT INTO scope_cycles(project,task,opened_at) VALUES (?,?,?)").run(project, task, now);
}

export function endCycle(db: Db, project: string, task: string | null, now: number) {
  db.prepare("UPDATE scope_cycles SET closed_at=? WHERE project=? AND task IS ? AND closed_at IS NULL").run(now, project, task);
}

export function enroll(db: Db, d: Decision) {
  if (d.kind !== "question" || d.orchestrator.action || d.orchestrator.scoping_done) return;
  db.prepare(`INSERT INTO scope_cards(decision_id,cycle)
    SELECT ?,id FROM scope_cycles WHERE project=? AND task IS ? AND closed_at IS NULL`)
    .run(d.id, d.project, d.orchestrator.scope_task ?? null);
}

export function discussionFor(db: Db, d: Decision): ScopeDiscussion | undefined {
  const card = db.prepare(`SELECT c.turn FROM scope_cards c JOIN scope_cycles s ON c.cycle=s.id
    WHERE c.decision_id=? AND s.closed_at IS NULL AND s.project=? AND s.task IS ?`)
    .get(d.id, d.project, d.orchestrator.scope_task ?? null) as { turn: number } | undefined;
  if (!card) return;
  const rows = db.prepare(`SELECT COALESCE(r.id,m.id) AS id, COALESCE(r.text,m.text) AS text,
      COALESCE(r.at,m.at) AS at, r.reply_to AS replyTo, m.text AS replyToText
    FROM scope_messages m LEFT JOIN scope_messages r ON r.reply_to=m.id AND r.decision_id=m.decision_id
    WHERE m.decision_id=? AND m.reply_to IS NULL AND m.withdrawn_at IS NULL
    ORDER BY m.turn`).all(d.id) as { id: string; text: string; at: number; replyTo: string | null; replyToText: string }[];
  const pendingNotes: ScopeDiscussion["pendingNotes"] = [];
  const replies: ScopeDiscussion["replies"] = [];
  for (const { replyTo, replyToText, ...msg } of rows) {
    if (replyTo) replies.push({ ...msg, replyTo, replyToText });
    else pendingNotes.push(msg);
  }
  return {
    nextActor: d.state !== "asked" ? null : pendingNotes.length ? "lead" : "owner",
    turn: card.turn,
    pendingNotes, replies,
    latestRevisionReason: d.orchestrator.revised?.why ?? null,
  };
}

export function pendingScope(db: Db, project?: string | null, task?: string | null) {
  return db.prepare(`SELECT m.decision_id AS decisionId,m.id FROM scope_cycles s
    JOIN scope_cards c ON c.cycle=s.id JOIN scope_messages m ON m.decision_id=c.decision_id
    JOIN decisions d ON d.id=c.decision_id
    WHERE ${project == null ? "" : "s.project=? AND"} s.closed_at IS NULL ${task === undefined ? "" : "AND s.task IS ?"}
      AND d.state='asked' AND json_extract(d.json,'$.orchestrator.scope')=1
      AND json_extract(d.json,'$.orchestrator.scope_task') IS s.task
      AND m.reply_to IS NULL AND m.withdrawn_at IS NULL AND NOT EXISTS (SELECT 1 FROM scope_messages r WHERE r.reply_to=m.id)
    ORDER BY m.at,m.turn`).all(...(project == null ? [] : [project]), ...(task === undefined ? [] : [task])) as { decisionId: string; id: string }[];
}
