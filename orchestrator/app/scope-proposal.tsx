import { css, KIND_TONES } from "./palette.ts";
import { selectionCost, constrainDraft } from "./studio.ts";
import { ProjectPill, tinted } from "./project-pill.tsx";
import { VisualButton } from "./ui/visual-button.tsx";
import { LiveContext } from "./chat-widgets.tsx";
import { Button } from "./ui/button.tsx";
import { useContext, useState } from "react";
import { useComposers, type PluginMessageDirectiveProps } from "@get-bb/plugin-sdk/app";
import { proposal, scopeDraft, type Scope } from "./visual-updates.ts";

export function ScopeProposal({ attributes, source, message }: PluginMessageDirectiveProps) {
  const p = proposal(attributes);
  if (!p) return <code>{source}</code>;
  return <ScopeEditor key={source} proposal={p} threadId={message.threadId} />;
}

export function ScopeEditor({ proposal: p, threadId }: { proposal: Scope; threadId: string }) {
  const [off, setOff] = useState<number[]>([]);
  const selected = p.choices.filter((_, i) => !off.includes(i));
  const [count, setCount] = useState(String(p.cases));
  const [hidden, setHidden] = useState(false);
  const matches = useComposers().filter((c) => c.scope.kind === "thread" && c.scope.threadId === threadId);
  const composer = matches.length === 1 ? matches[0] : null;
  const samples = Number(count);
  const [budget, setBudget] = useState("");
  const base = scopeDraft(p, selected, samples);
  const estimate = base ? selectionCost(p.costs, off, samples, p.cases) : null;
  const draft = constrainDraft(base, budget, estimate);
  const over = !!draft && budget.trim() !== "" && estimate !== null && estimate > Number(budget);
  const colors = [KIND_TONES.message, KIND_TONES.notice, KIND_TONES.triaging, KIND_TONES.deferred].map((tone) => css(tone));
  const insert = () => {
    if (draft && composer && !composer.isSubmitting) {
      composer.insert(draft, { at: "end", block: true });
      composer.focus();
    }
  };
  if (hidden)
    return (
      <Button type="button" variant="ghost" size="xs" className="text-xs underline" onClick={() => setHidden(false)}>
        Show scope · {p.project}
      </Button>
    );
  return (
    <section
      data-scope-proposal=""
      aria-label="Scope proposal"
      className="my-2 grid grid-cols-1 min-w-0 gap-2 rounded-lg border bg-card p-3 text-sm text-card-foreground"
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="truncate">{p.project} · Experiment scope</strong>
        <Button type="button" variant="ghost" size="xs" className="text-xs text-muted-foreground" onClick={() => setHidden(true)}>
          Hide
        </Button>
      </div>
      {p.choices.map((choice, i) => (
        <label
          key={choice}
          className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md border px-2 py-1.5"
          style={{
            borderColor: off.includes(i) ? undefined : tinted(colors[i], 40),
            backgroundColor: off.includes(i) ? undefined : tinted(colors[i], 5),
          }}
        >
          <span className="text-xs font-semibold" style={{ color: colors[i] }}>
            {String.fromCharCode(65 + i)}
          </span>
          <input
            type="checkbox"
            style={{ accentColor: colors[i] }}
            checked={selected.includes(choice)}
            onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== i) : [...off, i])}
          />
          <span className="min-w-0 flex-1 text-xs [overflow-wrap:anywhere]" title={choice}>
            {choice}
          </span>
          {p.recommended === i + 1 && <span className="rounded bg-muted px-1 text-xs">Suggested</span>}
          <span className="text-xs tabular-nums text-muted-foreground">
            {selected.includes(choice) && base ? (p.costs && samples === p.cases ? "$" + p.costs[i].toFixed(2) : samples + " cases") : "—"}
          </span>
        </label>
      ))}
      <div className="flex h-2 gap-0.5 overflow-hidden rounded" aria-hidden>
        {p.choices.map((v, i) => (
          <span
            key={v}
            style={{ flex: off.includes(i) ? 0 : estimate && p.costs ? p.costs[i] / estimate : 1, background: colors[i] }}
            className="motion-safe:transition-all"
          />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {[25, 100, 500].map((n) => (
          <VisualButton
            key={n}
            type="button"
            className="rounded-md border px-2 py-1 aria-pressed:bg-muted"
            aria-pressed={n === samples}
            onClick={() => setCount(String(n))}
          >
            {n}
          </VisualButton>
        ))}
        <input
          aria-label="Adjust cases per option"
          className="min-w-16 flex-1 accent-current"
          type="range"
          min="1"
          max={Math.max(500, p.cases, samples > 99999 ? 0 : samples || 0)}
          value={samples || 1}
          onChange={(e) => setCount(e.target.value)}
        />
      </div>
      <label className="flex items-center justify-between gap-2 text-xs">
        Budget cap (USD)
        <input
          type="number"
          min="0"
          step="0.01"
          max="9999999"
          placeholder="Optional"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
          className="w-24 rounded border bg-background px-2 py-1"
        />
      </label>
      {p.costs && (
        <div className="text-xs text-muted-foreground" aria-live="polite">
          {estimate === null ? "Re-estimate required for this sample" : "Lead estimate · $" + estimate.toFixed(2)}
          {over && <span className="block text-(--warning-text)">Over budget · request a smaller design</span>}
        </div>
      )}
      {base && !draft && <span className="text-xs text-(--warning-text)">Enter a non-negative budget with up to two decimal places.</span>}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={!draft || samples <= 1}
          onClick={() => setCount(String(Math.ceil(samples / 2)))}
        >
          Halve
        </Button>
        <label>
          Cases each{" "}
          <input
            className="w-20 rounded border bg-background px-1.5 py-1"
            type="number"
            min="1"
            max="99999"
            value={count}
            onChange={(e) => setCount(e.target.value)}
          />
        </label>
        <strong className="tabular-nums">{draft ? selected.length * samples + " total" : "Check selection"}</strong>
        {composer ? (
          <Button
            type="button"
            size="xs"
            data-scope-draft=""
            className="ml-auto rounded-md bg-primary px-2 py-1.5 text-primary-foreground disabled:opacity-50"
            disabled={composer.isSubmitting || !draft || !!composer.text?.includes(draft)}
            onClick={insert}
          >
            {draft && composer.text?.includes(draft) ? "In draft" : "Add to draft"}
          </Button>
        ) : null}
      </div>
      {draft && (
        <details className="text-xs text-muted-foreground" open={!composer || undefined}>
          <summary className="cursor-pointer">Preview draft · no run will start</summary>
          <p className="mt-1 select-text text-xs leading-4 [overflow-wrap:anywhere]">{draft}</p>
        </details>
      )}
    </section>
  );
}

export function ProjectTag({ attributes, source }: PluginMessageDirectiveProps) {
  const ctx = useContext(LiveContext);
  const name = attributes.project;
  const matches = ctx?.projects.filter((p) => p.slug === name || p.name === name) ?? [];
  if (ctx && matches.length === 1) return <ProjectPill project={matches[0]} select={() => ctx.onProject?.(matches[0].slug)} />;
  return name && name.length <= 64 && !/[\n\r]/.test(name) ? (
    <span className="inline-flex max-w-full truncate rounded-full border bg-muted px-2 py-0.5 text-xs font-medium">{name}</span>
  ) : (
    <code>{source}</code>
  );
}
