import { useState } from "react";
import { projectBrief } from "./project-brief.ts";
import { projectColor, tinted } from "./project-pill.tsx";
import { age } from "./lanes.ts";
import { VisualButton as Btn } from "./ui/visual-button.tsx";
import { planRow, type Project } from "./visual-updates.ts";

export function ProjectTrail({ project, now }: { project: Project; now: number }) {
  const { steps, stale, facts } = projectBrief(project, now);
  const [view, show] = useState("");
  const stepKey = (i: number) => i + ":" + steps[i].title;
  const fromPlan = steps.findIndex((s) => s.state === "blocked" || s.state === "active" || s.state === "waiting" || s.state === "next");
  const picked = steps.findIndex((_, i) => stepKey(i) === view);
  const index = picked !== -1 ? picked : fromPlan !== -1 ? fromPlan : steps.length - 1;
  const color = projectColor(project),
    step = steps[index];
  const next = facts.find(
    (f) =>
      ["Needs you", "Blocked", "Waiting on", "Last wait", "Last blocker", "Next", "Last planned"].includes(f.label) &&
      f.text !== step?.title,
  );
  if (!step)
    return <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{planRow(project)?.detail ?? "No plan reported yet."}</p>;
  return (
    <section
      data-project-trail=""
      className="grid min-w-0 grid-cols-1 gap-2 rounded-lg border p-2.5"
      style={{ borderColor: tinted(color, 20), backgroundColor: tinted(color, 4) }}
    >
      <div className="flex justify-between gap-2 text-[11px] text-muted-foreground">
        <span>
          {stale ? "Last reported plan" : "Plan"}
          {project.status && " · " + age(project.status.updatedAt, now) + " ago"}
        </span>
        {picked !== -1 && (
          <Btn type="button" onClick={() => show("")}>
            Reset step
          </Btn>
        )}
      </div>
      <div className="flex min-w-0 gap-1 overflow-x-auto">
        {steps.map((s, i) => (
          <Btn
            key={stepKey(i)}
            data-trail-step={i}
            type="button"
            aria-label={"Step " + (i + 1) + " · " + s.state + " · " + s.title}
            title={s.title}
            aria-pressed={i === index}
            onClick={() => show(stepKey(i))}
            className="h-6 min-w-5 flex-1 rounded border text-[11px] font-semibold"
            style={{
              backgroundColor: s.state === "done" ? tinted(color, 20) : undefined,
              borderColor: i === index ? color : "transparent",
              color: s.state === "blocked" ? "var(--warning-text)" : s.state === "done" || i === index ? color : "var(--muted-foreground)",
            }}
          >
            {s.state === "done" && index !== i ? "✓" : i + 1}
          </Btn>
        ))}
      </div>
      <div aria-live="polite" className="text-xs leading-4 [overflow-wrap:anywhere]">
        <strong style={{ color }}>
          Step {index + 1} · {step.state}
        </strong>
        <p className="mt-0.5">{step.title}</p>
      </div>
      {next && (
        <p className="line-clamp-3 text-[11px] leading-4 text-muted-foreground [overflow-wrap:anywhere]" title={next.text}>
          <b>{next.label}</b> · {next.text}
        </p>
      )}
    </section>
  );
}
