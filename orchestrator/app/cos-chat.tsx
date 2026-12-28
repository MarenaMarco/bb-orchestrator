import { LeadDirectory } from "./lead-directory.tsx";
import { useCoarsePhone } from "./phone.ts";
import { LeadStrip } from "./lead-strip.tsx";
import { ChatActivity, type ChatProjects } from "./chat-activity.tsx";
import { ThreadChat } from "@get-bb/plugin-sdk/app";
import { VoiceMic } from "../voice/app/voice-mic.tsx";
import { EmptyState } from "./ui.tsx";
import { ChatLogSkeleton } from "./skeletons.tsx";
import { usePaneShown } from "./panes.tsx";

export function CosChat({
  cos,
  width,
  projects,
  onProject,
  items,
  onChat,
  onDecision,
}: ChatProjects & { cos: { threadId: string } | null | undefined; width: number }) {
  const shown = usePaneShown();
  const phone = useCoarsePhone() && projects?.some((p) => p.lead && p.archivedAt == null);
  if (cos === undefined) return <ChatLogSkeleton />;
  if (!cos) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <LeadStrip />
        <VoiceMic />
        <EmptyState title="No Chief of Staff is running" text="Start it from the Projects tab; its chat shows here." />
      </div>
    );
  }
  if (!shown) return null;
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-cos-chat="">
      {!phone && <LeadStrip />}
      <ChatActivity
        voice={<VoiceMic />}
        directory={
          phone
            ? (close) => (
                <LeadDirectory
                  projects={projects}
                  onOpen={(slug, view) => {
                    close();
                    if (view === "chat") onChat?.(slug);
                    else onProject?.(slug);
                  }}
                />
              )
            : undefined
        }
        key={cos.threadId}
        items={items}
        onChat={onChat}
        onDecision={onDecision}
        projects={projects}
        onProject={onProject}
        threadId={cos.threadId}
        width={width}
      >
        <ThreadChat threadId={cos.threadId} variant={width >= 720 ? "full" : "compact"} className="min-h-0 flex-1" />
      </ChatActivity>
    </div>
  );
}
