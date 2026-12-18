import type { Card, ScopeDiscussion } from "../contract.ts";

export function needsOwnerTurn(discussion: Pick<ScopeDiscussion, "nextActor"> | undefined) {
  return !discussion || discussion.nextActor === "owner";
}

export function scopeBadge(projects: { cards: Card[] }[]) {
  return projects.reduce((n, p) => n + p.cards.filter(c => needsOwnerTurn(c.discussion)).length, 0);
}
