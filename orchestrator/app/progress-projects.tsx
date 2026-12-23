import { useEffect, useMemo, useRef, useState } from "react";
import { rpcContract } from "../contract.ts";
import { touches } from "../change-notice.ts";
import { useChangeNotice } from "./change-listener.ts";
import { useDetailQuery, usePageVisible } from "./detail-query.ts";
import { withPlans } from "./command-center.ts";
import { FRESH_FOR } from "./lead-progress.ts";

// One subscription for the whole list. Coalesce progress notices and expire
// old checkpoints locally even if the lead stops sending updates.
export function useProgressProjects(enabled = true) {
  const visible = usePageVisible();
  const projects = useDetailQuery({ contract: rpcContract, method: "projects", input: null, enabled });
  const plans = useDetailQuery({ contract: rpcContract, method: "plans", input: null, enabled });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [tick, setTick] = useState(0);
  useChangeNotice((n) => {
    if (!enabled || timer.current !== null || (!touches(n, "projects") && !touches(n, "plans"))) return;
    timer.current = setTimeout(() => {
      timer.current = null;
      void projects.refetch();
      void plans.refetch();
    }, 1200);
  }, { refreshOnShow: true });
  useEffect(() => () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
  }, [enabled]);
  const rows = useMemo(() => withPlans(projects.data, plans.data)?.filter(p => p.lead && p.archivedAt == null) ?? [], [projects.data, plans.data]);
  useEffect(() => {
    if (!enabled || !visible) return;
    const now = Date.now();
    const expires = rows.flatMap(p => [p.status?.updatedAt, p.status?.update?.updateAt])
      .map(t => (t ?? 0) + FRESH_FOR).filter(t => t > now && t <= now + FRESH_FOR + 60_000);
    if (!expires.length) return;
    const id = setTimeout(() => setTick(x => x + 1), Math.min(...expires) - now + 1);
    return () => clearTimeout(id);
  }, [rows, tick, enabled, visible]);
  return rows;
}
