// BB Desktop loads the server root in a new window. Other clients keep their own entry points.
export function isMacDesktop(userAgent: string): boolean {
  return /\bMacintosh\b/.test(userAgent) && /\bElectron\//.test(userAgent);
}

export function startInChat(initial: string, current: string): boolean {
  const root = new URL("/", current).href;
  return initial === root && current === root;
}

// This style is mounted only while the desktop panel is open. Keep BB's sidebar preference intact.
// The compact layout still needs BB navigation when there is no room for the lead directory.
export const desktopSidebarCss = `
  @media (min-width: 768px) {
    [data-app-shell] [data-variant="sidebar"][data-side="left"]:not(:has([data-orch])),
    [data-app-shell] button[data-sidebar="trigger"]:not([data-orch] *) {
      display: none !important;
    }
  }
`;
