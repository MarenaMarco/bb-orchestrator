# Claude Code context recovery

When Claude Code shortens a long conversation, Orchestrator can send the agent a brief summary of its inbox, decisions and current work. The summary is an agent-only message. Sending it can consume provider quota even if the user never sees a new chat bubble.

## How a failed turn could start another one

A provider can close a `contextCompaction` item when a turn fails or is interrupted. Earlier versions treated that closure as proof that Claude Code had shortened the conversation. In an already full thread, the extra instructions could trigger another compaction attempt. If the provider was unavailable, each failed attempt could produce another recovery message.

A burst of HTTP 429 responses can accompany this loop. A 429 alone does not establish that the loop occurred or that a request was billed. Check provider access and account limits separately.

## What Preview 3 changes

The automatic recovery path uses these rules for `claude-code` threads.

| Event or condition | Orchestrator behavior |
| --- | --- |
| Only `item/completed` with item type `contextCompaction` | Advance the event cursor and wait for confirmation. |
| `thread/compacted` arrives in the same scan or a later scan | Check the thread’s live state. An eligible active turn can receive one recovery view through `steer-if-active`. |
| The turn failed, the thread went idle, or the provider rejected steering as unsupported | Skip the automatic follow-up. Do not queue another turn as a fallback. |
| Another confirmation arrives before the agent does any work | Skip it, including after a plugin reload. |
| An agent message, tool call, command or file change completes | Allow a future confirmed compaction to deliver a fresh view. If the agent has already resumed work after the scanned confirmation, skip that stale update. |

For example, suppose a lead receives a recovery view at event 41. A second confirmation at 42 produces no message. If a tool call completes at 43 and another compaction succeeds at 44, the active lead can receive a new view.

Each thread has its own saved sequence number. Activity in one project cannot re-enable recovery for another. Recovery input itself never counts as progress. Providers that use only item events keep their existing behavior.

The change does not clear model context, delete messages, retry failed work or switch accounts. Normal inbox notifications can still wake an agent. Explicit compaction requests and the optional idle CoS compaction setting follow their existing paths.

## Check a conversation

1. Run `bb plugin list` and check for `orchestrator` version `2.1.6-bblive.4` when using the [Preview 4 installation](../../README.md#install).
2. Inspect a single thread with `bb thread context <thread-id>` and `bb thread log <thread-id>`. Context usage is an estimate and can lag a compaction.
3. To check the raw events around an incident, run `bb thread log <thread-id> --json --after-seq <sequence> --limit 100` with a sequence just before the failure. Keep the output private. Compare `thread/compacted` events with recovery messages. A stream of closed compaction items alone should produce no automatic recovery messages. If a provider login has expired, reconnect that account in Account Pooler.
4. If the thread still exceeds its context window, inspect the failed turn and running background tasks before intervening. Export a private backup with `bb thread export <thread-id> -o <private-path>.jsonl.zst`. Treat the export as sensitive. A context reset discards the model’s working memory and is never required to install this fix.

## Run the regression tests

From a checkout with the plugin dependencies installed and the bb CLI on your path, use Node.js 22.18 or newer.

```sh
cd orchestrator
node --test --disable-warning=ExperimentalWarning test/recovery-compaction.test.ts
```

The [tests](../test/recovery-compaction.test.ts) use synthetic events, temporary SQLite databases and a simulated sender. They cover a paginated backlog of 780 unconfirmed items, separate scans for the two events, terminal-state races, plugin reloads, independent threads, late events and rejected steering. They require no provider login or paid model calls.

The [event scanner](../server.ts) decides when to deliver. The [engine](../core/engine.ts) persists the per-thread recovery boundary using the existing cursor store.
