import { RunnerDetail } from "./runner-detail.tsx";
import { runCount } from "./run-count.ts";
import { Button } from "./ui/button.tsx";
import { useState } from "react";
import type { Projects } from "../contract.ts";
import { age } from "./lanes.ts";
import { projectBrief } from "./project-brief.ts";

const states = { active: "In progress", done: "Done", blocked: "Blocked", waiting: "Waiting", next: "Next" };

export function ProjectBrief({ project, now }: { project: Projects[number]; now: number }) {
  const [expanded, setExpanded] = useState(true);
  const { facts, stale, steps, pr, otherPRs } = projectBrief(project, now);
  if (!facts.length && !steps.length && !pr && !runCount(project, now)) return null;
  return (
    <section data-project-brief={project.slug} aria-label="Project summary" className="mt-1 min-w-0 rounded-lg border bg-muted/20 text-xs">
      <Button type="button" variant="ghost" size="xs" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex justify-start min-h-9 w-full items-center gap-2 rounded-lg px-3 text-left hover:bg-muted/50">
        <span className="font-medium">At a glance</span>
        {stale ? <span className="text-muted-foreground">Last reported plan</span> : null}
        <span aria-hidden className="ml-auto">{expanded ? "⌃" : "⌄"}</span>
      </Button>
      {expanded ? <div className="grid grid-cols-1 min-w-0 gap-2 px-3 pb-3">
        <RunnerDetail project={project} now={now} />
        {steps.length ? <ol aria-label="Milestones" className="flex min-w-0 list-none flex-wrap gap-1 p-0">
          {steps.map(s => (
            <li key={s.i} data-step-state={s.state} title={states[s.state] + " · " + s.title}
              className="flex min-w-0 max-w-full items-center gap-1 rounded border px-1.5 py-1">
              <span className="sr-only">{states[s.state]} </span>
              <span aria-hidden className={s.state === "done" ? "text-(--success)" :
                s.state === "active" ? "text-primary" : s.state === "next" ? "text-muted-foreground" : "text-(--warning-text)"}>
                {s.state === "done" ? "✓" : s.state === "active" ? "●" : s.state === "next" ? "○" : s.state === "blocked" ? "!" : "◷"}
              </span>
              <span className="truncate">{s.title}</span>
            </li>
          ))}
        </ol> : null}
        {facts.map(f => <div key={f.label} className="grid min-w-0 gap-0.5">
          <div className="flex items-baseline gap-2 text-muted-foreground">
            <span className={f.attention ? "font-medium text-(--warning-text)" : ""}>{f.label}</span>
            {f.at != null ? <span className="text-[11px]">{age(f.at, now)} ago</span> : null}
          </div>
          <span className="line-clamp-2 [overflow-wrap:anywhere]" title={f.text}>{f.text}</span>
        </div>)}
        {pr ? <div className="flex flex-wrap gap-x-3 gap-y-1 border-t pt-2 [overflow-wrap:anywhere]">
          <b>PR #{pr.number}</b><span>Review · {pr.review || "Unknown"}</span><span>Checks · {pr.checks || "Unknown"}</span>
          {otherPRs ? <span>+{otherPRs} open</span> : null}
        </div> : null}
      </div> : null}
    </section>
  );
}
