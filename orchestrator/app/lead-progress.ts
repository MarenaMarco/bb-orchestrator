import type { DirectLine, Projects } from "../contract.ts";
import { planOf } from "../core/status.ts";

type Project = Projects[number];
export const FRESH_FOR = 2 * 60 * 60 * 1000;

// Only the status card's checkpoint is a run measurement. A score, a date,
// the step count and the state of the lead's thread are not measurements.
export function runCount(status: Project["status"], now: number) {
  const update = status?.update;
  if (!update || !Number.isFinite(update.updateAt) || update.updateAt > now + 60_000 || now - update.updateAt >= FRESH_FOR) return null;
  const match = /^Run processed (\d{1,10})\/(\d{1,10}) (cases|units|jobs|batches)$/i.exec(update.at.trim());
  if (!match) return null;
  const done = Number(match[1]);
  const total = Number(match[2]);
  if (!total || done > total) return null;
  return { done, total, unit: match[3]!.toLowerCase(), percent: Math.floor(100 * done / total) };
}

export function leadProgress(p: Project, now: number) {
  const quiet = p.archivedAt != null || p.heldAt != null || !p.lead;
  const run = !quiet && !p.summary?.statusOutOfDate && runCount(p.status, now);
  if (run) return {
    kind: "run", value: run.percent + "%", ratio: run.done / run.total,
    title: "Run · " + run.done + " / " + run.total + " " + run.unit,
  } as const;
  const plan = p.status && (p.plan ?? planOf(p.status, () => null));
  const waiting = p.summary?.motion === "waiting" || !!p.summary?.needsYou?.count || !!p.summary?.blockers?.length;
  const state = quiet ? "Paused" : waiting ? "Waiting" : p.summary?.motion === "moving" ? "Active" : "Idle";
  if (plan?.total && p.status) {
    const old = quiet || p.summary?.statusOutOfDate || now - p.status.updatedAt >= FRESH_FOR;
    const value = plan.done + "/" + plan.total;
    const label = quiet ? state : waiting ? "Waiting" : old ? "Last plan" : "Plan";
    return {
      kind: old ? "last" : waiting ? "waiting" : "plan", value, ratio: plan.done / plan.total,
      title: label + " · " + value + " steps" + (plan.current ? " · " + plan.current.title : ""),
    } as const;
  }
  return { kind: waiting && !quiet ? "waiting" : "unknown", value: state, ratio: null, title: state + " · No count reported" } as const;
}

export function awaitingReply(line: DirectLine | null | undefined) {
  return (line?.messages ?? []).filter((m) =>
    m.state !== "dead" && (m.state !== "closed" ||
      (!m.note?.trim() && m.outcome !== "replied" && m.outcome !== "superseded" && m.outcome !== "cancelled")));
}
