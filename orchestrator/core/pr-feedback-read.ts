import { isBot, PR_URL_RE } from "./open-prs.ts";

export const VERDICT_STATES = new Set(["APPROVED", "CHANGES_REQUESTED", "DISMISSED"]);

export type HeadCheckState = "pass" | "fail" | "pending" | "missing" | "unknown";

export interface FbCheck {
  name: string;
  required: boolean;
  state: HeadCheckState;
  link: string | null;
}

export interface FbInline {
  path: string;
  line: number | null;
  body: string;
  url: string | null;
}

export interface FbReview {
  id: string;
  login: string;
  watched: boolean;
  bot: boolean;
  state: string;
  /** Epoch ms; 0 when GitHub gave none. */
  at: number;
  commit: string | null;
  url: string;
  body: string;
  /** Null when they could not be read, never "none". */
  inline: FbInline[] | null;
}

export interface FbChecks {
  head: string | null;
  complete: boolean;
  required: string[];
  missing: string[];
  list: FbCheck[];
}

export interface FbRead {
  url: string;
  number: number | null;
  title: string;
  repo: string;
  state: string;
  draft: boolean;
  head: string | null;
  base: string;
  author: string | null;
  mergeState: string;
  mergeable: string;
  headCommittedAt: number | null;
  /** Null when not known. */
  requiredApprovals: number | null;
  reviews: FbReview[];
  checks: FbChecks | null;
  reviewDecision: string | null;
  threads: { open: number; links: string[] } | null;
  incomplete: string[];
}

export type FbReading = { outcome: "available"; read: FbRead } | { outcome: "unavailable"; message: string };

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const arrOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function prRefOf(url: string): { owner: string; repo: string; number: number } | null {
  if (!PR_URL_RE.test(url)) return null;
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  const number = Number(parts[3]);
  return parts.length === 4 && Number.isInteger(number) && number > 0 && parts[0] && parts[1] ? { owner: parts[0], repo: parts[1], number } : null;
}

const checkRunState = (status: string, conclusion: string | null): HeadCheckState => {
  if (status !== "completed") return status === "" ? "unknown" : "pending";
  if (conclusion === "success" || conclusion === "neutral" || conclusion === "skipped") return "pass";
  if (conclusion === null || conclusion === "") return "pending";
  if (["failure", "cancelled", "timed_out", "action_required", "startup_failure", "stale"].includes(conclusion)) return "fail";
  return "unknown";
};

const statusContextState = (state: string): HeadCheckState => {
  if (state === "success") return "pass";
  if (state === "failure" || state === "error") return "fail";
  if (state === "pending" || state === "expected") return "pending";
  return "unknown";
};

const rank: HeadCheckState[] = ["fail", "pending", "unknown", "missing", "pass"];
const worse = (a: HeadCheckState, b: HeadCheckState): HeadCheckState => (rank.indexOf(a) <= rank.indexOf(b) ? a : b);

export function parseFeedbackPr(data: unknown): { url: string; number: number | null; title: string; repo: string; state: string; draft: boolean; head: string | null; base: string; author: string | null; mergeState: string; mergeable: string; headCommittedAt: number | null } | null {
  if (!isRecord(data)) return null;
  const url = text(data.html_url);
  const state = text(data.state);
  const head = isRecord(data.head) ? text(data.head.sha) ?? null : null;
  if (url === null || !PR_URL_RE.test(url) || state === null) return null;
  const ref = prRefOf(url);
  return {
    url,
    number: num(data.number) ?? ref?.number ?? null,
    title: text(data.title) ?? "",
    repo: isRecord(data.base) && isRecord(data.base.repo) && text(data.base.repo.full_name) ? text(data.base.repo.full_name)! : ref !== null ? `${ref.owner}/${ref.repo}` : "",
    state: data.merged === true ? "MERGED" : state.toUpperCase(),
    draft: data.draft === true,
    head,
    base: isRecord(data.base) ? text(data.base.ref) ?? "" : "",
    author: isRecord(data.user) ? text(data.user.login) : null,
    mergeState: (text(data.mergeable_state) ?? "unknown").toLowerCase(),
    mergeable: data.mergeable === true ? "MERGEABLE" : data.mergeable === false ? "CONFLICTING" : "UNKNOWN",
    headCommittedAt: null,
  };
}

