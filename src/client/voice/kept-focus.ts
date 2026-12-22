import { useEffect, type RefObject } from "react";

// See `cardSection` and `cardButton` in ../sheet/card.
const LIST = "[data-cards]";
const ARROW = "[data-card]";

/** the focused control and, in a list of entries, that list, its entry's arrow and all arrows, as they were before the next change */
type Held = { element: Element; list: Element | null; own: Element | null; arrows: Element[] };

const arrowsIn = (list: Element) => Array.from(list.querySelectorAll(ARROW));

function hold(element: Element): Held {
  const list = element.closest(LIST);
  const own = element.closest(ARROW) ?? element.closest("li")?.querySelector(ARROW) ?? null;
  return { element, list, own, arrows: list ? arrowsIn(list) : [] };
}

/** The arrow now in the entry's place, its own if that is still there, else the one before. */
function neighbour({ list, own, arrows }: Held): Element | undefined {
  if (!own || !list?.isConnected) return undefined;
  const before = arrows.slice(0, arrows.indexOf(own)).findLast((arrow) => arrow.isConnected);
  const now = arrowsIn(list);
  return now[before ? now.indexOf(before) + 1 : 0] ?? before;
}

/**
 * Keeps the focus in the sheet when a push or an answer takes away the control that has it: it goes to the arrow of the
 * neighbouring entry, else to the selected tab, and without a character to the sheet itself. None of them rolls, spends
 * or removes anything, so a key pressed a moment too late does no harm. What moves the focus itself while React changes the page comes first, as an opened card does.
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
      if (held && !held.element.isConnected && document.activeElement === document.body) {
        const next = neighbour(held) ?? root.querySelector('[role="tab"][aria-selected="true"]') ?? root;
        (next as HTMLElement).focus({ preventScroll: true });
      }
      // Read from the page: a window in the background moves its focus without telling of it.
      const focused = document.activeElement;
      held = focused && root.contains(focused) ? hold(focused) : undefined;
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
