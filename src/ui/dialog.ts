const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';

/** Marks an overlay as a modal dialog that can hold focus itself. */
export function markDialog(element: HTMLElement, label: string): void {
  element.setAttribute('role', 'dialog');
  element.setAttribute('aria-modal', 'true');
  element.setAttribute('aria-label', label);
  element.tabIndex = -1;
}

export function focusableWithin(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => element.getClientRects().length > 0,
  );
}

/** Keeps Tab and Shift+Tab cycling inside the dialog. */
export function trapTab(root: HTMLElement, event: KeyboardEvent): void {
  const items = focusableWithin(root);
  const first = items[0];
  const last = items[items.length - 1];
  if (!first || !last) {
    event.preventDefault();
    root.focus();
    return;
  }
  const active = document.activeElement;
  const inside = active instanceof HTMLElement && items.includes(active);
  if (event.shiftKey && (!inside || active === first)) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (!inside || active === last)) {
    event.preventDefault();
    first.focus();
  }
}

/** Rebuilds a window's content without dropping keyboard focus to the page. */
export function keepFocus(root: HTMLElement, rebuild: () => void): void {
  const active = document.activeElement;
  const index = focusableWithin(root).indexOf(active as HTMLElement);
  const inList = active?.classList.contains('hud-dex-item') ?? false;
  rebuild();
  if (index < 0) return;
  // In a list, follow the selection; elsewhere, stay at the same place.
  const target =
    (inList ? root.querySelector<HTMLElement>('.hud-dex-item--selected') : null) ??
    focusableWithin(root)[index] ??
    root;
  target.focus({ preventScroll: true });
}
