# PR feedback

PR feedback sends the owning project lead updates about pull requests tracked by the Orchestrator. Enable it from
plugin settings or run:

```sh
bb plugin config orchestrator set prFeedback true
```

The default is `false`. While disabled, the setting adds zero GitHub reads or inbox updates. The existing PR poll
interval (`prPollMinutes`, five minutes by default) also controls feedback.

## Which pull requests are included

The Orchestrator looks at open PR waits and links on the work board. The project's lead receives the updates. An
open wait's project takes precedence, followed by the recorded board holder and the task's project. Multiple paths
to the same PR produce one report. The first read establishes a baseline.

## What leads receive

| Event | Inbox detail |
| --- | --- |
| Standing change request from a person or CodeRabbit | One report per review, with the whole body and inline comments, file paths, line numbers when available and GitHub links. The report waits for the complete review and inline comments. GitHub-authored text is quoted as untrusted data. |
| Human approval | One line per reviewer and commit, using the review ID when the commit is unavailable. The line describes the PR's current standing. |
| Required check fails or a conflict appears | Failing required check names and links, or the base branch involved in the conflict. |
| A blocked PR sits idle | A non-draft PR blocked by a failing required check, conflict or current-head change request is eligible after 45 minutes. Activity or a new head restarts the clock. Reminders recur at most every two hours. Red, conflict and stall notices share a cap of three per PR per day. |
| Readiness changes | A head-specific explanation names the required contexts, current-head approvers and unresolved threads. An incomplete or stale read leaves the last known readiness in place. |

A held project receives its queued mail when released. Use `orch_inbox(id=…, part=N)` to read a long report. The
inbox and observation are recorded together, so repeating the poll or restarting keeps the same delivery identity.

## GitHub access

Feedback makes fixed, read-only GitHub calls through the connected machine's `gh` login. Review and inline-comment
reads follow REST pagination. A fixed query supplies review-thread resolution and classic branch protection; the
base-branch rules endpoint supplies ruleset requirements. If the thread list is incomplete, including PRs with
more than 100 review threads, the report treats resolution as unknown.

The poll attempts at most six PRs per pass and rotates through the tracked PRs. A GitHub rate-limit refusal pauses
feedback reads for up to an hour. The pause uses reset or retry timing when available and otherwise starts at 15
minutes, doubling on consecutive refusals. GitHub writes, merges, and review requests remain outside this feature.

See [the verified baseline](pr-feedback-baseline.md) for the existing PR behavior and the Crew rules that informed
this feature.