export function parseFeedbackReviews(data: unknown, bots: readonly string[]): { reviews: FbReview[]; complete: boolean } {
  if (!Array.isArray(data)) return { reviews: [], complete: false };
  const reviews: FbReview[] = [];
  for (const r of data) {
    if (!isRecord(r) || typeof r.id !== "number") continue;
    const user = isRecord(r.user) ? r.user : null;
    const login = user !== null ? text(user.login) : null;
    if (login === null) continue;
    const watched = bots.includes(login.toLowerCase());
    const at = typeof r.submitted_at === "string" ? Date.parse(r.submitted_at) : Number.NaN;
    reviews.push({
      id: String(r.id),
      login,
      watched,
      bot: isBot(login) || watched || user?.type === "Bot",
      state: (text(r.state) ?? "").toUpperCase(),
      at: Number.isNaN(at) ? 0 : at,
      commit: text(r.commit_id),
      url: text(r.html_url) ?? "",
      body: typeof r.body === "string" ? r.body : "",
      inline: [],
    });
  }
  return { reviews, complete: true };
}

export function parseFeedbackComments(data: unknown): { byReview: Map<string, FbInline[]>; complete: boolean } {
  const byReview = new Map<string, FbInline[]>();
  if (!Array.isArray(data)) return { byReview, complete: false };
  for (const c of data) {
    if (!isRecord(c) || typeof c.path !== "string" || c.path === "") continue;
    const review = num(c.pull_request_review_id);
    if (review === null) continue;
    const line = num(c.line) ?? num(c.original_line);
    const list = byReview.get(String(review)) ?? [];
    list.push({ path: c.path, line, body: typeof c.body === "string" ? c.body : "", url: text(c.html_url) });
    byReview.set(String(review), list);
  }
  return { byReview, complete: true };
}

export function requiredContextsOf(rules: unknown): { required: string[]; complete: boolean } {
  if (!Array.isArray(rules)) return { required: [], complete: false };
  const out = new Set<string>();
  for (const rule of rules) {
    if (!isRecord(rule) || rule.type !== "required_status_checks") continue;
    const params = isRecord(rule.parameters) ? rule.parameters : null;
    for (const entry of arrOf(params?.required_status_checks)) {
      if (isRecord(entry) && typeof entry.context === "string" && entry.context !== "") out.add(entry.context);
    }
  }
  return { required: [...out], complete: true };
}

export function mergeCheckRunPages(value: unknown): { total_count: number | null; check_runs: unknown[] } | null {
  const pages = Array.isArray(value) ? value : [value];
  if (pages.length === 0) return null;
  let total: number | null = null;
  const runs: unknown[] = [];
  for (const [i, page] of pages.entries()) {
    if (!isRecord(page) || !Array.isArray(page.check_runs)) return null;
    if (i === 0) total = num(page.total_count);
    runs.push(...page.check_runs);
  }
  return { total_count: total, check_runs: runs };
}

export function parseFeedbackChecks(sha: string, checkRuns: unknown, statuses: unknown, required: { required: string[]; complete: boolean }): FbChecks {
  const merged = mergeCheckRunPages(checkRuns);
  const runs = merged?.check_runs ?? null;
  const total = merged?.total_count ?? null;
  const statusList = isRecord(statuses) && statuses.sha === sha && Array.isArray(statuses.statuses) ? statuses.statuses : null;
  const listWhole = runs !== null && total !== null && runs.length >= total && runs.every((r) => isRecord(r) && r.head_sha === sha && text(r.name) !== null);
  const checks: FbCheck[] = [];
  const byName = new Map<string, FbCheck>();
  const add = (name: string, state: HeadCheckState, link: string | null) => {
    const fact: FbCheck = { name, required: required.required.includes(name), state, link };
    const had = byName.get(name);
    if (had !== undefined) {
      had.state = worse(had.state, state);
      had.required ||= fact.required;
      return;
    }
    byName.set(name, fact);
    checks.push(fact);
  };
  for (const run of runs ?? []) {
    if (!isRecord(run) || run.head_sha !== sha) continue;
    const name = text(run.name);
    if (name === null) continue;
    add(name, checkRunState((text(run.status) ?? "").toLowerCase(), text(run.conclusion)?.toLowerCase() ?? null), text(run.details_url) ?? text(run.html_url));
  }
  for (const st of statusList ?? []) {
    if (!isRecord(st)) continue;
    const name = text(st.context);
    if (name === null) continue;
    add(name, statusContextState((text(st.state) ?? "").toLowerCase()), text(st.target_url));
  }
  const complete = listWhole && statusList !== null && typeof statuses === "object" && num((statuses as Record<string, unknown>).total_count) === statusList.length && required.complete;
  const missing = complete ? required.required.filter((name) => !byName.has(name)) : [];
  for (const name of missing) checks.push({ name, required: true, state: "missing", link: null });
  return { head: sha, complete, required: required.required, missing, list: checks };
}

