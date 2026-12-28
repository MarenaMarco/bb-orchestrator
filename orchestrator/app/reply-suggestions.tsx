import { useLayoutEffect, useMemo, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ArrowUpLeft, Sparkles, Star, X } from "lucide-react";
import { useComposers } from "@get-bb/plugin-sdk/app";
import { replyOptions, type ReplyOption, type ReplySource } from "./next-reply.ts";
import { VisualButton } from "./ui/visual-button.tsx";
import { fingerprint } from "./chat-state.ts";

// ThreadChat owns the editor. Mount a sibling of its layout inside the current pane's
// prompt box, never a second editor. If BB replaces the box, move the slot with it.
function usePromptSlot(root: RefObject<HTMLElement | null>, enabled: boolean) {
  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const pane = root.current;
    if (!enabled || !pane) return;
    const node = document.createElement("div");
    node.dataset.replySlot = "";
    function attach() {
      const box = pane?.querySelector("[data-scroll-footer] [data-app-composer] [data-promptbox]");
      if (box && node.parentElement !== box) box.prepend(node);
    }
    attach();
    setSlot(node);
    const watcher = new MutationObserver(() => {
      if (!node.isConnected) attach();
    });
    watcher.observe(pane, { childList: true, subtree: true });
    return () => {
      watcher.disconnect();
      node.remove();
      setSlot(null);
    };
  }, [enabled, root]);
  return enabled ? slot : null;
}

export function ReplySuggestions({ root, threadId, line }: { root: RefObject<HTMLElement | null>; threadId: string; line?: ReplySource }) {
  const targets = useComposers().filter((c) => c.scope.kind === "thread" && c.scope.threadId === threadId);
  const target = targets.length === 1 ? targets[0] : undefined;
  const { key, options, dismiss } = useReplies(threadId, line);
  const enabled =
    !!target &&
    !target.isSubmitting &&
    !target.isRunning &&
    target.isEmpty &&
    !target.text &&
    !target.attachmentCount &&
    options.length > 0;
  const slot = usePromptSlot(root, enabled);
  if (!slot || !target) return null;
  function choose(option: ReplyOption) {
    if (!target?.isEmpty || target.isRunning || target.isSubmitting) return;
    target.replace((current) =>
      current.text || current.mentions.length || current.attachments.length ? current : { text: option.draft, mentions: [] },
    );
    dismiss();
    target.focus();
  }
  return createPortal(<ReplyStrip key={key} options={options} choose={choose} dismiss={dismiss} />, slot);
}

function useReplies(threadId: string, line?: ReplySource) {
  const options = useMemo(() => replyOptions(line), [line?.id, line?.text, line?.role, line?.senderThreadId]);
  const key = fingerprint(threadId + "/" + line?.id);
  const storage = "bb:reply:" + fingerprint(threadId);
  const [hidden, setHidden] = useState(() => {
    try {
      return sessionStorage.getItem(storage);
    } catch {
      return null;
    }
  });
  const dismiss = () => {
    setHidden(key);
    try {
      sessionStorage.setItem(storage, key);
    } catch {
      /* Session storage is optional. */
    }
  };
  return { key, options: key === hidden ? [] : options, dismiss };
}

export function TrackedReply({ slug, line, insert }: { slug: string; line: ReplySource; insert: (text: string) => void }) {
  const { options, dismiss } = useReplies("direct/" + slug, line);
  return options.length ? (
    <ReplyStrip
      options={options}
      choose={(option) => {
        insert(option.draft);
        dismiss();
      }}
      dismiss={dismiss}
    />
  ) : null;
}

function ReplyStrip({ options, choose, dismiss }: { options: ReplyOption[]; choose: (option: ReplyOption) => void; dismiss: () => void }) {
  const multiple = options.length > 1;
  return (
    <div
      role="group"
      aria-label={multiple ? "Choose a reply" : "Suggested reply"}
      data-reply-options={options.length}
      className="flex min-w-0 max-h-[min(24dvh,148px)] overflow-y-auto overscroll-contain items-start gap-1 border-b border-border/60 bg-muted/25 px-2 py-1 text-xs"
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-stretch gap-1">
        {options.map((item, i) => (
          <VisualButton
            type="button"
            key={item.label}
            title={item.draft}
            aria-label={(item.recommended ? "Recommended · " : "") + "Draft reply · " + item.label}
            className={
              "flex min-w-0 items-center justify-start gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs leading-4 hover:bg-muted focus-visible:outline-1 pointer-coarse:min-h-11 " +
              (multiple
                ? "border bg-background/60 pointer-coarse:flex-1 pointer-coarse:basis-[28%] "
                : "flex-1 text-muted-foreground hover:text-foreground ") +
              (item.recommended ? "border-(--success)/50 text-(--success)" : "")
            }
            onClick={() => choose(item)}
          >
            {!multiple ? (
              <Sparkles className="size-3.5 shrink-0 text-(--success)" />
            ) : item.recommended ? (
              <Star className="size-3.5 shrink-0" fill="currentColor" />
            ) : (
              <span className="text-muted-foreground">{String.fromCharCode(65 + i)}</span>
            )}
            <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
            {!multiple && <ArrowUpLeft className="ml-auto size-3.5 shrink-0" />}
          </VisualButton>
        ))}
      </div>
      <VisualButton
        type="button"
        aria-label="Dismiss suggested replies"
        className="flex size-7 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
        onClick={dismiss}
      >
        <X size={14} />
      </VisualButton>
    </div>
  );
}
