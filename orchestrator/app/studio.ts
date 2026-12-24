import type { Update } from "./visual-updates.ts";
export const sections = ["Attention", "My requests", "Runs", "PRs", "Scoping", "Results", "Reviews", "Plan"] as const;
export const category = (r: Update) =>
  ({ decision: 0, blocked: 0, request: 1, run: 2, pr: 3, scope: 4, result: 5, review: 6, plan: 7 })[r.kind];

// Keep the event identities intact. A shared project is a grouping hint, never proof
// that one decision resolves other issues or approves another request.
export function byProject(rows: Update[]) {
  const groups = new Map<string, Update[]>();
  for (const r of rows) {
    const same = groups.get(r.slug);
    if (same) same.push(r);
    else groups.set(r.slug, [r]);
  }
  return [...groups.values()];
}
export function overviewRows(rows: Update[], slug?: string) {
  const buckets = sections.map(() => [] as Update[]);
  for (const row of rows) if (!slug || row.slug === slug) buckets[category(row)].push(row);
  return buckets;
}
export function runPath(frames: { t: number; n: number }[], total: number) {
  const end = frames.at(-1)?.t;
  if (!end || !total) return "";
  // Count observations are discrete. A sloped line would invent intermediate measurements.
  return "M0 40" + frames.map((f) => "H" + ((100 * f.t) / end).toFixed(2) + "V" + (40 * (1 - f.n / total)).toFixed(2)).join("") + "H100";
}
export function selectionCost(costs: number[] | undefined, off: number[], samples: number, quoted: number) {
  return costs && samples === quoted && costs.some((_, i) => !off.includes(i))
    ? costs.reduce((sum, c, i) => sum + (off.includes(i) ? 0 : c), 0)
    : null;
}

// A limit is a planning constraint, never permission to spend. The full proposal
// remains editable. Estimates apply only to the sample size quoted by the lead.
export function constrainDraft(draft: string | null, rawLimit: string, estimate: number | null) {
  if (!draft) return null;
  const input = rawLimit.trim();
  if (!input) return draft;
  if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(input)) return null;
  const limit = Number(input);
  return (
    draft +
    " Keep the total cost at or below $" +
    limit.toFixed(2) +
    "." +
    (estimate !== null && estimate > limit
      ? " The quoted cost exceeds this limit. Propose a smaller design."
      : " Confirm the estimate before any work.")
  );
}