/** A failed page invalidates the whole list. */
export function flattenPages(value: unknown): unknown[] | null {
  if (!Array.isArray(value) || value.length === 0 || !value.every(Array.isArray)) return null;
  return value.flat();
}

export function parseFeedbackContext(data: unknown, head: string | null, base: string) {
  const pr = recordAt(recordAt(recordAt(data, "data"), "repository"), "pullRequest");
  if (head === null || pr?.headRefOid !== head || pr.baseRefName !== base) return null;
  const connection = recordAt(pr, "reviewThreads");
  const nodes = connection?.nodes;
  let threads: FbRead["threads"] = null;
  if (recordAt(connection, "pageInfo")?.hasNextPage === false && Array.isArray(nodes) && nodes.every((n) => isRecord(n) && typeof n.isResolved === "boolean")) {
    const open = nodes.filter((n) => !n.isResolved);
    const links = open.flatMap((n) => {
      const first = arrOf(recordAt(n, "comments")?.nodes)[0];
      return isRecord(first) && typeof first.url === "string" ? [first.url] : [];
    });
    threads = { open: open.length, links };
  }
  const commit = recordAt(arrOf(recordAt(pr, "commits")?.nodes)[0], "commit");
  const date = commit?.oid === head && typeof commit.committedDate === "string" ? Date.parse(commit.committedDate) : NaN;
  const ref = recordAt(pr, "baseRef");
  const protection = recordAt(ref, "branchProtectionRule");
  const contexts = protection?.requiresStatusChecks === false ? [] : protection?.requiredStatusCheckContexts;
  const approvals = protection?.requiresApprovingReviews === false ? 0 : num(protection?.requiredApprovingReviewCount);
  const legacy: { required: string[]; approvals: number | null } | null = ref?.branchProtectionRule === null
    ? { required: [], approvals: 0 }
    : Array.isArray(contexts) && contexts.every((c) => typeof c === "string") ? { required: contexts, approvals } : null;
  return { threads, legacy, reviewDecision: text(pr.reviewDecision), headCommittedAt: Number.isFinite(date) ? date : null };
}

function recordAt(value: unknown, key: string): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const nested = value[key];
  return isRecord(nested) ? nested : null;
}

export function assembleFeedback(o: {
  pr: NonNullable<ReturnType<typeof parseFeedbackPr>>;
  reviews: ReturnType<typeof parseFeedbackReviews>;
  comments: ReturnType<typeof parseFeedbackComments>;
  checks: FbChecks | null;
  context: ReturnType<typeof parseFeedbackContext>;
  requiredApprovals: number | null;
}): FbReading {
  const reviews = o.reviews.reviews.map((r) => ({
    ...r,
    inline: o.comments.complete ? (o.comments.byReview.get(r.id) ?? []) : null,
  }));
  const incomplete: string[] = [];
  if (!o.reviews.complete) incomplete.push("reviews");
  if (!o.comments.complete) incomplete.push("inline");
  if (!o.checks?.complete) incomplete.push("checks");
  if (!o.context?.threads) incomplete.push("threads");
  if (o.context === null) incomplete.push("head");
  return {
    outcome: "available",
    read: {
      ...o.pr,
      headCommittedAt: o.context?.headCommittedAt ?? null,
      requiredApprovals: o.requiredApprovals,
      reviewDecision: o.context?.reviewDecision ?? null,
      threads: o.context?.threads ?? null,
      reviews,
      checks: o.checks,
      incomplete,
    },
  };
}

export function closedReading(pr: NonNullable<ReturnType<typeof parseFeedbackPr>>): FbRead {
  return { ...pr, headCommittedAt: null, requiredApprovals: null, reviewDecision: null, threads: null, reviews: [], checks: null, incomplete: ["closed"] };
}

export const isRateLimitText = (s: string | undefined): boolean => /rate limit|secondary rate|abuse detection/i.test(s ?? "");
