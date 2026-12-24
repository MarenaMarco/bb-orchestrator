import { useSyncExternalStore } from "react";
import { fingerprint } from "./chat-state.ts";

// One local watchlist for the directory and overview. Never write to a lead's plan.
const key = "bb:studio:pins:v1";
const listeners = new Set<() => void>();
function read() {
  try {
    const data: unknown = JSON.parse(sessionStorage.getItem(key) ?? "[]");
    if (Array.isArray(data)) return new Set<string>(data.filter((x) => typeof x === "string"));
  } catch {
    /* Private windows may disable storage. */
  }
  return new Set<string>();
}
let pins = read();
const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
};
const snapshot = () => pins;
export function usePins() {
  const selected = useSyncExternalStore(subscribe, snapshot, snapshot);
  return {
    has: (slug: string) => selected.has(fingerprint(slug)),
    toggle(slug: string) {
      const value = fingerprint(slug);
      const next = new Set(pins);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      pins = next;
      try {
        sessionStorage.setItem(key, JSON.stringify([...next]));
      } catch {
        /* The in-memory list still works. */
      }
      listeners.forEach((notify) => notify());
    },
  };
}
