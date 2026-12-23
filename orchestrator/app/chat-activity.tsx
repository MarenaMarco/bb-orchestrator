import { RunnerDetail } from "./runner-detail.tsx";
import { useMinute } from "./status-bar.tsx";
import { Button } from "./ui/button.tsx";
import { useState, type ReactNode } from "react";
import { ChevronRight, PanelRight, X } from "lucide-react";
import { rpcContract, type Projects } from "../contract.ts";
import { useDetailQuery } from "./detail-query.ts";
import { projectDisplayName, useIdentity } from "./identity.ts";
import { proposal, updates, type Update } from "./visual-updates.ts";
import { ScopeEditor } from "./scope-proposal.tsx";

export type ChatProjects = { projects?: Projects; onProject?: (slug: string) => void };

function Tickets({ slug }: { slug: string }) {
  const q = useDetailQuery({ contract: rpcContract, method: "pathways", input: { slug } });
  if (!q.data) return <p>{q.error ? "Tickets unavailable" : "Reading tickets…"}</p>;
  const map = q.data.map;
  if (!map || map.source !== "linear") return <p>No Linear project connected.</p>;
  const tickets = map.tickets.filter(t => t.displayState !== "done");
  return tickets.length ? <ul className="grid gap-2">
    {tickets.map(t => <li key={t.identifier} className="min-w-0 [overflow-wrap:anywhere]">
      <span className="text-muted-foreground">{t.identifier} · {t.state.name}</span>
      <div>{t.title}</div>
    </li>)}
  </ul> : <p>No open tickets.</p>;
}

// A manual comparison drafts a request. No sample or cost is presented as a result.
function Compare({ slug, threadId }: { slug: string; threadId: string }) {
  const [options, setOptions] = useState("Baseline|Candidate");
  const p = proposal({ project: slug, options, cases: "100" });
  return <div className="grid gap-1">
    <label>Options, separated by |
      <input className="mt-1 w-full rounded-md border bg-background p-2" value={options} maxLength={200} onChange={e => setOptions(e.target.value)} />
    </label>
    {p ? <ScopeEditor key={options} proposal={p} threadId={threadId} /> : <p>Enter two to four short option names.</p>}
  </div>;
}

export function ChatActivity({ projects = [], onProject, children, width, threadId }: ChatProjects & { children: ReactNode; width: number; threadId: string }) {
  const { projectNames } = useIdentity();
  const [open, setOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [dismissed, setDismissed] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState("");
  const [scope, setScope] = useState(false);
  const [tickets, setTickets] = useState(false);
  const now = useMinute();
  const all = updates(projects, now);
  const visible = all.filter(row => !dismissed.has(row.key));
  const active = projects.filter(p => p.lead && p.archivedAt == null);
  const names = new Map(active.map(p => [p.slug, projectDisplayName(p, projectNames)]));
  const project = names.has(selected) ? selected : active[0]?.slug;
  const wide = width >= 760;
  const name = (slug: string) => names.get(slug) ?? slug;
  const card = (u: Update) => (
    <div key={u.key} data-chat-update={u.label} className="flex min-w-0 flex-1 items-start gap-1 rounded-lg border bg-card text-card-foreground">
      <Button type="button" variant="ghost" size="xs" className="grid h-auto min-w-0 flex-1 grid-cols-1 justify-start gap-1 rounded-md px-2.5 py-2 text-left hover:bg-muted/60" onClick={() => onProject?.(u.slug)}>
        <span className="flex min-w-0 items-baseline gap-2">
          <strong className={u.priority < 2 ? "shrink-0 text-(--warning-text)" : "shrink-0 text-primary"}>{u.label}</strong>
          <span className="truncate text-muted-foreground">{name(u.slug)}</span>
        </span>
        <span className="truncate" title={u.detail}>{u.detail}</span>
      </Button>
      <Button type="button" variant="ghost" size="xs" aria-label={"Hide " + u.label + " for " + name(u.slug)} className="rounded-md p-2 text-muted-foreground hover:bg-muted"
        onClick={() => setDismissed(prev => new Set(prev).add(u.key))}><X size={14} /></Button>
    </div>
  );

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1">
      <div className="isolate flex min-h-0 min-w-0 flex-1 flex-col">
        {active.length > 0 ? <div className="shrink-0 border-b px-3 py-1.5 text-xs" data-chat-updates="">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <Button type="button" variant="ghost" size="xs" className="flex items-center gap-1.5 py-1 font-medium" aria-expanded={open} onClick={() => setOpen(!open)}>
              <PanelRight size={14} /> Activity · {visible.length}
            </Button>
            {dismissed.size ? <Button type="button" variant="ghost" size="xs" onClick={() => setDismissed(new Set())}>Restore</Button> : null}
            {visible.length && !open ? <Button type="button" variant="ghost" size="xs" className="ml-auto text-muted-foreground" onClick={() => setHidden(!hidden)}>{hidden ? "Show updates" : "Hide updates"}</Button> : null}
          </div>
          {!hidden && !open && visible.length ? <div className="mt-1 flex min-w-0 gap-2">{visible.slice(0, width < 640 ? 1 : 2).map(card)}</div> : null}
        </div> : null}
        {children}
      </div>
      {open && active.length ? (
        <aside aria-label="Project activity" data-chat-rail="" className={"flex min-h-0 flex-col border-l bg-background text-xs " +
          (wide ? "w-80 shrink-0" : "absolute inset-0 z-20")}>
          <div className="flex items-center justify-between border-b px-3 py-2">
            <strong>Activity</strong>
            <Button type="button" variant="ghost" size="xs" className="rounded-md p-2 hover:bg-muted" aria-label="Close activity" onClick={() => setOpen(false)}><X size={16} /></Button>
          </div>
          <div className="grid grid-cols-1 min-w-0 content-start gap-2 overflow-y-auto p-3">
            {project ? <>
              <select aria-label="Project" className="w-full min-w-0 rounded border bg-background p-2" value={project}
                onChange={e => setSelected(e.target.value)}>
                {active.map(p => <option key={p.slug} value={p.slug}>{name(p.slug)}</option>)}
              </select>
              <RunnerDetail project={active.find(p => p.slug === project)} now={now} />
              <Button type="button" variant="ghost" size="xs" className="flex items-center gap-1 py-1" onClick={() => onProject?.(project)}>Project summary <ChevronRight size={14} /></Button>
              <Button type="button" variant="ghost" size="xs" className="h-auto justify-start rounded-md border p-2 text-left" aria-expanded={scope} onClick={() => setScope(!scope)}>Compare experiments {scope ? "−" : "+"}</Button>
              {scope ? <Compare key={project} slug={project} threadId={threadId} /> : null}
              <Button type="button" variant="ghost" size="xs" className="h-auto justify-start rounded-md border p-2 text-left" aria-expanded={tickets} onClick={() => setTickets(!tickets)}>Linear tickets {tickets ? "−" : "+"}</Button>
              {tickets ? <Tickets key={project} slug={project} /> : null}
            </> : null}
            <div className="mt-1 border-t pt-3 font-medium">All projects · {visible.length}</div>
            {visible.map(card)}
            {!visible.length ? <span className="text-muted-foreground">No current updates.</span> : null}
            {dismissed.size ? <Button type="button" variant="ghost" size="xs" onClick={() => setDismissed(new Set())}>Restore hidden updates</Button> : null}
          </div>
        </aside>
      ) : null}
    </div>
  );
}
