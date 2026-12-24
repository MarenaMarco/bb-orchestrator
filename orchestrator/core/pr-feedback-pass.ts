import type { Engine } from "./engine.ts";
import { createGhPause, type GhPause } from "./gh-pause.ts";
import { CLAIM_GRACE_MS, feedbackEvents, mergeEvents, noticeOf, routeOf, type FbGroup, type FbNotice, type FbRecord, type FeedbackTarget } from "./pr-feedback.ts";
import { isRateLimitText, type FbRead, type FbReading } from "./pr-feedback-read.ts";

export const FEEDBACK_MAX_PR = 6;

export const FEEDBACK_PASS_BUDGET_MS = 4 * 60_000;

export interface FeedbackIo {
  read(url: string, pass: string): Promise<FbReading>;
}

export interface FeedbackPassResult {
  targets: number;
  read: number;
  reported: number;
  held: number;
  waiting: number;
  failed: number;
  skipped: number;
  note: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

let passSeq = 0;
const newPassId = (now: number) => `p${now.toString(36)}-${(passSeq++).toString(36)}`;

export async function prFeedbackPass(
  engine: Engine,
  io: FeedbackIo,
  opts: {
    now?: () => number;
    max?: number;
    pause?: GhPause;
    log?: (m: string) => void;
    stalledMinutes?: number;
    repeatHours?: number;
    graceMs?: number;
    signal?: AbortSignal;
    attempts?: Map<string, number>;
    targets?: FeedbackTarget[];
    enabled?: () => boolean;
    deadline?: number;
  } = {},
): Promise<FeedbackPassResult> {
  const now = opts.now ?? Date.now;
  const max = Math.max(1, opts.max ?? FEEDBACK_MAX_PR);
  const log = opts.log ?? (() => {});
  const pause = opts.pause ?? createGhPause({ now, log });
  const out: FeedbackPassResult = { targets: 0, read: 0, reported: 0, held: 0, waiting: 0, failed: 0, skipped: 0, note: "" };
  const targets = opts.targets ?? engine.feedbackTargets();
  const attempts = opts.attempts ?? new Map<string, number>();
  const targetKeys = new Set(targets.map((t) => t.url.toLowerCase()));
  for (const key of attempts.keys()) if (!targetKeys.has(key)) attempts.delete(key);
  out.targets = targets.length;
  if (!targets.length) return { ...out, note: "no tracked pull requests" };
  if (pause.active()) return { ...out, note: `GitHub's limit is paused for ${pause.words() ?? "a while"}: nothing read` };

  const age = new Map<string, number>();
  for (const t of targets) age.set(t.url, Math.max(engine.prFeedbackRecord(t.url)?.updatedAt ?? 0, attempts.get(t.url.toLowerCase()) ?? 0));
  const ordered: FeedbackTarget[] = [...targets].sort((a, b) => (age.get(a.url)! - age.get(b.url)!) || a.url.localeCompare(b.url)).slice(0, max);
  const pass = newPassId(now());

  const records: { url: string; record: FbRecord | null }[] = [];
  const groups = new Map<string, { url: string; group: FbGroup }[]>();
  const stopped = () => opts.signal?.aborted === true || opts.enabled?.() === false;
  for (const t of ordered) {
    if (stopped()) break;
    if (opts.deadline !== undefined && now() > opts.deadline) break;
    if (pause.active()) {
      out.skipped++;
      continue;
    }
    attempts.set(t.url.toLowerCase(), now());
    let reading: FbReading;
    try {
      reading = await io.read(t.url, pass);
    } catch (e) {
      reading = { outcome: "unavailable", message: errText(e) };
    }
    if (stopped()) break;
    if (reading.outcome !== "available") {
      out.failed++;
      const message = reading.message ?? "";
      if (isRateLimitText(message)) {
        pause.trip(message);
        continue;
      }
      log(`pr feedback: ${t.url}: ${message.replace(/\s+/g, " ").slice(0, 160)}`);
      continue;
    }
    pause.ok();
    out.read++;
    const read: FbRead = reading.read;
    if (read.state !== "OPEN") {
      records.push({ url: t.url, record: null });
      continue;
    }
    const prev = engine.prFeedbackRecord(t.url);
    const { events, record } = feedbackEvents(prev, read, now(), { active: t.active, ...(opts.stalledMinutes !== undefined ? { stalledMinutes: opts.stalledMinutes } : {}), ...(opts.repeatHours !== undefined ? { repeatHours: opts.repeatHours } : {}) });
    const route = routeOf(t, prev, now(), opts.graceMs ?? CLAIM_GRACE_MS);
    record.claimSince = route.claimSince;
    const merged = mergeEvents([prev?.pending?.events ?? [], events]);
    if (route.recipient === null) {
      record.pending = { since: prev?.pending?.since ?? now(), events: merged };
    } else {
      delete record.pending;
      if (merged.length > 0) groups.set(route.recipient, [...(groups.get(route.recipient) ?? []), { url: t.url, group: { read, events: merged } }]);
    }
    records.push({ url: t.url, record });
  }

  if (opts.signal?.aborted) return { ...out, note: `${out.read} read, nothing kept (the pass stopped)` };
  if (!(opts.enabled?.() ?? true)) return { ...out, note: `${out.read} read, nothing kept (the setting is off)` };
  const notices: FbNotice[] = [];
  const delivered: string[] = [];
  for (const [recipient, list] of groups) {
    // The owner may have retired or been archived during the reads: its events wait for the next pass.
    if (!engine.liveAt(recipient)) {
      for (const { url, group } of list) {
        const record = records.find((r) => r.url === url)?.record;
        if (record) record.pending = { since: record.claimSince ?? now(), events: mergeEvents([record.pending?.events ?? [], group.events]) };
      }
      continue;
    }
    const notice = noticeOf(recipient, list.map((x) => x.group), now());
    if (notice === null) continue;
    notices.push(notice);
    delivered.push(...list.map((x) => x.url));
  }
  engine.prFeedbackApply(records, notices);
  out.reported = delivered.length;
  out.waiting = records.filter((r) => r.record?.pending !== undefined).length;
  out.held = records.filter((r) => (r.record?.held.length ?? 0) > 0).length;
  return { ...out, note: `${out.read} read, ${out.reported} reported, ${out.held} waiting for a complete read${out.waiting ? `, ${out.waiting} waiting for a claim` : ""}${out.failed ? `, ${out.failed} failed` : ""}` };
}
