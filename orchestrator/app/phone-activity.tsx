import { Activity, ChevronDown, ChevronRight, CircleAlert, Clock3 } from "lucide-react";
import type { ReactNode } from "react";
import { category, sections } from "./studio.ts";
import type { Update } from "./visual-updates.ts";
import { VisualButton as Button } from "./ui/visual-button.tsx";
import { UsageShortcut } from "./provider-credit.tsx";

export function PhoneActivity({
  rows,
  name,
  leads,
  showLeads,
  showGroup,
  toggle,
  collapsed,
}: {
  rows: Update[];
  name: (slug: string) => string;
  leads: number;
  showLeads: () => void;
  showGroup: (group: number) => void;
  toggle: ReactNode;
  collapsed: boolean;
}) {
  const running = rows.filter(({ run }) => run && (run.runner ? run.runner.phase === "running" : run.done < run.total));
  const first = running[0];
  const run = first?.run;
  return (
    <div data-phone-activity="">
      <div className="flex items-center gap-0.5 px-1">
        {leads > 0 && (
          <Button
            type="button"
            data-lead-toggle=""
            aria-label={"Project leads · " + leads}
            className="inline-flex h-11 items-center gap-1 px-2 text-sm font-medium"
            onClick={showLeads}
          >
            Leads <span className="text-muted-foreground">{leads}</span>
            <ChevronDown size={14} />
          </Button>
        )}
        {[CircleAlert, Clock3].map((Icon, index) => {
          const count = rows.filter((row) => category(row) === index).length;
          return (
            count > 0 && (
              <Button
                key={index}
                type="button"
                data-update-filter={index}
                aria-label={sections[index] + " · " + count}
                className={
                  "inline-flex min-h-11 min-w-11 items-center gap-1 px-1 tabular-nums " +
                  (index === 0 ? "text-(--warning-text)" : "text-muted-foreground")
                }
                onClick={() => showGroup(index)}
              >
                <Icon className="size-4" />
                {count}
              </Button>
            )
          );
        })}
        <div className="ml-auto flex shrink-0 items-center">
          <UsageShortcut inline rail />
          {toggle}
        </div>
      </div>
      {!collapsed && run && (
        <Button
          type="button"
          data-live-run=""
          aria-label={"Runs · " + running.length + " · " + name(first.slug) + " " + run.percent}
          className="flex min-h-10 w-full items-center gap-2 px-3 text-left tabular-nums"
          onClick={() => showGroup(2)}
        >
          <Activity className="size-4 shrink-0 text-(--success)" />
          <span className="max-w-[39%] truncate font-medium">{name(first.slug)}</span>
          {running.length > 1 && <span className="shrink-0 text-muted-foreground">+{running.length - 1}</span>}
          <span className="h-1.5 min-w-6 flex-1 overflow-hidden rounded-full bg-muted">
            <span className="block h-full rounded-full bg-(--success)" style={{ width: (100 * run.done) / run.total + "%" }} />
          </span>
          <span>{run.percent}</span>
          <ChevronRight size={14} className="text-muted-foreground" />
        </Button>
      )}
    </div>
  );
}

export function PhoneFilter({ rows, group, choose }: { rows: Update[]; group: number; choose: (i: number) => void }) {
  return (
    <select
      aria-label="Filter activity"
      className="w-full min-w-0 rounded-lg border bg-background px-3 text-base min-h-11"
      value={group}
      onChange={(e) => choose(Number(e.target.value))}
    >
      <option value={-1}>All updates · {rows.length}</option>
      {sections.map((label, i) => {
        const n = rows.filter((r) => category(r) === i).length;
        return n || i === group || i === 1 || i === 2 ? (
          <option key={label} value={i}>
            {label} · {n}
          </option>
        ) : null;
      })}
    </select>
  );
}
