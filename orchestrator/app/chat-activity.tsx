import { ReplySuggestions } from "./reply-suggestions.tsx";
import { useCoarsePhone } from "./phone.ts";
import { PhoneActivity, PhoneFilter } from "./phone-activity.tsx";
import { StudioOverview, activityIcons } from "./studio-overview.tsx";
import { category, sections } from "./studio.ts";
import { constrain } from "./panel-size.ts";
import { Divider, usePanelSize, SizedSection } from "./panel-resize.tsx";
import { projectColor } from "./project-pill.tsx";
import { PoolErrors, UsageShortcut } from "./provider-credit.tsx";
import type { OwnerItem } from "./owner-queue.ts";
import { VisualButton } from "./ui/visual-button.tsx";
import { Guide, RecordedRun, previewSession } from "./visual-session.tsx";
import { useMinute } from "./status-bar.tsx";
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, PanelRight, X, FlaskConical, ChevronDown, EyeOff } from "lucide-react";
import { rpcContract, type Projects } from "../contract.ts";
import { useDetailQuery } from "./detail-query.ts";
import { projectDisplayName, useIdentity } from "./identity.ts";
import { proposal, updates, planRow, projectMatcher, type Update } from "./visual-updates.ts";
import { ScopeEditor } from "./scope-proposal.tsx";
import { ActivityFeed } from "./activity-feed.tsx";
import { LiveContext, LiveCard, Draft, actionClass } from "./chat-widgets.tsx";
import { useDisplay, useRecentChat, fingerprint } from "./chat-state.ts";

export type ChatProjects = {
  projects?: Projects;
  items?: OwnerItem[];
  onProject?: (slug: string) => void;
  onChat?: (slug: string) => void;
  onDecision?: (id: string) => void;
};
export function Tickets({ slug }: { slug: string }) {
  const q = useDetailQuery({ contract: rpcContract, method: "pathways", input: { slug } });
  if (!q.data) return <p>{q.error ? "Tickets unavailable" : "Reading tickets…"}</p>;
  const map = q.data.map;
  if (!map || map.source !== "linear") return <p>No Linear project connected.</p>;
  const tickets = map.tickets.filter((t) => t.displayState !== "done");
  return tickets.length ? (
    <ul className="grid gap-2">
      {tickets.map((t) => (
        <li key={t.identifier} className="min-w-0 [overflow-wrap:anywhere]">
          <span className="text-muted-foreground">
            {t.identifier} · {t.state.name}
          </span>
          <div>{t.title}</div>
        </li>
      ))}
    </ul>
  ) : (
    <p>No open tickets.</p>
  );
}

function Compare({ slug, threadId }: { slug: string; threadId: string }) {
  const [options, setOptions] = useState(["Baseline", "Candidate"]);
  const p = proposal({ project: slug, options: options.join("|"), cases: "100" });
  return (
    <div className="grid min-w-0 grid-cols-1 gap-2">
      <Draft
        threadId={threadId}
        text={
          "Propose two or three concrete experiments for " +
          slug +
          " with a control, cost, sample size and acceptance criteria. Include an editable scope. Do not start any work."
        }
      >
        Draft a request for a proposal
      </Draft>
      <span className="text-muted-foreground">Or sketch a comparison here. These are editable placeholders.</span>
      {options.map((value, i) => (
        <label key={i} className="flex items-center gap-1.5">
          {String.fromCharCode(65 + i)}
          <input
            aria-label={"Option " + (i + 1)}
            className="min-w-0 flex-1 rounded-md border bg-background p-1.5"
            value={value}
            maxLength={48}
            onChange={(e) => setOptions(options.map((v, j) => (j === i ? e.target.value : v)))}
          />
          {options.length > 2 && (
            <VisualButton
              type="button"
              aria-label={"Remove option " + (i + 1)}
              onClick={() => setOptions(options.filter((_, j) => j !== i))}
            >
              <X size={13} />
            </VisualButton>
          )}
        </label>
      ))}
      {options.length < 4 && (
        <VisualButton type="button" className={actionClass} onClick={() => setOptions([...options, ""])}>
          + Add option
        </VisualButton>
      )}
      {p && options.every((v) => !v.includes("|")) ? (
        <ScopeEditor proposal={p} threadId={threadId} />
      ) : (
        <p>Use two to four different short labels.</p>
      )}
    </div>
  );
}

