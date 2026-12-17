// One pass of the opt-in PR feedback (core/pr-feedback.ts): read the pull requests the orchestrator tracks, judge what
// is new, and let the lead know. It runs inside the existing PR poll, after bb's reading and the PR waits, so it costs
// no extra timer — and when the setting is off the server never calls it, so nothing is read from GitHub at all.
//
// Bounded on purpose:
//   - at most `max` pull requests a pass, oldest record first, so a long list is reached fairly instead of the same few
//     being read every time;
//   - one host call per pull request (bounded host reads), never one per event;
//   - GitHub refusing a read for its rate limit starts the shared pause (core/gh-pause.ts): nothing more is read, every
//     pull request keeps the facts it had, and the pass resumes by itself when the pause ends;
//   - a read that did not answer is not an observation: the record is untouched, so the next pass asks again. That is
//     what keeps a retry from reporting a review twice, or an unreadable red check as red.
import type { Engine } from "./engine.ts";
import { createGhPause, type GhPause } from "./gh-pause.ts";
import { feedbackEvents, noticeOf, type FeedbackTarget } from "./pr-feedback.ts";
import { isRateLimitText, type FbRead, type FbReading } from "./pr-feedback-read.ts";

/** Pull requests read per pass. A tracked PR's own poll is minutes apart, so a longer list takes a few passes. */
export const FEEDBACK_MAX_PR = 6;

export interface FeedbackIo {
  /** One pull request's facts (the host's `prs.feedback`: fixed read-only commands). Throws when no machine answers. */
  read(url: string): Promise<FbReading>;
}

export interface FeedbackPassResult {
  /** Pull requests the orchestrator tracks (before the per-pass bound). */
  targets: number;
  read: number;
  /** Reports enqueued: one per pull request whose events were new. */
  reported: number;
  /** Pull requests whose events had to wait for a complete read (reviews whose inline comments did not arrive). */
  held: number;
  /** Reads that did not answer (a failure, or a rename). Counted, never treated as an observation. */
  failed: number;
  /** Reads skipped because GitHub's rate limit had paused them. */
  skipped: number;
  /** The log's own line, for the poll's summary. */
  note: string;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/**
 * One pass. `pause` may be shared with a caller's other GitHub readers (the server keeps one); a private one is used
 * when none is given. Never throws: every failure is counted in the result and logged, so the poll around it is safe.
 */
export async function prFeedbackPass(
  engine: Engine,
  io: FeedbackIo,
  opts: { now?: () => number; max?: number; pause?: GhPause; log?: (m: string) => void; stalledMinutes?: number; repeatHours?: number; signal?: AbortSignal; attempts?: Map<string, number>; targets?: FeedbackTarget[]; onNotice?: (target: FeedbackTarget, events: ReturnType<typeof feedbackEvents>["events"]) => void } = {},
): Promise<FeedbackPassResult> {
  const now = opts.now ?? Date.now;
  const max = Math.max(1, opts.max ?? FEEDBACK_MAX_PR);
  const log = opts.log ?? (() => {});
  const pause = opts.pause ?? createGhPause({ now, log });
  const out: FeedbackPassResult = { targets: 0, read: 0, reported: 0, held: 0, failed: 0, skipped: 0, note: "" };
  const targets = opts.targets ?? engine.feedbackTargets();
  const attempts = opts.attempts ?? new Map<string, number>();
  const targetKeys = new Set(targets.map((t) => t.url.toLowerCase()));
  for (const key of attempts.keys()) if (!targetKeys.has(key)) attempts.delete(key);
  out.targets = targets.length;
  if (!targets.length) return { ...out, note: "no tracked pull requests" };
  if (pause.active()) return { ...out, note: `GitHub's limit is paused for ${pause.words() ?? "a while"}: nothing read` };

  // The oldest record first: a PR read this pass moves to the back of the next one.
  const age = new Map<string, number>();
  for (const t of targets) age.set(t.url, Math.max(engine.prFeedbackRecord(t.url)?.updatedAt ?? 0, attempts.get(t.url.toLowerCase()) ?? 0));
  const ordered: FeedbackTarget[] = [...targets].sort((a, b) => (age.get(a.url)! - age.get(b.url)!) || a.url.localeCompare(b.url)).slice(0, max);

  for (const t of ordered) {
    if (opts.signal?.aborted) break;
    if (pause.active()) {
      out.skipped++;
      continue;
    }
    attempts.set(t.url.toLowerCase(), now());
    let reading: FbReading;
    try {
      reading = await io.read(t.url);
    } catch (e) {
      reading = { outcome: "unavailable", message: errText(e) };
    }
    if (opts.signal?.aborted) break;
    if (reading.outcome !== "available") {
      out.failed++;
      const message = reading.message ?? "";
      if (isRateLimitText(message)) {
        pause.trip(message);
        continue;
      }
      log(`pr feedback: ${t.url}: ${message.slice(0, 160)}`);
      continue;
    }
    pause.ok();
    out.read++;
    const read: FbRead = reading.read;
    if (read.state !== "OPEN") {
      // merged or closed: it is done being tracked, so nothing about it is kept
      engine.prFeedbackCommit(t.url, null, null);
      continue;
    }
    const prev = engine.prFeedbackRecord(t.url);
    const { events, record } = feedbackEvents(prev, read, now(), { active: t.active, ...(opts.stalledMinutes !== undefined ? { stalledMinutes: opts.stalledMinutes } : {}), ...(opts.repeatHours !== undefined ? { repeatHours: opts.repeatHours } : {}) });
    const notice = noticeOf(t.recipient, read, events, now());
    engine.prFeedbackCommit(t.url, record, notice);
    if (notice !== null) {
      out.reported++;
      opts.onNotice?.(t, events);
      log(`pr feedback: told ${t.recipient} about ${events.length} update${events.length === 1 ? "" : "s"} on ${t.url}${t.others.length ? ` (also tracked by ${t.others.join(", ")})` : ""}`);
    }
    if (record.held.length > 0) out.held++;
  }
  return { ...out, note: `${out.read} read, ${out.reported} reported, ${out.held} waiting for a complete read${out.failed ? `, ${out.failed} failed` : ""}` };
}
