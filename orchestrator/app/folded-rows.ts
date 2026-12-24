// BB's virtualizer ignores zero-height rows. Give each folded row a measurable
// pixel, then subtract that pixel and the preceding flex gap from the flow.
export const FOLD_HEIGHT = 1;
export const foldOffset = (gap: number) => gap + FOLD_HEIGHT;

// The host replaces off-screen rows with a spacer. Count only a known sequence
// of folded neighbours. Never assume a spacer between unrelated rows is empty.
export function foldedBefore(
  links: ReadonlyMap<string, string>,
  key: string,
  boundary: string | null,
  spacerPixels: number,
  gap: number,
): number {
  const stride = foldOffset(gap);
  const limit = Math.min(links.size, Math.floor((spacerPixels + gap) / stride));
  let prev = links.get(key);
  let n = 0;
  while (prev && prev !== boundary && n < limit) {
    n++;
    prev = links.get(prev);
  }
  // A leading spacer can also contain older messages. For an interior spacer
  // both boundaries and the measured span must match.
  if (boundary === null) return n;
  return prev === boundary && n * stride === spacerPixels + gap ? n : 0;
}

// Cache only identifiers in this chat. A selector applies synchronously when BB
// remounts a row, before its first measurement and before MutationObserver runs.
export function foldCss(scope: string, selector: string, gap: number): string {
  if (!selector) return "";
  const pane = `[data-pool-scope="${scope}"]`;
  return `
    ${pane} [data-timeline-items] > :is(${selector}) {
      height: ${FOLD_HEIGHT}px !important;
      min-height: 0 !important;
      overflow: hidden !important;
      visibility: hidden !important;
      margin: -${foldOffset(gap)}px 0 0 !important;
      padding: 0 !important;
    }
    ${pane} [data-timeline-items] > [data-pool-fold]:first-child { margin-top: -${FOLD_HEIGHT}px !important }
    ${pane} [data-timeline-window-spacer][data-pool-fold] { margin-top: var(--bb-fold-offset) !important }
  `;
}

export function restoreRow(row: HTMLElement): void {
  row.removeAttribute("data-pool-fold");
  row.style.removeProperty("--bb-fold-offset");
}

export function foldRows(list: HTMLElement[], mask: Set<HTMLElement>, links: Map<string, string>, sheet: HTMLStyleElement, scope: string) {
  const touched = new Set(mask);
  const gap = parseFloat(list[0]?.parentElement?.style.rowGap ?? "") || 0;
  for (const row of list) {
    const key = row.dataset.timelineRowId!;
    if (!mask.has(row)) {
      links.delete(key);
      continue;
    }
    const prev = row.previousElementSibling as HTMLElement | null;
    if (prev?.hasAttribute("data-timeline-window-spacer")) {
      const before = prev.previousElementSibling as HTMLElement | null;
      const missing = foldedBefore(links, key, before?.dataset.timelineRowId ?? null, parseFloat(prev.style.height) || 0, gap);
      if (missing && (!before || mask.has(before))) {
        prev.style.setProperty("--bb-fold-offset", "-" + missing * foldOffset(gap) + "px");
        prev.setAttribute("data-pool-fold", "");
        touched.add(prev);
      }
      if (!links.has(key)) links.set(key, "");
    } else {
      links.set(key, prev && mask.has(prev) ? prev.dataset.timelineRowId! : "");
    }
    if (!row.hasAttribute("data-pool-fold")) row.setAttribute("data-pool-fold", "");
  }
  // Hold a bounded history across window changes and keep every currently mounted error.
  if (links.size > 512) {
    const active = new Set(Array.from(mask, row => row.dataset.timelineRowId!));
    for (const key of links.keys()) {
      if (links.size <= 512) break;
      if (!active.has(key)) links.delete(key);
    }
  }
  const selectors = Array.from(links.keys(), key => `[data-timeline-row-id="${CSS.escape(key)}"]`);
  const css = foldCss(scope, selectors.join(","), gap);
  if (sheet.textContent !== css) sheet.textContent = css;
  return touched;
}

// Shrinking a virtual spacer can leave Chromium's sticky footer above the
// viewport edge. Only correct that overshoot. Never move a reader in history.
export function clampFoldedEnd(row: HTMLElement) {
  const viewport = row.closest<HTMLElement>("[data-page-scroll-viewport]");
  const footer = viewport?.querySelector<HTMLElement>("[data-scroll-footer]");
  if (!viewport || !footer) return;
  const extra = viewport.getBoundingClientRect().bottom - footer.getBoundingClientRect().bottom;
  if (extra > 1) viewport.scrollTop -= extra;
}
