import { css, KIND_TONES } from "./palette.ts";
import { ProjectTrail } from "./studio-trail.tsx";
import { useState, type ReactNode } from "react";
import {
  Activity,
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  Clock3,
  FlaskConical,
  GitPullRequest,
  ListChecks,
  MessageCircle,
  Pin,
  Play,
  X,
  ChartNoAxesColumn,
} from "lucide-react";
import type { Projects } from "../contract.ts";
import { leadProgress } from "./lead-progress.ts";
import { leadChatView } from "./lead-chat.ts";
import { projectColor, tinted } from "./project-pill.tsx";
import { type Update } from "./visual-updates.ts";
import { type Recording } from "./visual-session.tsx";
import { age } from "./lanes.ts";
import { gates } from "./gate-states.ts";
import { VisualButton as Btn } from "./ui/visual-button.tsx";
import { SizedSection } from "./panel-resize.tsx";
import { overviewRows, byProject, runPath } from "./studio.ts";
import { usePins } from "./studio-pins.ts";
import { Draft, actionClass } from "./chat-widgets.tsx";

type Props = {
  projects: Projects;
  rows: Update[];
  now: number;
  name: (slug: string) => string;
  threadId: string;
  onProject?: (slug: string) => void;
  onChat?: (slug: string) => void;
  scope: (slug: string) => void;
  tickets: (slug: string) => void;
  show: (row: Update) => void;
  replay: () => void;
  recording?: Recording;
  focus: string;
  direct: boolean;
  filter: string;
  setFilter: (slug: string) => void;
};
const accents = [
  "var(--warning-text)",
  "var(--primary)",
  "var(--success)",
  css(KIND_TONES.merge),
  css(KIND_TONES.asked),
  css(KIND_TONES.report),
  "var(--muted-foreground)",
  "var(--primary)",
];
export const activityIcons = [CircleAlert, Clock3, Activity, GitPullRequest, FlaskConical, ChartNoAxesColumn, ListChecks, Activity];
function Section({ id, rows, children }: { id: number; rows: Update[]; children: ReactNode }) {
  const [expanded, set] = useState(true);
  const Icon = activityIcons[id];
  const title = ["Needs you", "Awaiting a reply", "Runs", "Open pull requests", "Scoping", "Results", "Reviews", "Plan"][id];
  return (
    <div className="min-w-0 border-t pt-2.5">
      <Btn
        type="button"
        aria-expanded={expanded}
        className="mb-1.5 flex w-full items-center justify-start gap-2 rounded-md py-1 text-xs font-semibold"
        onClick={() => set(!expanded)}
      >
        <Icon size={15} style={{ color: accents[id] }} />
        {title}
        <span
          style={{ color: accents[id], backgroundColor: tinted(accents[id]) }}
          className="rounded px-1.5 py-0.5 text-[11px] tabular-nums"
        >
          {rows.length}
        </span>
        <ChevronDown size={13} className={"ml-auto text-muted-foreground " + (expanded ? "" : "-rotate-90")} />
      </Btn>
      {expanded && (
        <SizedSection id={"overview-" + id} label={title} limit="45vh">
          {children}
        </SizedSection>
      )}
    </div>
  );
}
function Cluster({ group, render }: { group: Update[]; render: (r: Update) => ReactNode }) {
  const [all, set] = useState(false);
  return (
    <div className="grid grid-cols-1 gap-1">
      {(all ? group : group.slice(0, 1)).map(render)}
      {group.length > 1 && (
        <Btn className="mb-1 pl-2 text-left text-[11px] text-muted-foreground" type="button" aria-expanded={all} onClick={() => set(!all)}>
          {all ? "Show less" : "+" + (group.length - 1) + " more here"}
        </Btn>
      )}
    </div>
  );
}
function EventSection({ id, rows, render }: { id: number; rows: Update[]; render: (r: Update) => ReactNode }) {
  const [all, set] = useState(false);
  const groups = id === 0 || id === 6 ? byProject(rows) : rows.map((r) => [r]);
  const limit = id === 1 ? 5 : 3;
  return (
    <Section rows={rows} id={id}>
      <div className="grid min-w-0 grid-cols-1 gap-1">
        {(all ? rows.map((r) => [r]) : groups.slice(0, limit)).map((group) => (
          <Cluster key={group[0].key} group={group} render={render} />
        ))}
      </div>
      {rows.length > limit && (
        <Btn
          type="button"
          aria-expanded={all}
          onClick={() => set(!all)}
          className="mt-1 w-full rounded-md bg-muted/50 py-1.5 text-muted-foreground"
        >
          {all ? "Show less" : "Show all " + rows.length + " updates"}
        </Btn>
      )}
    </Section>
  );
}
export function StudioOverview({
  projects,
  rows,
  now,
  name,
  show,
  recording,
  replay,
  onChat,
  onProject,
  scope,
  tickets,
  threadId,
  focus,
  direct,
  filter,
  setFilter,
}: Props) {
  const [preview, peek] = useState("");
  const pins = usePins();
  const find = (slug: string) => projects.find((p) => p.slug === slug);
  const selected = direct ? projects[0] : find(filter);
  const buckets = overviewRows(rows, selected?.slug);
  const previewProject =
    selected ?? find(preview) ?? projects.find((p) => pins.has(p.slug)) ?? find(rows.find((r) => !!r.slug)?.slug ?? "") ?? projects[0];
  const shade = (slug: string) => {
    const p = find(slug);
    return p ? projectColor(p) : "var(--foreground)";
  };
  const view = leadProgress(previewProject, now);
  const history = recording && (!selected || selected.slug === recording.project) ? recording : undefined;

  const choose = (slug: string) => {
    peek("");
    setFilter(slug === filter ? "" : slug);
  };
  const render = (r: Update) => {
    const p = find(r.slug),
      color = shade(r.slug);
    const run = r.run;
    return (
      <Btn
        key={r.key}
        type="button"
        data-brief-event={r.kind}
        aria-pressed={focus === r.key}
        title={r.detail}
        onClick={() => show(r)}
        className="grid w-full min-w-0 grid-cols-1 gap-1 rounded-md border border-transparent bg-muted/35 px-2.5 py-2 text-left hover:bg-muted aria-pressed:border-ring"
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          <span className="min-w-0 flex-1 truncate text-xs font-medium" style={{ color }}>
            {name(r.slug)}
          </span>
          {r.pr ? (
            <strong>#{r.pr.number}</strong>
          ) : run ? (
            <strong>{run.percent}</strong>
          ) : r.kind === "blocked" ? (
            <span className="text-[10px] text-(--warning-text)">Blocked</span>
          ) : null}
          {r.at > 0 && <span className="shrink-0 text-[10px] text-muted-foreground">{age(r.at, now)} ago</span>}
          <ChevronRight size={12} className="text-muted-foreground" />
        </span>
        {run ? (
          <>
            <span className="text-xs">
              {run.label} · {run.counts}
            </span>
            <span className="flex h-1.5 overflow-hidden rounded bg-muted">
              <span style={{ width: (100 * run.done) / run.total + "%", background: color }} />
            </span>
          </>
        ) : p && r.pr ? (
          <span className="mt-1 flex gap-1">
            {gates(p, r.pr, now).map((g) => (
              <span
                className="flex min-w-0 flex-1 flex-col gap-1 text-center text-[10px]"
                key={g.name}
                title={g.name + " · " + g.state}
                aria-label={g.name + " · " + g.state}
              >
                <span
                  className="h-1 rounded-full"
                  style={{
                    background:
                      g.tone === "ok"
                        ? "var(--success)"
                        : g.tone === "warn"
                          ? "var(--warning-text)"
                          : g.state === "Unknown"
                            ? "repeating-linear-gradient(115deg,var(--border) 0 3px,transparent 3px 5px)"
                            : "var(--muted-foreground)",
                  }}
                />
                {g.name}
              </span>
            ))}
          </span>
        ) : (
          <span className="line-clamp-2 text-xs leading-4 [overflow-wrap:anywhere]">{r.detail}</span>
        )}
      </Btn>
    );
  };
  return (
    <div data-studio-overview="" className="grid min-w-0 grid-cols-1 content-start gap-2.5">
      <div className="grid min-w-0 grid-cols-1 gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold">
          {selected ? "Project focus" : "Project progress"}
          {!selected && <span className="font-normal text-muted-foreground">{projects.length} leads</span>}
          {selected && !direct && (
            <Btn
              type="button"
              data-all-projects=""
              className="ml-auto flex items-center gap-1 text-muted-foreground"
              onClick={() => choose(selected.slug)}
            >
              All projects
              <X size={13} />
            </Btn>
          )}
        </div>
        {!direct && (
          <div
            className="flex min-w-0 gap-0.5 overflow-x-auto px-0.5 py-1"
            data-progress-map=""
            onMouseLeave={() => peek("")}
            onBlur={() => peek("")}
          >
            {[...projects]
              .sort((a, b) => Number(pins.has(b.slug)) - Number(pins.has(a.slug)))
              .map((p) => {
                const meter = leadProgress(p, now),
                  color = projectColor(p);
                return (
                  <Btn
                    key={p.slug}
                    type="button"
                    className="flex h-12 min-w-2 flex-1 items-end overflow-hidden rounded-[3px] border border-transparent p-0 hover:brightness-125"
                    style={{
                      backgroundColor: tinted(color, 13),
                      borderColor: previewProject === p ? color : undefined,
                      opacity: selected && selected !== p && previewProject !== p ? 0.55 : 1,
                    }}
                    aria-label={name(p.slug) + " · " + meter.title}
                    aria-pressed={selected === p}
                    title={name(p.slug) + " · " + meter.title}
                    data-progress-project={p.slug}
                    onClick={() => choose(p.slug)}
                    onFocus={() => peek(p.slug)}
                    onMouseEnter={() => peek(p.slug)}
                  >
                    <span
                      className="block w-full rounded-sm"
                      style={{
                        background:
                          meter.ratio == null
                            ? "repeating-linear-gradient(135deg," + tinted(color, 36) + " 0 2px,transparent 2px 5px)"
                            : color,
                        height: meter.ratio == null ? "100%" : 100 * meter.ratio + "%",
                        opacity: meter.kind === "last" ? 0.8 : 1,
                      }}
                    />
                  </Btn>
                );
              })}
          </div>
        )}
        <div className="flex min-w-0 items-center gap-1.5">
          <Btn
            type="button"
            className="min-w-0 flex-1 truncate text-left text-xs font-semibold"
            style={{ color: projectColor(previewProject) }}
            title={name(previewProject.slug)}
            onClick={() => onProject?.(previewProject.slug)}
          >
            {name(previewProject.slug)}
          </Btn>
          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums" title={view.title}>
            {view.ratio != null ? (view.kind === "last" ? "Last plan" : view.title.split(" · ")[0]) + " · " : ""}
            {view.value}
          </span>
        </div>
        {selected ? (
          <>
            <ProjectTrail key={selected.slug} project={selected} now={now} />
            <div className="flex flex-wrap gap-1.5">
              <Btn className={actionClass} onClick={() => onProject?.(selected.slug)} type="button">
                Summary <ArrowUpRight size={12} />
              </Btn>
              {onChat && !selected.heldAt && leadChatView(selected.lead).kind === "thread" && (
                <Btn className={actionClass} type="button" onClick={() => onChat(selected.slug)}>
                  <MessageCircle size={12} /> Lead
                </Btn>
              )}
              <Btn type="button" aria-pressed={pins.has(selected.slug)} className={actionClass} onClick={() => pins.toggle(selected.slug)}>
                <Pin size={12} />
                {pins.has(selected.slug) ? "Unpin" : "Pin"}
              </Btn>
              <Btn type="button" className={actionClass} onClick={() => scope(selected.slug)}>
                Compare
              </Btn>
              <Btn type="button" className={actionClass} onClick={() => tickets(selected.slug)}>
                Linear
              </Btn>
              <Draft
                threadId={threadId}
                text={
                  "For " +
                  selected.slug +
                  ", summarize the last verified result, what is blocked, and the next step. Do not start new work."
                }
              >
                Draft check-in
              </Draft>
            </div>
          </>
        ) : (
          <p className="text-[11px] text-muted-foreground">Select a bar to focus on one project.</p>
        )}
      </div>
      {[1, 2, 0, 3, 4, 5, 6].map((id) =>
        id === 2 ? (
          <Section key={id} id={id} rows={buckets[id]}>
            <div className="grid min-w-0 grid-cols-1 gap-1">
              {buckets[id].map(render)}
              {!buckets[id].length && <p className="text-xs text-muted-foreground">No live run reported</p>}
              {history && (
                <Btn
                  data-overview-replay=""
                  type="button"
                  className="mt-1 flex w-full items-center justify-start gap-2 rounded-lg border px-2 py-2 text-left"
                  onClick={replay}
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
                    <Play size={13} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium">{history.name}</span>
                    <span className="block text-[11px] text-muted-foreground">Recorded · {history.total} tests · Replay</span>
                  </span>
                  <svg viewBox="0 -2 100 44" style={{ width: 70, height: 31, color: "var(--success)" }} aria-hidden="true">
                    <path d={runPath(history.frames, history.total) + "V40H0Z"} fill="currentColor" opacity=".12" />
                    <path d={runPath(history.frames, history.total)} stroke="currentColor" fill="none" strokeWidth="2.5" />
                  </svg>
                </Btn>
              )}
            </div>
          </Section>
        ) : buckets[id].length ? (
          <EventSection key={id} id={id} rows={buckets[id]} render={render} />
        ) : null,
      )}
    </div>
  );
}
