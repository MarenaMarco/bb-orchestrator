import { useEffect, useRef, useState } from "react";
import { Send } from "lucide-react";
import { WRITES, type Card, type ScopeDiscussion } from "../contract.ts";
import { needsOwnerTurn } from "../core/owner-turn.ts";
import { Options, OtherBox } from "./answer-ui.tsx";
import { AttachButton, ImageThumbs, attached, useDrop, withStagedImages, type Attached } from "./image-attach.tsx";
import { admit, canSend, imageFiles } from "./lead-images.ts";
import { CompactBar, ReplyField } from "./reply-composer.tsx";
import { changed, gate, write } from "./store.ts";
import { Btn } from "./ui.tsx";
import { Badge } from "./ui/badge.tsx";
import { Button } from "./ui/button.tsx";

type Option = Card["options"][number];

function DiscussionComposer({ card, live, after }: { card: Card; live: boolean; after: () => void }) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<Attached[]>([]);
  const [refused, setRefused] = useState<string | null>(null);
  const retry = useRef<{ payload: string; key: string; revision: number } | null>(null);
  const busy = !!gate.lock;
  const attach = (files: File[]) => {
    if (busy) return;
    const result = admit(images.length, files);
    setRefused(result.refused);
    setImages([...images, ...result.take.map(i => attached(files[i]!))]);
  };
  const drop = useDrop(attach);
  const urls = useRef(new Set<string>());
  useEffect(() => {
    const next = new Set(images.map(i => i.url));
    for (const url of urls.current) if (!next.has(url)) URL.revokeObjectURL(url);
    urls.current = next;
  }, [images]);
  useEffect(() => () => {
    for (const url of urls.current) URL.revokeObjectURL(url);
  }, []);
  const ready = live && !busy && canSend(text, images.length);
  const send = () => {
    const slug = card.project;
    if (!ready || gate.lock || !slug) return;
    const body = { decisionId: card.id, text: text.trim() };
    const payload = JSON.stringify([body, images.map(i => i.key)]);
    const attempt = retry.current?.payload === payload ? retry.current : { payload, key: crypto.randomUUID(), revision: card.rev };
    const message = { ...body, revision: attempt.revision, retryKey: attempt.key };
    void write(WRITES.scopeDiscuss, message, {
      kind: "other", where: card.id, project: slug, after,
      prepare: images.length ? () => withStagedImages(message, images, slug) : undefined,
      onSuccess: () => {
        changed.delete(card.id);
        setText("");
        setImages([]);
        setRefused(null);
      },
    }).then(outcome => {
      retry.current = outcome && !outcome.ok && outcome.kind === "network" ? attempt : null;
    });
  };
  return (
    <CompactBar
      {...drop}
      field={
        <ReplyField
          aria-label="Discuss"
          placeholder="Ask without deciding…"
          value={text}
          disabled={busy}
          maxLength={4000}
          onChange={e => setText(e.currentTarget.value)}
          onPaste={e => {
            const files = imageFiles(e.clipboardData.files);
            if (files.length) {
              e.preventDefault();
              attach(files);
            }
          }}
          onKeyDown={e => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
              e.preventDefault();
              send();
            }
          }}
        />
      }
      actions={<>
        <AttachButton onFiles={attach} disabled={busy} data={{ "data-discussion-attach": "" }} />
        <Btn tone="primary" aria-label="Send follow-up" title="Send follow-up" disabled={!ready} onClick={send} icon={<Send aria-hidden />} />
      </>}
    >
      <ImageThumbs images={images} refused={refused} disabled={busy} data="discussion" onRemove={key => {
        setImages(images.filter(i => i.key !== key));
        setRefused(null);
      }} />
      {!live ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          The lead is offline.
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void write(WRITES.startLead, { slug: card.project }, { kind: "other", where: card.id, after })}>Start lead</Button>
        </div>
      ) : null}
    </CompactBar>
  );
}

