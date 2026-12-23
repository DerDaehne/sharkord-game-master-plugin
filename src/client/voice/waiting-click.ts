import { createContext, useEffect, useRef, useState, type MouseEvent } from "react";
import { SAVES_ATTRIBUTE } from "../sheet/controls";
import { PATIENCE } from "./notes-draft";

/** Hands over the answer to a typed number just sent; it resolves to nothing when the number was not saved. */
export const NumberSent = createContext((_answer: Promise<unknown>) => {});

/** A click on a button that saves, kept until the numbers on their way are saved. */
type WaitingClick = { button: HTMLElement; /** as it was clicked */ name: string; does: string; since: number };

/** What a click on a button would do: its name, its state and, where these do not tell, its `value`. */
const doesOf = (button: HTMLElement) => ["aria-label", "aria-pressed", "value"].map((name) => button.getAttribute(name)).join(" ");
const isFresh = ({ since }: WaitingClick) => Date.now() - since < PATIENCE;

/**
 * Leaving a number field saves the number, and the click that left it would be lost to the lock of that save.
 * So the first click on a button with `saveLock` waits and is made again once every number is saved: on the page as it
 * then is, so the button counts from the new values. It is dropped with a number not saved, whose message stands. It is
 * lost with its button, when that would do something else by now, and after PATIENCE, when nobody expects it any more;
 * `onLost` hears the button's name then.
 */
export function useWaitingClick(onLost: (name: string) => void) {
  const [onTheirWay, setOnTheirWay] = useState(0);
  const waiting = useRef<WaitingClick>(undefined);
  const numberSent = (answer: Promise<unknown>) => {
    setOnTheirWay((count) => count + 1);
    void answer.then((saved) => {
      if (!saved) waiting.current = undefined;
      setOnTheirWay((count) => count - 1);
    });
  };
  // After the commit, so the button has the saved values and is unlocked.
  useEffect(() => {
    const click = waiting.current;
    if (onTheirWay > 0 || !click) return;
    waiting.current = undefined;
    const { button, name, does } = click;
    if (button.isConnected && doesOf(button) === does && isFresh(click)) button.click();
    else onLost(name);
  }, [onTheirWay]);
  const onClickCapture = (event: MouseEvent) => {
    const button = (event.target as Element).closest<HTMLElement>(`[${SAVES_ATTRIBUTE}]`);
    if (onTheirWay === 0 || !button) return;
    // Also keeps a form from being sent.
    event.preventDefault();
    event.stopPropagation();
    if (!waiting.current || !isFresh(waiting.current)) waiting.current = { button, name: button.getAttribute("aria-label") ?? button.textContent!, does: doesOf(button), since: Date.now() };
  };
  return { numberSent, onClickCapture };
}