export function ChatActivity({
  projects = [],
  items = [],
  onProject,
  onChat,
  onDecision,
  children,
  width,
  threadId,
  directory,
  voice,
  direct = false,
}: ChatProjects & {
  children: ReactNode;
  width: number;
  threadId: string;
  direct?: boolean;
  directory?: (close: () => void) => ReactNode;
  voice?: ReactNode;
}) {
  const { projectNames } = useIdentity();
  const root = useRef<HTMLDivElement>(null);
  const railList = useRef<HTMLDivElement>(null);
  const phone = useCoarsePhone();
  const wide = !phone && width >= 835;
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [leads, setLeads] = useState(false);
  const directoryOpen = phone && leads && !!directory;
  const closeButton = useRef<HTMLButtonElement>(null);
  // A phone sheet must never overwrite the desktop sidebar preference.
  const [rail, setRail] = useState<"open" | "closed" | "auto">(() => {
    try {
      if (sessionStorage.getItem("bb:studio:rail") === "closed") return "closed";
    } catch {}
    return "auto";
  });
  const [overview, setOverview] = useState(true);
  const open = phone ? phoneOpen : rail === "open" || (rail === "auto" && width >= 960);
  function setOpen(next: boolean) {
    setLeads(false);
    if (phone) {
      setPhoneOpen(next);
      return;
    }
    setRail(next ? "open" : "closed");
    try {
      sessionStorage.setItem("bb:studio:rail", next ? "open" : "closed");
    } catch {
      /* window only */
    }
  }
  useLayoutEffect(() => {
    if (!phone) {
      setPhoneOpen(false);
      setLeads(false);
      return;
    }
    if (!open) return;
    const previous = document.activeElement;
    closeButton.current?.focus({ preventScroll: true });
    return () => {
      if (previous instanceof HTMLButtonElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [phone, open]);
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState("");
  const [focus, setFocus] = useState("");
  const [group, setGroup] = useState(-1);
  const [scope, setScope] = useState(false);

  const [tools, setTools] = useState(false);
  const [tickets, setTickets] = useState(false);
  const display = useDisplay(threadId);
  const { lines, pending, reply } = useRecentChat(threadId, direct ? (projects[0]?.slug ?? "") : "", projects);
  const now = useMinute();
  const active = useMemo(() => projects.filter((p) => p.lead && p.archivedAt == null), [projects]);
  const tags = useMemo(() => {
    const map = new Map<string, string[]>();
    const tagsFor = projectMatcher(active.map((p) => ({ ...p, name: projectDisplayName(p, projectNames) })));
    for (const l of lines)
      if (l.role === "assistant") {
        const slugs = tagsFor(l.text);
        if (slugs.length) map.set(l.id, slugs);
      }
    return map;
  }, [lines, active, projectNames]);
  const rows = useMemo(() => {
    const relevant = items.filter((i) => !direct || i.project === active[0]?.slug);
    const cards = relevant.flatMap((i) => (i.kind === "card" ? [i.card] : []));
    const base = updates(active, now, cards);
    for (const i of relevant) {
      if (base.some((r) => r.kind === "decision" && r.ref === i.id)) continue;
      if (i.project && projects.some((p) => p.slug === i.project && p.archivedAt != null)) continue;
      if (i.kind === "card" && i.card.deferred) continue;
      const review = i.kind === "review";
      const card = i.kind === "card" ? i.card : undefined;
      base.push({
        slug: i.project ?? "",
        kind: review ? "review" : "decision",
        label: review ? "Review" : i.kind === "action" ? "Action" : "Needs you",
        detail: i.title,
        priority: review ? 5 : 0,
        at: i.at,
        key: JSON.stringify([i.id, card?.rev ?? i.at]),
        ref: i.id,
        card,
      });
    }
    const extra = pending.filter(
      (r) => !base.some((x) => x.kind === "request" && x.slug === r.slug && x.detail === r.detail && Math.abs(x.at - r.at) < 60000),
    );
    const combined = [...base, ...extra].sort((a, b) => a.priority - b.priority || b.at - a.at);
    const plan = direct && active[0] && planRow(active[0]);
    if (plan && !combined.length) combined.push(plan);
    return combined;
  }, [active, now, items, pending, direct, projects]);
  const visible = rows.filter((row) => !display.muted.includes(fingerprint(row.key)));
  const scoped = overview && group === -1 && filter && active.some((p) => p.slug === filter);
  const matches = visible.filter((r) => (scoped ? r.slug === filter : group === -1 || category(r) === group));
  const current = matches.find((r) => r.key === focus) ?? matches[0];
  const colors = new Map(active.map((p) => [p.slug, projectColor(p)]));
  const name = (slug: string) => (slug ? projectDisplayName(active.find((p) => p.slug === slug) ?? slug, projectNames) : "Chief of Staff");
  const project = active.find((p) => p.slug === selected) ?? active.find((p) => p.slug === current?.slug) ?? active[0];
  const railWidth = usePanelSize("activity");
  const maxRail = Math.max(266, Math.min(680, width - 480));
  const showTools = (!phone && group === -1) || tools || scope || tickets;
  // Keep the selected item visible without scrolling the conversation or the entire page.
  useLayoutEffect(() => {
    const list = railList.current;
    if (list) list.scrollTop = 0;
  }, [group, overview]);
  useLayoutEffect(() => {
    const list = railList.current;
    const row = list?.querySelector<HTMLElement>('[data-inbox-row][aria-pressed="true"]');
    if (phone || !list || !row || scope || tickets) return;
    const rect = row.getBoundingClientRect();
    const view = list.getBoundingClientRect();
    if (rect.top < view.top) list.scrollTop += rect.top - view.top;
    else if (rect.bottom > view.bottom) list.scrollTop += rect.bottom - view.bottom;
  }, [current?.key, open, group]);
  function selectUpdate(key: string) {
    setFocus(key);
    if (!scope && !tickets) setSelected("");
  }
  const showScope = (slug: string, linear = false) => {
    setOverview(false);
    setOpen(true);
    if (railList.current) railList.current.scrollTop = 0;
    setSelected(slug);
    setScope(!linear);
    setTickets(linear);
  };
  function choose(index: number) {
    setTools(false);
    setGroup(index);
    setFocus("");
    setSelected("");
    setScope(false);
    setTickets(false);
    if (!phone) display.collapse(false);
    if (index === -1 && !phone) setOverview(true);
    else {
      setOverview(false);
      if (wide) setOpen(true);
    }
  }
  const showActivity = (index: number) => {
    choose(index);
    setOpen(true);
  };
  const showOverview = () => {
    setOverview(true);
    setGroup(-1);
    setFocus("");
    setOpen(true);
  };
  const inspect = (row: Update) => {
    setGroup(-1);
    setFocus(!phone && row.key === focus ? "" : row.key);
    if (!phone) display.collapse(false);
    if (!wide) setOpen(false);
  };
  const playHistory = () => {
    setGroup(2);
    setFocus("replay");
    display.collapse(false);
    if (!wide) setOpen(false);
  };
  const archive = previewSession()?.recording;
  const recording = archive && active.some((p) => p.slug === archive.project) ? archive : undefined;
  const replay = group === 2 && recording && !current;
  const showArchive = recording && (focus === "replay" || replay);
  const waiting = visible.filter((r) => r.kind === "request");
  const pinned = waiting[0];
  const activityLabel = !phone && (open ? !overview : group !== -1);
  const toggleLabel = open ? "Close right panel" : activityLabel ? "Open activity panel" : "Open project overview";
  const toggle = (
    <VisualButton
      type="button"
      data-toggle-activity=""
      title={toggleLabel}
      aria-label={toggleLabel}
      className={
        "inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 font-medium hover:bg-muted aria-expanded:bg-muted " +
        (phone ? "min-h-11 text-sm" : "min-h-8 border")
      }
      aria-expanded={open}
      onClick={() => {
        if (open) setOpen(false);
        else if (phone) showOverview();
        else {
          setOpen(true);
          if (group === -1) setOverview(true);
        }
      }}
    >
      <span>{activityLabel ? "Activity" : "Overview"}</span>
      <PanelRight className="size-4" />
    </VisualButton>
  );
  return (
    <LiveContext.Provider
      value={{ projects: active, now, rows, threadId, direct, onProject, onChat, onDecision, onScope: showScope, tags }}
    >
      <div
        className="relative flex min-h-0 min-w-0 flex-1"
        ref={root}
        data-visual-chat={threadId}
        data-guide-role={direct ? "lead" : "cos"}
      >
        <div inert={phone && open && !!active.length} className="isolate flex min-h-0 min-w-0 flex-1 flex-col">
          {!!active.length && (
            <div className={phone ? "shrink-0 border-b text-xs" : "shrink-0 border-b px-2 py-1.5 text-xs"} data-chat-updates="">
              {phone ? (
                <PhoneActivity
                  rows={visible}
                  name={name}
                  leads={directory ? active.length : 0}
                  toggle={toggle}
                  collapsed={display.collapsed || direct || focus === current?.key}
                  showLeads={() => {
                    setPhoneOpen(true);
                    setLeads(true);
                  }}
                  showGroup={showActivity}
                />
              ) : (
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-0.5 gap-y-1">
                    {sections.map((label, i) => {
                      const Icon = activityIcons[i];
                      const count = visible.filter((r) => category(r) === i).length;
                      if (!count && i !== group && i !== 1 && i !== 2) return null;
                      return (
                        <VisualButton
                          type="button"
                          key={label}
                          aria-pressed={group === i}
                          data-update-filter={i}
                          onClick={() => choose(i === group ? -1 : i)}
                          className={
                            "inline-flex items-center gap-1 rounded-md px-1 py-1 hover:bg-muted aria-pressed:bg-muted " +
                            (i === 0 ? "text-(--warning-text)" : "text-muted-foreground")
                          }
                        >
                          {(i === 0 || i === 2 || i === 1) && <Icon size={13} />}
                          {label} <span className={"rounded px-1 tabular-nums " + (count ? "bg-muted" : "opacity-70")}>{count}</span>
                        </VisualButton>
                      );
                    })}
                    <div className="ml-auto flex items-center gap-1 text-muted-foreground">
                      {display.muted.length > 0 && (
                        <VisualButton type="button" onClick={display.restore}>
                          Restore
                        </VisualButton>
                      )}
                      {voice}
                      {width < 670 && <UsageShortcut inline />}
                      <Guide
                        compact={width - (open && wide ? constrain(railWidth.value ?? 350, 260, maxRail) : 0) < 1020}
                        threadId={threadId}
                        role={direct ? "lead" : "cos"}
                      />
                      {(visible.length > 0 || group !== -1) && (
                        <VisualButton
                          type="button"
                          className="flex items-center gap-1"
                          onClick={() => display.collapse(!display.collapsed)}
                          aria-label={display.collapsed ? "Show updates" : "Hide updates"}
                        >
                          {display.collapsed ? (
                            <>
                              <ChevronDown size={13} />
                              Show
                            </>
                          ) : (
                            <>
                              <EyeOff size={13} />
                              Hide
                            </>
                          )}
                        </VisualButton>
                      )}
                    </div>
                  </div>
                  {toggle}
                </div>
              )}
              {phone && current && focus === current.key && (
                <div className="max-h-[36dvh] overflow-y-auto overscroll-contain px-2 pb-1" data-phone-detail="">
                  <div className="sticky top-0 z-10 flex items-center justify-between bg-background">
                    <VisualButton type="button" className="min-h-11 px-2" onClick={() => showActivity(group)}>
                      {sections[group] ?? "All updates"}
                    </VisualButton>
                    <VisualButton type="button" className="inline-flex min-h-10 items-center gap-1 px-2" onClick={() => setFocus("")}>
                      Back to chat <ChevronDown size={14} />
                    </VisualButton>
                  </div>
                  <LiveCard
                    key={current.key}
                    row={current}
                    hide={() => {
                      display.hide(current.key);
                      setFocus("");
                    }}
                  />
                </div>
              )}
              {!phone && pinned && group !== 1 && !display.collapsed && (
                <VisualButton
                  type="button"
                  data-pending-banner=""
                  title={pinned.detail}
                  className="mx-auto mt-1 flex w-full max-w-[736px] items-center gap-2 rounded-md bg-muted/50 px-2 py-1.5 text-left text-xs"
                  onClick={() => choose(1)}
                >
                  <strong className="shrink-0">Awaiting reply · {waiting.length}</strong>
                  <span className="min-w-0 flex-1 truncate">
                    {name(pinned.slug)} · {pinned.detail}
                  </span>
                  <ChevronRight size={12} />
                </VisualButton>
              )}
              {!phone && !display.collapsed && group === -1 && focus === current?.key && current && !direct && (
                <div className="mx-auto flex max-w-[736px] justify-end">
                  <VisualButton type="button" className="flex gap-1 py-1 text-muted-foreground" onClick={() => setFocus("")}>
                    Back to chat <X size={12} />
                  </VisualButton>
                </div>
              )}
              {!phone &&
                !display.collapsed &&
                !showArchive &&
                current &&
                (group !== -1 || (direct && current.kind !== "plan") || focus === current.key) && (
                  <ActivityFeed
                    key={threadId + ":" + group + (scoped ? filter : "")}
                    rows={matches}
                    current={current}
                    title={scoped ? "Project updates" : (sections[group] ?? "All activity")}
                    compact={group === -1}
                    select={selectUpdate}
                    hide={display.hide}
                  />
                )}
              {!display.collapsed && showArchive && (
                <div className="mx-auto mt-1 max-w-[736px] pb-1">
                  <SizedSection id="replay" label="recorded run" limit="40vh">
                    <RecordedRun
                      key={focus === "replay" ? "playing" : "rest"}
                      autoPlay={focus === "replay"}
                      data={recording}
                      close={() => choose(-1)}
                    />
                  </SizedSection>
                </div>
              )}
              {!phone && group !== -1 && !matches.length && !display.collapsed && !showArchive && (
                <VisualButton type="button" className="p-1.5 text-muted-foreground" onClick={() => choose(-1)}>
                  {group === 2
                    ? "No live run reported"
                    : group === 1
                      ? "No pending reply found in this chat or tracked requests"
                      : "No updates here"}{" "}
                  · Show all
                </VisualButton>
              )}
            </div>
          )}
          <PoolErrors root={root} />
          <ReplySuggestions key={threadId} root={root} threadId={threadId} line={reply} />
          {children}
        </div>
        {open && !!active.length && (
          <>
            {wide && <Divider size={railWidth} label="activity panel" x reverse min={260} max={maxRail} initial={350} />}
            <aside
              style={wide ? { width: constrain(railWidth.value ?? 350, 260, maxRail) } : undefined}
              aria-label="Project activity"
              data-chat-rail=""
              data-phone-panel={phone || undefined}
              onKeyDown={(e) => {
                if (phone && e.key === "Escape" && !(e.target as Element).closest("dialog, input, select, textarea")) {
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
              className={
                "flex min-h-0 flex-col overflow-hidden border-l bg-background text-xs " +
                (wide ? "w-[350px] shrink-0" : "absolute inset-0 z-20")
              }
            >
              <div className="flex shrink-0 items-center justify-between border-b px-3 py-2">
                <div className="inline-flex min-w-0 gap-1 rounded-lg bg-muted/45 p-0.5">
                  {phone && directory && (
                    <VisualButton
                      type="button"
                      data-phone-leads=""
                      className="rounded-md px-2 py-1.5 text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
                      aria-pressed={!!directoryOpen}
                      onClick={() => setLeads(true)}
                    >
                      Leads
                    </VisualButton>
                  )}
                  <VisualButton
                    type="button"
                    data-studio-home=""
                    className="rounded-md px-2 py-1.5 text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
                    aria-pressed={!directoryOpen && overview}
                    onClick={showOverview}
                  >
                    Overview
                  </VisualButton>
                  <VisualButton
                    type="button"
                    data-studio-list=""
                    aria-pressed={!directoryOpen && !overview}
                    className="rounded-md px-2 py-1.5 text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
                    onClick={() => {
                      if (phone) return showActivity(-1);
                      setOverview(false);
                      setGroup(-1);
                      setFocus("");
                    }}
                  >
                    Activity · {visible.length}
                  </VisualButton>
                </div>
                <VisualButton
                  type="button"
                  className="rounded-md p-2 hover:bg-muted"
                  ref={closeButton}
                  aria-label="Close activity"
                  onClick={() => setOpen(false)}
                >
                  <X size={15} />
                </VisualButton>
              </div>
              {directoryOpen ? (
                directory(() => setOpen(false))
              ) : (
                <div
                  ref={railList}
                  data-activity-list=""
                  tabIndex={0}
                  role="region"
                  aria-label="Activity list"
                  className="grid min-h-0 min-w-0 flex-1 grid-cols-1 content-start gap-2 overflow-y-auto overscroll-contain p-3"
                  style={{ scrollbarWidth: "thin" }}
                >
                  {phone && overview && voice}
                  {overview ? (
                    <>
                      <StudioOverview
                        projects={active}
                        rows={visible}
                        now={now}
                        name={name}
                        show={inspect}
                        filter={filter}
                        setFilter={(slug) => {
                          setFilter(slug);
                          setFocus("");
                          setGroup(-1);
                        }}
                        threadId={threadId}
                        onProject={onProject}
                        onChat={onChat}
                        direct={direct}
                        scope={showScope}
                        tickets={(slug) => showScope(slug, true)}
                        replay={playHistory}
                        recording={recording}
                        focus={focus}
                      />
                      {phone && (
                        <div className="flex items-center justify-between border-t text-muted-foreground">
                          <Guide threadId={threadId} role={direct ? "lead" : "cos"} />
                          {!direct && (
                            <VisualButton type="button" onClick={() => display.collapse(!display.collapsed)}>
                              {display.collapsed ? "Show run bar" : "Hide run bar"}
                            </VisualButton>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {phone && <PhoneFilter rows={visible} group={group} choose={choose} />}
                      {!phone && group !== -1 && (
                        <div className="flex items-center justify-between gap-1">
                          <strong>
                            {sections[group]} · {matches.length}
                          </strong>
                          <VisualButton
                            type="button"
                            className="text-muted-foreground"
                            onClick={() => {
                              setGroup(-1);
                              setFocus("");
                            }}
                          >
                            All updates
                          </VisualButton>
                        </div>
                      )}
                      {project && (phone || group !== -1) && showTools && (
                        <VisualButton
                          type="button"
                          className="py-1 text-left text-muted-foreground"
                          aria-expanded={true}
                          onClick={() => {
                            setTools(false);
                            setScope(false);
                            setTickets(false);
                          }}
                        >
                          Hide project tools
                        </VisualButton>
                      )}
                      {project && showTools && (
                        <>
                          {!direct && (
                            <select
                              aria-label="Project"
                              className="w-full min-w-0 rounded-md border bg-background p-2"
                              value={project.slug}
                              onChange={(e) => setSelected(e.target.value)}
                            >
                              {active.map((p) => (
                                <option key={p.slug} value={p.slug}>
                                  {name(p.slug)}
                                </option>
                              ))}
                            </select>
                          )}
                          <VisualButton type="button" className="flex items-center gap-1 py-1" onClick={() => onProject?.(project.slug)}>
                            Project summary <ChevronRight size={14} />
                          </VisualButton>
                          <VisualButton type="button" className={actionClass} aria-expanded={scope} onClick={() => setScope(!scope)}>
                            <FlaskConical size={13} />
                            Compare experiments {scope ? "−" : "+"}
                          </VisualButton>
                          {scope && (
                            <SizedSection id="compare" label="experiment editor" limit="52vh">
                              <Compare key={project.slug} slug={project.slug} threadId={threadId} />
                            </SizedSection>
                          )}
                          <VisualButton type="button" className={actionClass} aria-expanded={tickets} onClick={() => setTickets(!tickets)}>
                            Linear tickets {tickets ? "−" : "+"}
                          </VisualButton>
                          {tickets && (
                            <SizedSection id="tickets" label="tickets">
                              <Tickets key={project.slug} slug={project.slug} />
                            </SizedSection>
                          )}
                        </>
                      )}
                      {project && !showTools && (
                        <VisualButton
                          type="button"
                          className="flex items-center gap-1 py-1 text-muted-foreground"
                          data-phone-tools={phone || undefined}
                          aria-expanded={false}
                          onClick={() => setTools(true)}
                        >
                          Project tools <ChevronDown size={13} />
                        </VisualButton>
                      )}
                      {!phone && group === -1 && <div className="mt-1 border-t pt-2 text-muted-foreground">All updates</div>}
                      {recording && (group === 2 || group === -1) && (
                        <VisualButton
                          type="button"
                          className={actionClass}
                          onClick={() => {
                            setFocus("replay");
                            display.collapse(false);
                            if (!wide) setOpen(false);
                          }}
                        >
                          Recorded · {recording.name} · Replay
                        </VisualButton>
                      )}
                      {matches.map((r) => (
                        <VisualButton
                          type="button"
                          key={r.key}
                          data-inbox-row={r.kind}
                          aria-pressed={r.key === (phone ? focus : current?.key)}
                          className="grid min-w-0 grid-cols-1 gap-1 rounded-lg border px-2.5 py-2 text-left hover:bg-muted/60 aria-pressed:bg-muted"
                          onClick={() => {
                            setFocus(r.key);
                            setSelected(r.slug);
                            if (!phone) display.collapse(false);
                            if (!wide) setOpen(false);
                          }}
                        >
                          <div className="flex min-w-0 gap-2">
                            <b className={r.priority < 2 ? "shrink-0 text-(--warning-text)" : "shrink-0"}>{r.label}</b>
                            <span className="truncate text-muted-foreground" style={{ color: colors.get(r.slug) }}>
                              {name(r.slug)}
                            </span>
                          </div>
                          <span className="line-clamp-2 [overflow-wrap:anywhere]">{r.detail}</span>
                        </VisualButton>
                      ))}
                      {!matches.length && <span className="text-muted-foreground">No current updates.</span>}
                      {display.muted.length > 0 && (
                        <VisualButton type="button" className={actionClass} onClick={display.restore}>
                          Restore hidden updates
                        </VisualButton>
                      )}
                    </>
                  )}
                </div>
              )}
            </aside>
          </>
        )}
      </div>
    </LiveContext.Provider>
  );
}