export function DiscussionAnswers({ card, discussion, live, after, armed, answer, flat = false }: {
  card: Card;
  discussion: ScopeDiscussion;
  live: boolean;
  after: () => void;
  armed: boolean;
  answer: (option: string | null, text: string) => void;
  flat?: boolean;
}) {
  const confirmation = useRef<HTMLDivElement>(null);
  const [intent, setIntent] = useState<Option | null>(null);
  const [other, setOther] = useState("");
  const [custom, setCustom] = useState(false);
  const { pendingNotes, replies, latestRevisionReason } = discussion;
  const owner = needsOwnerTurn(discussion);
  const disabled = !armed || !!gate.lock;
  const selected = intent && card.options.find(o => o.id === intent.id && o.label === intent.label && o.detail === intent.detail);
  useEffect(() => {
    if (selected && !owner) confirmation.current?.scrollIntoView({ block: "nearest" });
  }, [intent, discussion.turn]);
  const choose = (option: Option) => {
    setIntent(option);
    if (owner) answer(option.id, custom ? other : "");
  };
  const withdraw = () => {
    if (!selected || disabled || owner || !pendingNotes.length) return;
    const body = { decisionId: card.id, revision: card.rev, turn: discussion.turn, pendingNoteIds: pendingNotes.map(n => n.id), option: selected.id };
    void write(WRITES.withdrawAndChoose, body, {
      kind: "answer", project: card.project, card: { id: card.id, rev: card.rev, hide: "both" }, after,
    });
  };
  return (
    <div data-discussion="" className="mt-3 min-w-0 text-sm [overflow-wrap:anywhere] [@media(pointer:coarse)]:[&_button]:min-h-11">
      <div className={flat ? "mx-4 flex flex-col gap-3" : "flex flex-col gap-3"}>
        <div className="flex items-center justify-between gap-2">
          <strong>Discuss</strong>
          <Badge variant="secondary">{owner ? "Your turn" : "Lead to reply"}</Badge>
        </div>
        {latestRevisionReason ? <p className="m-0 text-muted-foreground">Revised · {latestRevisionReason}</p> : null}
        {replies.map(r => (
          <div key={r.id} className="flex flex-col gap-1 whitespace-pre-wrap">
            <p className="m-0 text-muted-foreground"><strong>You:</strong> {r.replyToText || "Image attached"}</p>
            <p className="m-0"><strong>Lead:</strong> {r.text}</p>
          </div>
        ))}
        {pendingNotes.length ? (
          <div ref={confirmation} className="flex flex-col gap-2 rounded-md bg-muted p-3">
            <strong className="text-xs">{selected ? "Notes to withdraw" : "Waiting for a reply"}</strong>
            {pendingNotes.map((n, i) => (
              <p key={n.id} className="m-0 whitespace-pre-wrap">
                {pendingNotes.length > 1 ? i + 1 + ". " : ""}{n.text || "Image attached"}
              </p>
            ))}
            {selected && !owner ? (
              <>
                <p className="m-0">Choose <strong>{selected.label}</strong>?</p>
                <div className="flex flex-wrap gap-2">
                  <Button type="button" size="sm" disabled={disabled} onClick={withdraw}>Withdraw and choose</Button>
                  <Button type="button" size="sm" variant="ghost" disabled={!!gate.lock} onClick={() => setIntent(null)}>Cancel</Button>
                </div>
              </>
            ) : null}
          </div>
        ) : null}
        <DiscussionComposer card={card} live={live} after={after} />
        {!owner && !selected ? <p className="m-0 text-xs text-muted-foreground">Withdraw and choose · Select an option to review first.</p> : null}
      </div>
      <Options flat={flat} disabled={disabled} options={card.options.map(o => ({
        key: o.id, label: o.recommended ? o.label.replace(/\s*\(recommended\)\s*$/i, "") : o.label, detail: o.detail, recommended: o.recommended,
        pressed: intent ? selected?.id === o.id : undefined,
        data: { "data-recommended": o.recommended ? "true" : undefined },
        answer: { option: o.id, armed },
        onPick: () => choose(o),
      }))} />
      <div className={flat ? "mx-4 mt-3" : "mt-3"}>
        {intent && !selected ? <p role="status">Your choice “{intent.label}” changed. Choose again.</p> : null}
        {owner && selected ? <p className="m-0 text-xs">Select “{selected.label}” again to confirm your choice.</p> : null}
        {owner && card.allowText ? (
          <>
            <Button type="button" variant="ghost" size="sm" aria-expanded={custom} onClick={() => setCustom(!custom)}>Other</Button>
            {custom ? <OtherBox value={other} onChange={setOther} disabled={disabled} onSend={() => answer(null, other)} placeholder="Your own answer…" sendLabel="Answer" /> : null}
          </>
        ) : null}
      </div>
    </div>
  );
}
