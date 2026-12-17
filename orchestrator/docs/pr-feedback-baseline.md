# PR feedback: what already existed, and what this port adds

Verified December 17, 2026, against `orchestrator-v2.0.24`. Upstream `main` and that tag both resolve to
`e20538eead596ce913067d6a9dc05e29a2e00701`, and the plugin's `package.json` agrees (`orchestrator/package.json:3`);
GitHub's release record reports the same tag. [Release](https://github.com/alexk-17/bb-orchestrator/releases/tag/orchestrator-v2.0.24) Before adding anything, this document records what the Orchestrator
already does with pull requests, so the port adds feedback instead of duplicating a feature it already has.

Paths under "Orchestrator" are relative to this repository at that commit (the links point at the tag). The source rules came from Crew at `a6cc4308db3f1485c8dc838d4860f33e4ddc1407`. The tests in `test/pr-feedback*.test.ts` restate the relevant Crew cases.

| Area | What Orchestrator 2.0.24 already does | What this port adds |
| --- | --- | --- |
| PR waits and ownership | The PR check runs environment, reported-link and wait passes in order. A wait reads open waits, work-board links and retired open PRs, reuses covered readings, and resolves approved, green, ready or merged conditions; it wakes its own recipient and nudges them daily while unmet. The board stores PR/task/project links and resolves the current holder. ([`core/watchers.ts:32–38`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/watchers.ts), [`server.ts:1198–1228`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/server.ts), [`core/engine.ts:2983–3038,3337–3357`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/engine.ts), [`core/work-board.ts:263–301`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/work-board.ts)) | Feedback for the pull requests those associations already name, with one report per event per owning lead, resolving the owner from the recorded wait, board holder and task project. Ownership from branch names is what crew does for its own authored PRs (crew `ready.ts`, `prfix.ts`); it is not ported. |
| Existing PR state notices | The engine records changes by aggregate status signature (state, checks, review, mergeability, merge queue). On a changed reading for a worker's PR it tells the project lead; it tells the CoS when a tracked environment PR merges or becomes ready. URL readings for waits persist aggregate status and close matching waits. ([`core/engine.ts:774–789,3103–3134,6671–6719`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/engine.ts)) | Those recipients and wait outcomes are untouched. The port adds the facts the aggregate line cannot carry: the named failing required checks with their pages, the base branch of a conflict, the readiness evidence per head, and the stall signal for a pull request nobody is working on. |
| CodeRabbit review queue | The queue prioritizes candidates (head reviews, approvals, conflicts, required checks), requests a CodeRabbit review with spacing, tracks the reply, defaults to dry-run, and keeps its own cooldown. ([`core/review-queue.ts:12–21,130–177`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/review-queue.ts), [`review-queue/runner.ts:63–78,177–202`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/review-queue/runner.ts)) | A change request actually submitted by a person or the code-review bot is forwarded with its whole body and inline comments. The queue itself is unchanged: it still schedules and posts its own requests, and the new pass never writes to GitHub. |
| Open PRs and approvals | Open PRs is an on-demand view of the signed-in author's pull requests with review, check and merge summaries; it displays approval counts and an associated lead when it can match one. ([`open-prs/server.ts`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/open-prs/server.ts), [`core/open-prs.ts:43–71,388–450`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/open-prs.ts)) | One line per human approval per reviewer and commit (the review id when GitHub gives no commit), with a one-line "where it stands now". Superseded approvals are dropped, and approval notices cover human reviewers. |
| Readiness evidence | Pathways reduces a linked PR's head, review, check and mergeability readings into a headline reason and a wait lane, distinguishing a current approval from an older one when GitHub says whether the branch dismisses stale reviews. The host reads the branch rules separately. ([`core/pathways-pr.ts:20–74`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/pathways-pr.ts), [`server.ts:3892`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/server.ts)) | Readiness at a head, once per head and verdict, from evidence read for that head: the required contexts GitHub declares, contexts with no result, who approved this head, unresolved review threads and the check conclusions. Nothing is claimed from an incomplete read. Crew's ready pushes, receipts and share lines are not ported. |
| Silent threads and turn failure | Silent-thread checks alert on a worker with no output for 30 minutes, deduplicated by activity; `turn.failed` tells a supervisor. ([`core/silent-threads.ts:3–5,59–69`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/silent-threads.ts), [`core/engine.ts:5355–5392`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/engine.ts)) | A PR-level idle clock: a non-draft open pull request that is red, conflicting or has a standing change request, with no thread working on it, is reported after 45 minutes and then every 2 hours. A new head or a thread that starts a turn restarts the clock. This is about an idle pull request, not a failed turn. |
| Project hold and delivery | A project hold stops spawns and is honored by both inbox delivery paths; the inbox has durable keyed items and its own batching and retry path. ([`core/engine.ts:1642–1666,1725–1749,1784–1792,5964–5971`](https://github.com/alexk-17/bb-orchestrator/blob/orchestrator-v2.0.24/orchestrator/core/engine.ts)) | The inbox is the only transport: the report is an item keyed by the events' own identities, written in the same transaction as the pull request's facts. A hold delays it, a busy turn queues it, a failed wake is retried, and a long report is read in parts. No second outbox. Crew's own outbox (debounce cap, per-target backoff, 24 h give-up) is not ported because the inbox already provides those semantics for mail. |
| Provider fallback and GitHub backoff | Spawn readiness picks a fallback profile from provider availability and quota evidence; explicit choices skip it. The PR host helper bounds each `gh` command, and the CodeRabbit queue has its own cooldown. | One bounded rate-limit pause shared by the new reads only: 15 minutes, doubling while GitHub keeps refusing, at most an hour, cleared by the first read that answers. During it, no new read is attempted and every fact is kept. The spawn fallback and the CodeRabbit scheduler stay independent. |

## Test cases carried over

The crew plugin's own cases, restated for this repository's tests:

- A human's and the code-review bot's change requests, inline comments that could not be read, superseded verdicts, and
  duplicate polling or delivery.
- An approval on the same head, on a different head, with an unknown commit, and superseded by the same person.
- Required versus optional failures, conflicts, an unknown mergeability, recovery before delivery, noisy transitions
  (the flapping cap) and rate limits.
- A stall crossing its threshold, work or a new head resetting it, and a partial read keeping the previous observation.
- Readiness baselines, reloads, incomplete reads, stale head evidence and missing required contexts.

Where they live here: `test/pr-feedback.test.ts` (the rules), `test/pr-feedback-pass.test.ts` (ownership, one report per
event, restart, holds, rate limits, fairness), `test/pr-feedback-install.test.ts` (the real server entry, poll and host
handlers on a disposable install, with fixtures).

## Deliberate differences from crew

- No repository, branch or login defaults: the only bot login is the code-review bot the review queue already names,
  and nothing about a specific organisation is assumed.
- No ready-to-share lines, receipts, merge commands or assigned reviewer policy: the Orchestrator's own merge cards and
  PR waits already own those decisions.
- No before-send re-validation of an approval or a change request: the report is written in the same pass that read it,
  and it says when it was read. The inbox then owns delivery. A change request whose inline comments are unreadable is
  the one thing held, since it is reported as a whole.
- A red check is never reported from a read that is not whole, and there is no "send it anyway after two hours" for red;
  the next pass reads again a few minutes later.
