# BB Live on iPhone and desktop

[Install Preview 4](../../README.md#install) and open **Orchestrator → Chat**. The examples below use a sample project called Search. The phone views were captured in WebKit at 390 × 844 CSS pixels.

## Find the right conversation

| Leads | Overview |
| --- | --- |
| ![Lead directory with progress and a separate chat button for each project](bb-live-iphone-leads.png) | ![Overview with two unanswered requests, a running evaluation and blockers](bb-live-iphone-overview.png) |

1. Tap **Leads** and search for a project. Tap its name to read the summary or the speech bubble to write directly to its lead.
2. Check the run under the toolbar. Here the runner has processed 640 of 1,000 cases. The 64% measures progress. The final score comes later.
3. Tap **Overview** at the right edge to inspect blockers and outstanding requests. **Activity** lets you filter updates and scroll through reviews. Close the panel to return to chat. On desktop, drag the divider to change its width.

## Turn an answer into a draft

| One follow-up | Several choices |
| --- | --- |
| ![Follow-up asking about the cost of the smallest useful comparison](bb-live-iphone-reply.png) | ![Baseline, One retry and Second review in the composer](bb-live-iphone-choices.png) |

In the first conversation, the lead describes a comparison. Tap the suggested question to ask for a cost estimate. In the second, the lead offers three options. Tap **One retry** to prepare this editable draft.

> I prefer “One retry”. Outline the next step and any costs before proceeding.

Change the text or clear it. Sending uses the usual BB controls, provider and model. Selecting a draft does not approve a plan, launch an experiment or call a model. To change the sample size or spending cap, use the [experiment comparison](../../README.md#try-the-workflow) in the conversation.

## When suggestions appear

- BB looks at the latest agent answer in the current conversation. A running turn, a pending submission, an existing draft or an attachment takes priority.
- Local rules recognize short choices in structured scope proposals, lettered options, numbered lists with a choice prompt, and some two-way questions. A star reflects an explicit recommendation. Unstructured, long or ambiguous lists can yield a single question instead. Read the original answer before deciding.
- Dismiss with **×** to hide suggestions for that reply. The browser stores a dismissal fingerprint for the session. It does not store the conversation text in that fingerprint.
- The composer integration was verified with BB 0.52. If a host version does not expose a compatible editor, the chat remains usable without suggestions.
