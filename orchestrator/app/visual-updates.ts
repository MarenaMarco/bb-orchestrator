import { projectRuns } from "./run-count.ts";
import type { Projects } from "../contract.ts";
import { stripMarkdown } from "../core/owner.ts";
import { isStale } from "../core/status.ts";

type Attributes = Readonly<Record<string, string>>;
export type Scope = { project: string; choices: string[]; cases: number };
const safeLabel = /^[\p{L}\p{N}][\p{L}\p{N} ._+()-]{0,47}$/u;

// Directive attributes are untrusted. No markup, URLs, commands or send
// actions cross this boundary. An invalid proposal stays plain text.
export function proposal(attrs: Attributes): Scope | null {
  const { project, options, cases } = attrs;
  if (!project || !safeLabel.test(project) || !options || options.length > 200 || !cases || !/^[1-9]\d{0,4}$/.test(cases)) return null;
  const choices = options.split("|").map(s => s.trim());
  if (choices.length < 2 || choices.length > 4 || !choices.every(s => safeLabel.test(s)) || new Set(choices).size !== choices.length) return null;
  return { project, choices, cases: Number(cases) };
}

export function scopeDraft(p: Scope, selected: string[], samples: number): string | null {
  if (!Number.isInteger(samples) || samples < 1 || samples > 99999 || !selected.length || selected.some(s => !p.choices.includes(s))) return null;
  return "For " + p.project + ", revise the plan for " + selected.join(" vs ") + " with " + samples +
    " cases each (" + selected.length * samples + " total). Show the budget and acceptance criteria before starting. Do not run it yet.";
}

export type Update = {
  slug: string; label: string; detail: string; key: string; priority: number; at: number;
};

// Read only the project's existing signals. A completed run never answers
// a decision or promotes a PR. Dismissals belong to one revision of a card.
export function updates(projects: Projects, now: number): Update[] {
  const rows: Update[] = [];
  for (const p of projects) {
    if (!p.lead || p.archivedAt != null) continue;
    const add = (label: string, text: string, priority: number, at: number, id = "") => {
      const detail = stripMarkdown(text).trim();
      if (detail) rows.push({ slug: p.slug, label, detail, priority, at, key: JSON.stringify([p.slug, label, id, at, detail]) });
    };
    const s = p.summary;
    const need = s?.needsYou;
    if (need?.count) add("Needs you", need.question || need.title || "Review a decision", 0, need.since ?? 0, need.id ?? "");
    if (p.heldAt != null) continue;
    const st = p.status;
    const fresh = st && !isStale(st, now) && !s?.statusOutOfDate;
    const blocker = s?.blockers[0] ?? (fresh ? st.blockers[0] : null);
    if (blocker) add("Blocked", blocker, 1, st?.updatedAt ?? 0);
    for (const run of projectRuns(p, now)) {
      const name = run.runner?.id;
      const label = run.label + " · " + run.percent;
      const detail = name ? name + " · " + run.counts : run.counts;
      const priority = run.runner?.phase === "failed" ? 1 : 2;
      // A heartbeat renews freshness without undoing a dismissal.
      rows.push({ slug: p.slug, at: run.at, label, detail, priority,
        key: JSON.stringify([p.slug, label, name ?? run.at, detail]) });
    }
    if (p.mode === "scoping" || p.tasks?.length) add("Scoping", p.tasks?.[0]?.name || st?.goal || "Review scope", 3, st?.updatedAt ?? 0);
    for (const pr of p.prs ?? []) {
      if (pr.state === "open" && pr.attention) add("PR #" + pr.number, pr.attention, 4, pr.seenAt ?? 0);
    }
    const request = p.direct?.messages.find(m => m.state === "delivered" || m.state === "pending" || m.state === "queued");
    if (request) add("Awaiting reply", request.text || "Attachment", 5, request.at, request.id);
  }
  return rows.sort((a, b) => a.priority - b.priority || b.at - a.at);
}
