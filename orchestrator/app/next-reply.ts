import type { DirectLine } from "../contract.ts";
import { poolError, proposal, type ChatLine } from "./visual-updates.ts";

export type ReplyOption = { label: string; draft: string; recommended?: boolean };
const one = (draft: string): ReplyOption[] => [{ label: draft, draft }];

// Only quote short plain-text titles. Never turn commands, links or whole instructions into a draft.
function choices(titles: string[], recommended = -1): ReplyOption[] | undefined {
  if (titles.length < 2 || titles.length > 4) return;
  const labels = titles.map((t) => t.replace(/\s+/g, " ").trim());
  if (labels.some((t) => !/^[\p{L}\p{N}][\p{L}\p{N} &'’+.,()#%-]{0,54}$/u.test(t))) return;
  if (new Set(labels.map((t) => t.toLowerCase())).size !== labels.length) return;
  return labels.map((label, i) => ({
    label,
    draft: "I prefer “" + label + "”. Outline the next step and any costs before proceeding.",
    recommended: recommended === i,
  }));
}

function alternatives(text: string) {
  // Scope proposals already have validated choices and a one-based recommendation.
  const scope = text.match(/^::orch-scope\{([^}\n]+)\}\s*$/m);
  if (scope) {
    const attrs = Object.fromEntries(Array.from(scope[1].matchAll(/(\w+)="([^"]*)"/g), (m) => [m[1], m[2]]));
    const plan = proposal(attrs);
    if (plan) return choices(plan.choices, (plan.recommended ?? 0) - 1);
  }
  const question = text
    .split("\n")
    .filter((l) => l.endsWith("?"))
    .at(-1);
  const either = question?.match(
    /(?:\b(?:prefer|choose|pick|should I|do you want me to|preferisci|scegli|vuoi che)|:)\s+([^?]{1,55}?)\s+(?:or|oppure|o)\s+([^?]{1,55})\?$/i,
  );
  if (either) return choices(either.slice(1));

  // A checklist or a numbered report is not a decision. Require a choice cue for ordinary lists.
  const cue = /\b(?:options?|alternatives?|choose|which (?:one|approach|path)|prefer|opzioni|alternative|preferisci|scegli|strade)\b/i.test(
    text,
  );
  const lines = text.replace(/\s+(?=(?:[A-D]\)|[A-D]\.)\s)/g, "\n").split("\n");
  const options: string[] = [];
  let best = -1;
  for (const line of lines) {
    const item = line.trim().match(/^(?:(?:[-•]\s+)?(?:option |opzione )?([A-D1-4])[.):\-]|[-•])\s+(.+)$/i);
    if (!item || (!cue && !/^[A-D]$/.test(item[1] ?? ""))) continue;
    if (item[1] && ![String(options.length + 1), String.fromCharCode(65 + options.length)].includes(item[1].toUpperCase())) return;
    const recommended = /\s*\((recommended|consigliat[ao])\)/i;
    if (recommended.test(item[2])) best = options.length;
    options.push(
      item[2]
        .replace(recommended, "")
        .split(/\s+[–—-]\s+|:\s+/)[0]
        .trim(),
    );
  }
  if (/^(?:[5-9]|E)[.)]/m.test(text)) return;
  const pick = text.match(/\b(?:recommend|raccomando|consiglio) (?:option |opzione )?([A-D1-4])(?:[.,!?]|$)/im)?.[1];
  if (pick && best < 0) best = "ABCD".indexOf(pick.toUpperCase()) < 0 ? Number(pick) - 1 : "ABCD".indexOf(pick.toUpperCase());
  return choices(options, best);
}

export function directReply(direct: DirectLine | null | undefined) {
  const latest = direct?.messages.reduce((a, b) => (!a || b.at > a.at ? b : a), undefined as DirectLine["messages"][number] | undefined);
  return latest?.note && latest.outcome === "replied" ? { id: latest.id, role: "assistant", text: latest.note } : undefined;
}

export type ReplySource = Pick<ChatLine, "role" | "id" | "text" | "senderThreadId">;
export function replyOptions(line: ReplySource | undefined): ReplyOption[] {
  if (!line || line.role !== "assistant" || line.senderThreadId || poolError(line.text)) return [];
  const text = line.text
    .slice(-12000)
    .replace(/`{3}[\s\S]*?(?:`{3}|$)|~~~[\s\S]*?(?:~~~|$)/g, "")
    .replace(/`[^`\n]+`|^\s*>.*$/gm, "")
    .replace(/\*\*/g, "")
    .trim();
  if (!text || /^(?:API Error:|Provider error:|Turn failed\b)/i.test(text)) return [];
  const options = alternatives(text);
  if (options) return options;
  const prose = text.replace(/::orch-\w+\{[^}]*\}/g, "").trim();
  const prs = [...new Set(prose.match(/#\d{1,8}\b/g))];
  const pr = prs.length === 1 ? " for " + prs[0] : "";
  if (/\b(?:blocked|blocker|failed|failure|error|blocc\w+|fallit\w+|errore)\b/i.test(prose))
    return one("What’s blocking progress" + pr + ", and what do you need from me?");
  if (/\b(?:PRs?|pull requests?|merge|approvals?|code review|QA|DPR)\b/i.test(prose) || pr)
    return one("Which checks and approvals are still missing" + pr + "?");
  const measured = prose.match(/\b(\d{1,2})\s*%/);
  if (/\b(?:in progress|running|in corso|avviat\w+)\b/i.test(prose) || /kind="run"/.test(text))
    return one(
      measured
        ? "At " + measured[1] + "%, are we on track? Flag any failures so far."
        : "When is the next checkpoint, and are there any failures?",
    );
  if (/\b(?:finished|complete[d]?|result[s]?|passed|completat\w+|conclus\w+|risultati)\b/i.test(prose))
    return one("What changed against the baseline, and what would you recommend?");
  if (/\b(?:compare|baseline|experiment|scope|esperiment\w+|confront\w+)\b/i.test(prose))
    return one("How much would the smallest useful comparison cost?");
  if (/\b(?:cost|budget|credits?|spend|costo|crediti)\b/i.test(prose) || /[$€]\d/.test(prose))
    return one("What can we verify first without spending any credits?");
  if (/\b(?:run|benchmark)\b/i.test(prose) || measured) return one("What’s the next checkpoint, and when should I expect results?");
  if (prose.endsWith("?")) return one("Which approach would you recommend, and why?");
  return one("What’s the next concrete step, and who should take it?");
}
