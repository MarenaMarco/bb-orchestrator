import { createRoot } from "react-dom/client";
import { PhoneStep } from "../../app/phone-steps.tsx";
import { DockedSheet, railCss } from "../../app/projects-rail.tsx";
import { desktopCss } from "../../app/desktop-projects.tsx";
import { answerCss } from "../../app/answer-ui.tsx";
import { scopeCardItems } from "../../app/owner-queue.ts";
import { Look } from "../../app/ui.tsx";
import { TooltipProvider } from "../../app/ui/tooltip.tsx";
import { useGate } from "../../app/store.ts";
import { isLeadLive } from "../../app/projects-model.ts";
import type { Scope, Projects } from "../../contract.ts";

const root = createRoot(document.querySelector("main")!);
const noop = () => {};
async function refresh() {
  const scope = await (await fetch("/scope")).json();
  root.render(<Card scope={scope} />);
}
function Card({ scope }: { scope: Scope & { roster: Projects } }) {
  useGate();
  const { all, cardIds, taskNames } = scopeCardItems(scope);
  if (!all.length) return null;
  return <TooltipProvider>
    <Look />
    <style>{desktopCss + railCss + answerCss}</style>
    {innerWidth === 390
      ? all.map(item => <PhoneStep leadLive={isLeadLive(scope.roster.find(p => p.slug === item.project)?.lead ?? null)} key={item.id} item={item} presets={[]} refetchAll={refresh} onBack={noop} />)
      : <div data-desktop-projects="" data-wide="" style={{ height: "100dvh" }}>
          <DockedSheet sheet={{ kind: "item", id: all[0].id }} projects={scope.roster} itemsByAge={[]}
            scopeItems={all} scopeCardIds={cardIds} scopeTaskNames={taskNames} now={Date.now()} cos=""
            busy={false} after={refresh} avatar={() => null} onOpenProject={noop} onTalk={noop} onClose={noop} />
        </div>}
  </TooltipProvider>;
}
Object.assign(window, { refresh });
void refresh();
