import { useEffect, type RefObject } from "react";

/** On a part that is no list of entries but whose buttons can go away under the focus; the focus then goes to the tab. */
export const KEEPS_FOCUS = { "data-keeps-focus": "" };
// See `cardSection` and `cardButton` in ../sheet/card.
const LIST = "[data-cards], [data-keeps-focus]";
const ARROW = "[data-card]";

/** the focused control with its list, its entry's arrow and all arrows of the list, as they were before the next change */
type Held = { element: Element; list: Element; own: Element | null; arrows: Element[] };

const arrowsIn = (list: Element) => Array.from(list.querySelectorAll(ARROW));

function hold(element: Element): Held | undefined {
  const list = element.closest(LIST);
  if (!list) return undefined;
  const own = element.closest(ARROW) ?? element.closest("li")?.querySelector(ARROW) ?? null;
  return { element, list, own, arrows: arrowsIn(list) };
}

/** The arrow of the same entry, else of the one now in its place, else of the one before. */
function neighbour({ list, own, arrows }: Held): Element | undefined {
  if (!own || !list.isConnected) return undefined;
  if (own.isConnected) return own;
  const before = arrows.slice(0, arrows.indexOf(own)).findLast((arrow) => arrow.isConnected);
  const now = arrowsIn(list);
  return now[before ? now.indexOf(before) + 1 : 0] ?? before;
}

/**
 * Keeps the focus in the sheet when a push or an answer takes away the control that has it: it goes to the arrow of the
 * neighbouring entry, else to the selected tab. Neither rolls, spends or removes anything, so a key pressed a moment too late does no harm.
 * What moves the focus itself while React changes the page comes first, as an opened card does.
 */
export function useKeptFocus(sheet: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = sheet.current;
    if (!root) return;
    let held: Held | undefined;
    const onFocusIn = ({ target }: FocusEvent) => {
      held = hold(target as Element);
    };
    // Some browsers also tell of a focus lost by removal, and all of them of a window left, which keeps its focused element: neither lets go.
    const onFocusOut = ({ target }: FocusEvent) =>
      queueMicrotask(() => {
        const element = target as Element;
        if (held?.element === element && element.isConnected && document.activeElement !== element) held = undefined;
      });
    const observer = new MutationObserver(() => {
      if (!held) return;
      if (held.element.isConnected) {
        held = hold(held.element);
        return;
      }
      const lost = held;
      held = undefined;
      if (document.activeElement !== document.body) return;
      const next = neighbour(lost) ?? root.querySelector('[role="tab"][aria-selected="true"]') ?? root;
      (next as HTMLElement).focus({ preventScroll: true });
    });
    root.addEventListener("focusin", onFocusIn);
    root.addEventListener("focusout", onFocusOut);
    observer.observe(root, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      root.removeEventListener("focusin", onFocusIn);
      root.removeEventListener("focusout", onFocusOut);
    };
  }, []);
}
